import assert from 'node:assert/strict'
import { test, TestContext } from 'node:test'
import { createDatabaseClient } from '../src/base/node/database'
import { openDatabase } from '../src/base/node/sqlite'
import { initReaderSchema } from '../src/services/reader/electron-main/schema'
import { createStatsRepository } from '../src/services/reader/electron-main/stats-repository'

// Local days start at 16:00 UTC the previous day.
process.env.TZ = 'Asia/Shanghai'

async function setup(context: TestContext) {
  const workerPath = new URL('../src/base/node/sqlite-worker.ts', import.meta.url)
  const db = createDatabaseClient(await openDatabase(workerPath, ':memory:'))
  context.after(() => db.close())
  await initReaderSchema(db)
  await db.exec(`INSERT INTO feeds(id, url, title, subscribed) VALUES
    (1, 'https://example.com/a', 'A', 1),
    (2, 'https://example.com/b', 'B', 0),
    (3, 'https://example.com/c', 'C', 1)`)
  let next = 0
  const add = (feedId: number, createTime: string, pubTime: string | null = null) => {
    next += 1
    return db.run(
      `INSERT INTO articles(url, title, content, identityKey, feedId, createTime, pubTime)
      VALUES ('', 'Article', '', ?, ?, ?, ?)`,
      `id:${next}`,
      feedId,
      createTime,
      pubTime,
    )
  }
  return { add, stats: createStatsRepository(db) }
}

test('feed activity counts subscribed feeds by local fetch day', async (context) => {
  const { add, stats } = await setup(context)
  await add(1, '2026-12-18 15:59:59') // Before the range.
  await add(1, '2026-12-18 16:00:00') // First local day.
  await add(1, '2026-12-20 17:00:00', '2020-01-01T00:00:00.000Z') // Local 12-21; publication time is ignored.
  await add(1, '2026-12-20 17:00:00')
  await add(1, '2026-12-21 15:59:59')
  await add(1, '2026-12-21 16:00:00') // Tomorrow.
  await add(2, '2026-12-20 01:00:00') // Unsubscribed.

  const activity = await stats.feedActivity(3, new Date('2026-12-21T02:00:00Z'))
  assert.deepEqual(activity, {
    days: ['2026-12-19', '2026-12-20', '2026-12-21'],
    feeds: [{ feedId: 1, counts: [1, 0, 3] }],
  })
})

test('feed activity rejects invalid ranges', async (context) => {
  const { stats } = await setup(context)
  await assert.rejects(stats.feedActivity(0), RangeError)
  await assert.rejects(stats.feedActivity(1.5), RangeError)
})
