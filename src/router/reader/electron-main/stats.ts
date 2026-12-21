import * as statsService from '@/services/reader/electron-main/stats'
import { router } from './router'

router.get('/stats/feeds', (_, days?: number) => statsService.feedActivity(days))
