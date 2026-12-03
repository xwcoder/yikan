const assert = require('node:assert/strict')
const path = require('node:path')
const { DatabaseSync } = require('node:sqlite')
const { mock } = require('node:test')
const { setTimeout: delay } = require('node:timers/promises')

module.exports = async function refreshSmoke(contents) {
  const { powerMonitor } = require('electron')
  const run = code => contents.executeJavaScript(code)
  const ipc = (channel, value) => run(`window.yikan.fetch(${JSON.stringify(channel)}, ${JSON.stringify(value)})`)
  const setIntervalMinutes = value => ipc('/settings/set', { path: 'reader.refreshInterval', value })
  const getFeeds = () => ipc('/reader/get/feed/all')
  const { dataPath } = await ipc('/settings/get')
  const feeds = await getFeeds()
  assert.ok(feeds.length > 1)
  const fixture = feeds[0].url
  const urls = new Set(feeds.map(feed => feed.url))
  const db = new DatabaseSync(path.join(dataPath, 'yikan.db'), { timeout: 1000 })
  const readLast = db.prepare("SELECT value FROM meta WHERE key = 'lastFeedRefreshAt'")
  const writeLast = db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('lastFeedRefreshAt', ?)")
  const originalFetch = globalThis.fetch
  const hour = 3_600_000
  let requests = 0
  let mode = 'offline'
  let pendingResponse

  const tick = async (ms) => {
    mock.timers.tick(ms)
    await getFeeds()
  }
  const expectRound = async (number) => {
    const count = number * feeds.length
    for (let i = 0; requests < count && i < 100; i += 1) await delay(10)
    assert.equal(requests, count, `Expected ${number} complete attempts to fetch the feed list`)
    await getFeeds()
  }
  const wakeOverdue = async () => {
    writeLast.run(Date.now() - 2 * hour)
    powerMonitor.emit('resume')
    await getFeeds()
    await tick(5000)
  }

  try {
    await setIntervalMinutes(0)
    mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() })
    globalThis.fetch = async (url, options) => {
      if (!urls.has(url)) return new Response(null, { status: 404 })
      requests += 1
      if (mode === 'offline' || (mode === 'partial' && url !== fixture)) {
        const cause = Object.assign(new Error('DNS is still recovering'), { code: 'ENOTFOUND' })
        throw new TypeError('fetch failed', { cause })
      }
      if (pendingResponse) await pendingResponse.promise
      if (mode === 'partial') {
        assert.equal(options.headers.get('if-none-match'), '"recovered"')
        return new Response(null, { status: 304 })
      }
      return new Response('<rss version="2.0"><channel><title>Recovered</title><item><title>After wake</title>'
        + '<guid>after-wake</guid><description>New article after DNS recovers.</description></item></channel></rss>',
      { headers: { ETag: '"recovered"' } })
    }

    writeLast.run(Date.now())
    await setIntervalMinutes(60)
    powerMonitor.emit('resume')
    await getFeeds()
    await tick(5000)
    assert.equal(requests, 0, 'A wake before the due time leaves the regular interval in place')

    await wakeOverdue()
    await expectRound(1)
    assert.ok(readLast.get().value <= Date.now() - hour, 'A DNS outage leaves the refresh due')
    await tick(29_999)
    assert.equal(requests, feeds.length)
    await tick(1)
    await expectRound(2)

    mode = 'recovered'
    pendingResponse = Promise.withResolvers()
    await run("window.dispatchEvent(new Event('online'))")
    for (let i = 0; requests === 2 * feeds.length && i < 100; i += 1) await delay(10)
    assert.ok(requests > 2 * feeds.length, 'An online event starts the retry before its deadline')
    const manual = ipc('/reader/post/feed/refresh')
    await getFeeds()
    pendingResponse.resolve()
    assert.deepEqual(await manual, { succeeded: feeds.length, failed: 0 })
    await expectRound(3)
    assert.equal(readLast.get().value, Date.now())
    const { data } = await ipc('/reader/get/articles', { tab: feeds[0].id, page: 1, size: 50 })
    assert.ok(data.some(article => article.title === 'After wake'))
    await tick(120_000)
    assert.equal(requests, 3 * feeds.length, 'The online event consumes the scheduled retry')

    mode = 'partial'
    await wakeOverdue()
    await expectRound(4)
    assert.equal(readLast.get().value, Date.now(), 'A valid 304 counts as a successful request')
    await tick(120_000)
    assert.equal(requests, 4 * feeds.length)

    mode = 'offline'
    await wakeOverdue()
    await expectRound(5)
    await tick(30_000)
    await expectRound(6)
    await tick(119_999)
    assert.equal(requests, 6 * feeds.length)
    await tick(1)
    await expectRound(7)
    assert.equal(readLast.get().value, Date.now(), 'Exhausting the retries restarts the regular interval')
    await tick(120_000)
    assert.equal(requests, 7 * feeds.length)

    await wakeOverdue()
    await expectRound(8)
    await setIntervalMinutes(0)
    await run("window.dispatchEvent(new Event('online'))")
    await tick(120_000)
    assert.equal(requests, 8 * feeds.length, 'Manual-only mode cancels the pending retry')
    assert.deepEqual(await ipc('/reader/post/feed/refresh'), { succeeded: 0, failed: feeds.length })
    await tick(120_000)
    assert.equal(requests, 9 * feeds.length, 'Manual-only mode still allows immediate refresh')
    console.log('Refresh smoke passed: overdue wake, DNS recovery, retry limit, manual coalescing and cancellation')
  } finally {
    pendingResponse?.resolve()
    await setIntervalMinutes(0)
    mock.timers.reset()
    globalThis.fetch = originalFetch
    db.close()
  }
}
