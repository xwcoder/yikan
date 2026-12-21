import database from '@/services/db/electron-main/db'
import { createStatsRepository } from './stats-repository'

export const { feedActivity } = createStatsRepository(database)
