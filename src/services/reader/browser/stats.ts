import fetch from '@/base/browser/fetch'
import { FeedActivity } from '@/types/reader'

export const feedActivity = (days: number, revision: number): Promise<FeedActivity> => (
  fetch('/reader/get/stats/feeds', days, revision)
)
