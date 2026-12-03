import { app, ipcMain, powerMonitor } from 'electron'
import { FeedError, fetchFeed } from '@/base/node/feed'
import { runConcurrent } from '@/base/common/async'
import { normalizeRefreshInterval } from '@/base/common/refresh-interval'
import {
  get, getLibraryRevision, isCurrentLibrary, onLibraryChange, ReaderLibraryChangedError, run, transaction,
  withCurrentLibrary, withReaderLibrary,
} from '@/services/db/electron-main/db'
import * as settingService from '@/services/settings/electron-main/settings'
import { logger } from '@/services/logger/electron-main/logger'
import { FeedRefreshResult } from '@/types/reader'
import * as feedService from './feed'
import * as articleService from './article'
import { queueFeedIconRefresh, updateFeedIconSource } from './feed-icon'

type FeedOutcome = 'succeeded' | 'skipped' | 'failed' | 'networkFailure'

function logRefreshFailure(source: feedService.FeedToRefresh, error: unknown): FeedOutcome {
  if (error instanceof ReaderLibraryChangedError) return 'failed'
  const host = URL.parse(source.url)?.hostname ?? 'unknown host'
  const reason = error instanceof Error ? error.message : 'Unknown error'
  logger.error(`[Reader] Feed refresh failed (feed #${source.id ?? '?'}, ${host}): ${reason}`)
  return error instanceof FeedError && (error.kind === 'network' || error.kind === 'timeout')
    ? 'networkFailure' : 'failed'
}

const crawlOne = async (source: feedService.FeedToRefresh, manual: boolean): Promise<FeedOutcome> => {
  try {
    if (!await feedService.isCurrentSubscription(source)) return 'skipped'
    const result = await fetchFeed(source.url, {
      force: true, etag: source.etag, lastModified: source.lastModified,
    })
    const saved = await transaction(async () => {
      // A request started before cancellation belongs to the previous subscription.
      if (!await feedService.isCurrentSubscription(source)) return false
      if (result.status === 'modified') {
        await articleService.upsert((result.feed.items ?? []).map((article) => ({ ...article, feedId: source.id })))
        await updateFeedIconSource(source.id, result.feed)
      }
      await feedService.updateValidators(source.id, result.etag, result.lastModified)
      return result.status === 'modified'
    })
    if (saved) await feedService.pushOne(source.id)
    return 'succeeded'
  } catch (error) {
    return logRefreshFailure(source, error)
  } finally {
    queueFeedIconRefresh(source, manual)
  }
}

const lastRefreshKey = 'lastFeedRefreshAt'

async function getLastRefresh() {
  try {
    const row = await get<{ value: unknown }>('SELECT value FROM meta WHERE key = ?', lastRefreshKey)
    return typeof row?.value === 'number' && Number.isFinite(row.value) ? row.value : undefined
  } catch (error) {
    if (!(error instanceof ReaderLibraryChangedError)) logger.error('[Reader] Unable to read last refresh time', error)
    return Date.now()
  }
}

async function recordRefresh(time: number) {
  try {
    await run(`
      INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `, lastRefreshKey, time)
  } catch (error) {
    // A refresh interrupted by a library switch did not cover the new library.
    if (!(error instanceof ReaderLibraryChangedError)) throw error
  }
}

async function crawlFeeds(feeds: readonly feedService.FeedToRefresh[], manual = false) {
  const outcomes = {
    succeeded: 0, skipped: 0, failed: 0, networkFailure: 0,
  }
  await runConcurrent(feeds, 4, async (feed) => {
    const outcome = await crawlOne(feed, manual)
    outcomes[outcome] += 1
  })
  return {
    counts: { succeeded: outcomes.succeeded + outcomes.skipped, failed: outcomes.failed + outcomes.networkFailure },
    allNetworkFailures: outcomes.networkFailure > 0 && outcomes.succeeded === 0 && outcomes.failed === 0,
  }
}

const retryDelays = [30_000, 120_000]
const refreshInterval = () => normalizeRefreshInterval(settingService.get('reader.refreshInterval')) * 60e3

type RefreshRetry = { at: number; attempt: number }
type RefreshRequest = { manual: boolean; isRetry: boolean }

type RefreshQueue = {
  revision: number
  pending: Promise<unknown>
  retry?: RefreshRetry
  running?: { result: Promise<FeedRefreshResult>; request: RefreshRequest }
}

let currentQueue: RefreshQueue = { revision: 0, pending: Promise.resolve() }
let scheduleCrawl: (() => void) | undefined

function getRefreshQueue() {
  if (!isCurrentLibrary()) throw new ReaderLibraryChangedError()
  const revision = getLibraryRevision()
  if (currentQueue.revision !== revision) currentQueue = { revision, pending: Promise.resolve() }
  return currentQueue
}

function queueRefresh<T>(refresh: () => Promise<T>) {
  const queue = getRefreshQueue()
  const result = withReaderLibrary(() => queue.pending.then(refresh))
  queue.pending = result.catch(() => undefined)
  return result
}

function nextRetry(previous: RefreshRetry | undefined): RefreshRetry | undefined {
  const attempt = previous?.attempt ?? 0
  const delay = retryDelays[attempt]
  if (delay === undefined || !isCurrentLibrary() || !refreshInterval()) return undefined
  return { at: Date.now() + delay, attempt: attempt + 1 }
}

async function runFullRefresh(request: RefreshRequest): Promise<FeedRefreshResult> {
  if (!request.manual && !refreshInterval()) return { succeeded: 0, failed: 0 }
  const queue = getRefreshQueue()
  const { retry } = queue
  queue.retry = undefined
  try {
    const feeds = await feedService.getRefreshFeeds()
    const { counts, allNetworkFailures } = await crawlFeeds(feeds, request.manual)
    // A manual refresh can use a pending retry, but only automatic refreshes start a new retry sequence.
    if (allNetworkFailures && (!request.manual || retry)) queue.retry = nextRetry(retry)
    return counts
  } finally {
    // Keep the refresh due while waiting for a retry.
    if (!queue.retry) await recordRefresh(Date.now())
  }
}

export async function refreshFeeds(manual = false) {
  const queue = getRefreshQueue()
  const { running } = queue
  if (running && (!manual || running.request.manual || running.request.isRetry)) {
    if (manual) running.request.manual = true
    return running.result
  }
  const request = { manual, isRetry: queue.retry !== undefined }
  const result = queueRefresh(() => runFullRefresh(request))
    .finally(() => {
      if (queue.running?.result !== result) return
      queue.running = undefined
      if (isCurrentLibrary()) scheduleCrawl?.()
    })
  queue.running = { result, request }
  return result
}

export async function refreshImportedFeeds(feeds: readonly feedService.FeedToRefresh[]) {
  return queueRefresh(async () => (await crawlFeeds(feeds)).counts)
}

// Leaves time for startup, wake-up or a library switch to settle before an overdue refresh.
const minimumDelay = 5e3

export const startCrawler = () => {
  let timer: ReturnType<typeof setTimeout> | undefined
  let generation = 0
  let stopped = false

  const crawl = async () => {
    clearTimeout(timer)
    timer = undefined
    try {
      await refreshFeeds()
    } catch (error) {
      if (!(error instanceof ReaderLibraryChangedError)) logger.error('[Reader] Crawl error', error)
    }
  }

  const schedule = () => withCurrentLibrary(async () => {
    generation += 1
    const current = generation
    clearTimeout(timer)
    timer = undefined
    if (stopped) return
    const queue = getRefreshQueue()
    const interval = refreshInterval()
    if (!interval) {
      queue.retry = undefined
      return
    }
    if (queue.running) return
    if (queue.retry) {
      timer = setTimeout(crawl, Math.max(minimumDelay, queue.retry.at - Date.now()))
      return
    }
    const last = await getLastRefresh()
    if (stopped || current !== generation || queue.running) return
    const now = Date.now()
    // A time in the future means the clock moved back; treat it as a refresh that just finished.
    const elapsed = last === undefined ? Infinity : Math.max(0, now - last)
    timer = setTimeout(crawl, Math.max(minimumDelay, interval - elapsed))
  })

  const onOnline = () => withCurrentLibrary(() => {
    const queue = getRefreshQueue()
    if (queue.retry && !queue.running) crawl()
  })

  scheduleCrawl = schedule
  const stopLibraryListener = onLibraryChange(schedule)
  const onSettingChange = (path: string) => {
    if (path === 'reader.refreshInterval') schedule()
  }
  settingService.on('change', onSettingChange)
  ipcMain.on('reader:online', onOnline)
  // Timers may not advance during sleep, so re-evaluate the stored time after waking.
  const ready = app.whenReady().then(() => {
    if (!stopped) powerMonitor.on('resume', schedule)
  })
  schedule()

  return () => {
    stopped = true
    if (scheduleCrawl === schedule) scheduleCrawl = undefined
    stopLibraryListener()
    settingService.off('change', onSettingChange)
    ipcMain.off('reader:online', onOnline)
    ready.then(() => powerMonitor.off('resume', schedule))
    clearTimeout(timer)
  }
}
