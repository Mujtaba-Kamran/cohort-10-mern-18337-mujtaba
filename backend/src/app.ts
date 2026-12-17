import { randomUUID } from 'node:crypto'
import express, { type Express } from 'express'
import { pinoHttp } from 'pino-http'
import helmet from 'helmet'
import cors from 'cors'
import cookieParser from 'cookie-parser'
import type { Pool } from 'mysql2/promise'
import type { Logger } from './common/logger.js'
import { errorHandler, notFoundHandler } from './common/error-middleware.js'
import { createRateLimiters } from './common/rate-limit.js'
import { createRequireAuth } from './common/require-auth.js'
import { AuthService } from './modules/auth/auth.service.js'
import { createAuthController } from './modules/auth/auth.controller.js'
import { createAuthRouter } from './modules/auth/auth.routes.js'
import { UsersRepository } from './modules/auth/users.repository.js'
import { RefreshTokensRepository } from './modules/auth/refresh-tokens.repository.js'
import { NotesRepository } from './modules/notes/notes.repository.js'
import { NotesService } from './modules/notes/notes.service.js'
import { createNotesController } from './modules/notes/notes.controller.js'
import { createNotesRouter } from './modules/notes/notes.routes.js'

export interface AuthAppConfig {
  secret: string
  accessTokenTtl: string
  refreshTokenTtlDays: number
  bcryptCost: number
  cookieSecure: boolean
  clientOrigin: string
  rateLimitAuthMax: number
  rateLimitMax: number
}

export interface CreateAppDeps {
  logger: Logger
  db: Pool
  auth?: AuthAppConfig
}

export function createApp(deps: CreateAppDeps): Express {
  const app = express()

  app.disable('x-powered-by')
  app.use(helmet())
  app.use(
    cors({
      origin: deps.auth?.clientOrigin ?? true,
      credentials: true,
    }),
  )
  app.use(
    pinoHttp({
      logger: deps.logger,
      genReqId: () => randomUUID(),
    }),
  )
  app.use(express.json({ limit: '2mb' }))
  app.use(cookieParser())

  if (deps.auth) {
    const limiters = createRateLimiters({
      authMax: deps.auth.rateLimitAuthMax,
      generalMax: deps.auth.rateLimitMax,
    })
    app.use(limiters.generalLimiter)

    const service = new AuthService({
      users: new UsersRepository(deps.db),
      refreshTokens: new RefreshTokensRepository(deps.db),
      accessToken: { secret: deps.auth.secret, ttl: deps.auth.accessTokenTtl },
      refreshTokenTtlDays: deps.auth.refreshTokenTtlDays,
      bcryptCost: deps.auth.bcryptCost,
      logger: deps.logger,
    })
    const controller = createAuthController({
      service,
      refreshTokenTtlDays: deps.auth.refreshTokenTtlDays,
      cookieSecure: deps.auth.cookieSecure,
    })
    const requireAuth = createRequireAuth(deps.auth.secret)
    app.use('/api/auth', createAuthRouter({ controller, requireAuth, authLimiter: limiters.authLimiter }))

    const notesService = new NotesService({
      notes: new NotesRepository(deps.db),
      logger: deps.logger,
    })
    app.use(
      '/api/notes',
      createNotesRouter({
        controller: createNotesController({ service: notesService }),
        requireAuth,
      }),
    )
  }

  app.get('/api/health', async (_req, res) => {
    try {
      await deps.db.query('SELECT 1')
      res.status(200).json({ status: 'ok', database: 'ok' })
    } catch {
      // the database being down is not a crash, so answer instead of throwing
      res.status(503).json({ status: 'degraded', database: 'unavailable' })
    }
  })

  app.use(notFoundHandler)
  app.use(errorHandler)

  return app
}
