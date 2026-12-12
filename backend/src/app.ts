import { randomUUID } from 'node:crypto'
import express, { type Express } from 'express'
import { pinoHttp } from 'pino-http'
import type { Logger } from './common/logger.js'
import { errorHandler, notFoundHandler } from './common/error-middleware.js'

export interface CreateAppDeps {
  logger: Logger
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

  app.get('/api/health', (_req, res) => {
    res.status(200).json({ status: 'ok' })
  })

  app.use(notFoundHandler)
  app.use(errorHandler)

  return app
}
