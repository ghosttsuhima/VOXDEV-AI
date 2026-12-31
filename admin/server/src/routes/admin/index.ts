import { Router } from 'express'
import { requireSuperAdmin } from '../../middleware/auth'
import { auditRouter, logsRouter } from './logs'
import { modelsRouter } from './models'
import { overviewRouter } from './overview'
import { plansRouter } from './plans'
import { systemRouter } from './system'
import { usersRouter } from './users'
import { voiceRouter } from './voice'

export const adminRouter = Router()

adminRouter.use(requireSuperAdmin)
adminRouter.use('/overview', overviewRouter)
adminRouter.use('/users', usersRouter)
adminRouter.use('/models', modelsRouter)
adminRouter.use('/plans', plansRouter)
adminRouter.use('/voice', voiceRouter)
adminRouter.use('/system', systemRouter)
adminRouter.use('/logs', logsRouter)
adminRouter.use('/audit', auditRouter)
