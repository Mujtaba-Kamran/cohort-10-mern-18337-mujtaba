import { randomUUID } from 'node:crypto'
import express, { type Express } from 'express'
import { pinoHttp } from 'pino-http'
import type { Pool } from 'mysql2/promise'
import type { Logger } from './common/logger.js'
import { errorHandler, notFoundHandler } from './common/error-middleware.js'

export interface CreateAppDeps {
  logger: Logger
  db?: Pool
}

export function createApp(deps: CreateAppDeps): Express {
  const app = express()

  app.disable('x-powered-by')
  app.use(
    pinoHttp({
      logger: deps.logger,
      genReqId: () => randomUUID(),
    }),
  )
  app.use(express.json({ limit: '2mb' }))

  app.get('/api/health', async (_req, res) => {
    try {
      if (deps.db) {
        await deps.db.query('SELECT 1')
        res.status(200).json({ status: 'ok', database: 'ok' })
        return
      }
      res.status(200).json({ status: 'ok' })
    } catch {
      // the database being down is not a crash, so answer instead of throwing
      res.status(503).json({ status: 'degraded', database: 'unavailable' })
    }
  })

  app.use(notFoundHandler)
  app.use(errorHandler)

  return app
}
