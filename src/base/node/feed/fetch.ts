import { Feed } from '@/types/reader'
import { feedRequestUrl, zhihuHotLimit, zhihuHotUrl } from '@/base/common/feed-url'
import { httpUrl } from '@/base/common/url'
import { readBody } from '@/base/node/http-body'
import { decodeXml } from '@/base/node/xml-encoding'
import { parseString } from './parse'
import { FeedError } from './error'

type Validators = { etag?: string; lastModified?: string }
export type FetchOptions = Validators & { force?: boolean; timeoutMs?: number; maxBytes?: number }
export type FetchResult = Validators & ({ status: 'modified'; feed: Feed } | { status: 'not-modified' })

const maxBodySize = 10 * 1024 * 1024
const cacheTtl = 30_000
const cache = new Map<string, { feed: Feed; storedAt: number }>()
const inFlight = new Map<string, Promise<FetchResult>>()

export function clearFeedCache() {
  cache.clear()
}

function decode(bytes: Uint8Array, contentType: string): string {
  try {
    return decodeXml(bytes, contentType)
  } catch (error) {
    throw new FeedError('encoding', 'Feed character encoding is invalid or unsupported', { cause: error })
  }
}

function remember(url: string, feed: Feed) {
  cache.delete(url)
  cache.set(url, { feed, storedAt: Date.now() })
  while (cache.size > 8) cache.delete(cache.keys().next().value!)
}

function requestHeaders(options: FetchOptions) {
  const headers = new Headers({
    Accept: 'application/atom+xml, application/rss+xml, application/xml, text/xml, */*;q=0.1',
  })
  if (options.etag) headers.set('If-None-Match', options.etag)
  if (options.lastModified) headers.set('If-Modified-Since', options.lastModified)
  return headers
}

async function modifiedResponse(response: Response, url: string, maxBytes: number): Promise<FetchResult> {
  const bytes = await readBody(response, maxBytes)
  const xml = decode(bytes, response.headers.get('content-type') ?? '')
  if (!xml.trim()) throw new FeedError('empty', `Feed server returned an empty response (HTTP ${response.status})`)
  const parsed = await parseString(xml, httpUrl(response.url) ?? url)
  if (!parsed) throw new FeedError('format', 'Unsupported RSS or Atom document')
  const feed: Feed = {
    ...parsed,
    url,
    items: url === zhihuHotUrl ? parsed.items?.slice(0, zhihuHotLimit) : parsed.items,
    etag: response.headers.get('etag') ?? undefined,
    lastModified: response.headers.get('last-modified') ?? undefined,
  }
  return {
    status: 'modified', feed, etag: feed.etag, lastModified: feed.lastModified,
  }
}

async function parseResponse(response: Response, url: string, options: FetchOptions): Promise<FetchResult> {
  if (response.status === 304) {
    if (!options.etag && !options.lastModified) throw new FeedError('http', 'Unexpected HTTP 304 response')
    return {
      status: 'not-modified',
      etag: response.headers.get('etag') ?? options.etag,
      lastModified: response.headers.get('last-modified') ?? options.lastModified,
    }
  }
  if (!response.ok) {
    await response.body?.cancel()
    throw new FeedError('http', `Feed request failed (HTTP ${response.status})`)
  }
  return modifiedResponse(response, url, options.maxBytes ?? maxBodySize)
}

function networkErrorCode(error: unknown): string | undefined {
  const cause = error instanceof Error ? error.cause : undefined
  if (cause instanceof Error && 'code' in cause && typeof cause.code === 'string' && /^[A-Z][A-Z0-9_]+$/.test(cause.code)) {
    return cause.code
  }
  return undefined
}

async function requestFeed(url: string, options: FetchOptions): Promise<FetchResult> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 20_000)
  try {
    const response = await fetch(url, { headers: requestHeaders(options), signal: controller.signal })
    const result = await parseResponse(response, url, options)
    controller.signal.throwIfAborted()
    if (result.status === 'modified') remember(url, result.feed)
    return result
  } catch (error) {
    if (controller.signal.aborted) throw new FeedError('timeout', 'Feed request timed out', { cause: error })
    if (error instanceof FeedError) throw error
    const code = networkErrorCode(error)
    throw new FeedError('network', code ? `Unable to fetch feed (${code})` : 'Unable to fetch feed', { cause: error })
  } finally {
    clearTimeout(timeout)
  }
}

export async function fetchFeed(input: string, options: FetchOptions = {}): Promise<FetchResult> {
  const normalized = httpUrl(input)
  if (!normalized) throw new FeedError('format', 'Feed URL must use HTTP or HTTPS')
  const url = feedRequestUrl(normalized)
  const cached = cache.get(url)
  if (
    !options.force
    && !options.etag
    && !options.lastModified
    && cached
    && Date.now() - cached.storedAt < cacheTtl
  ) {
    return {
      status: 'modified',
      feed: structuredClone(cached.feed),
      etag: cached.feed.etag,
      lastModified: cached.feed.lastModified,
    }
  }
  const key = JSON.stringify([url, options])
  let pending = inFlight.get(key)
  if (!pending) {
    pending = requestFeed(url, options).finally(() => inFlight.delete(key))
    inFlight.set(key, pending)
  }
  return structuredClone(await pending)
}

export async function parseURL(url: string, options?: FetchOptions): Promise<Feed> {
  const result = await fetchFeed(url, options)
  if (result.status !== 'modified') throw new FeedError('http', 'Feed content was not returned')
  return result.feed
}
