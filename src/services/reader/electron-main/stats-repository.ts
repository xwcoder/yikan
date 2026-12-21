import { DatabaseClient } from '@/base/node/database'
import { FeedActivity } from '@/types/reader'

const pad = (value: number) => String(value).padStart(2, '0')
const localDay = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
const fetchedAt = 'unixepoch(articles.createTime)'

export function createStatsRepository(db: DatabaseClient) {
  // Counts articles by the local day they were first fetched, over the `days` days ending today.
  const feedActivity = async (days = 30, now = new Date()): Promise<FeedActivity> => {
    if (!Number.isSafeInteger(days) || days < 1 || days > 366) throw new RangeError('Invalid statistics range')
    const day = (offset: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset)
    const keys = Array.from({ length: days }, (_, index) => localDay(day(index - days + 1)))
    const indexByDay = new Map(keys.map((key, index) => [key, index]))
    // Articles saved by one refresh share a timestamp, so grouping by it keeps the result small.
    const rows = await db.all<{ feedId: number, time: number, count: number }>(
      `SELECT articles.feedId AS feedId, ${fetchedAt} AS time, count(*) AS count
      FROM articles JOIN feeds ON feeds.id = articles.feedId
      WHERE feeds.subscribed = 1 AND ${fetchedAt} >= ? AND ${fetchedAt} < ?
      GROUP BY articles.feedId, time`,
      day(1 - days).getTime() / 1000,
      day(1).getTime() / 1000,
    )
    const counts = new Map<number, number[]>()
    for (const { feedId, time, count } of rows) {
      if (!counts.has(feedId)) counts.set(feedId, Array(days).fill(0))
      counts.get(feedId)![indexByDay.get(localDay(new Date(time * 1000)))!] += count
    }
    return { days: keys, feeds: [...counts].map(([feedId, values]) => ({ feedId, counts: values })) }
  }

  return { feedActivity }
}
