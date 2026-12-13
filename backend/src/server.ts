import 'dotenv/config'
import type { Pool } from 'mysql2/promise'
import { createApp } from './app.js'
import { createLogger } from './common/logger.js'
import { loadEnv } from './config/env.js'
import { createDbPool } from './db/pool.js'

const env = loadEnv()

if (env.NODE_ENV === 'production' && !env.JWT_ACCESS_SECRET) {
  throw new Error('JWT_ACCESS_SECRET is required in production')
}

const logger = createLogger(env)
const db: Pool = createDbPool({
  host: env.DB_HOST,
  port: env.DB_PORT,
  user: env.DB_USER,
  password: env.DB_PASSWORD,
  database: env.DB_NAME,
})

const app = createApp({
  logger,
  db,
  auth: {
    secret: env.JWT_ACCESS_SECRET ?? 'dev-only-secret-not-for-production-0000000000',
    accessTokenTtl: env.ACCESS_TOKEN_TTL,
    refreshTokenTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
    bcryptCost: env.BCRYPT_COST,
    cookieSecure: env.COOKIE_SECURE,
    clientOrigin: env.CLIENT_ORIGIN,
    rateLimitAuthMax: env.RATE_LIMIT_AUTH_MAX,
    rateLimitMax: env.RATE_LIMIT_MAX,
  },
})

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV }, 'server started')
})

async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, 'server stopping')
  server.close()
  try {
    await db.end()
    logger.info('server stopped')
    process.exit(0)
  } catch {
    process.exit(1)
  }
}

process.on('SIGINT', () => void shutdown('SIGINT'))
process.on('SIGTERM', () => void shutdown('SIGTERM'))
