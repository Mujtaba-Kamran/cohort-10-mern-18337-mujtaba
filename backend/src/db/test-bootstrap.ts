import { createConnection } from 'mysql2/promise'
import type { Pool } from 'mysql2/promise'
import { createDbPool } from './pool.js'
import type { DbConfig } from './pool.js'
import { runMigrations } from './migrate.js'

export function testDbConfigFromEnv(): DbConfig {
  return {
    host: process.env.TEST_DB_HOST ?? '127.0.0.1',
    port: Number(process.env.TEST_DB_PORT ?? 3306),
    user: process.env.TEST_DB_USER ?? 'root',
    password: process.env.TEST_DB_PASSWORD ?? '',
    database: process.env.TEST_DB_NAME ?? 'notes_app_test',
  }
}

export async function prepareTestDatabase(): Promise<Pool> {
  const config = testDbConfigFromEnv()
  if (!/^[A-Za-z0-9_]+$/.test(config.database)) {
    throw new Error('invalid test database name')
  }

  const setup = await createConnection({
    host: config.host,
    port: config.port,
    user: config.user,
    password: config.password,
    allowPublicKeyRetrieval: true,
  })
  await setup.query(`CREATE DATABASE IF NOT EXISTS \`${config.database}\``)
  await setup.end()

  const pool = createDbPool(config)
  await runMigrations(config)
  return pool
}

export async function resetTables(pool: Pool): Promise<void> {
  await pool.query('SET FOREIGN_KEY_CHECKS = 0')
  await pool.query('TRUNCATE TABLE notes')
  await pool.query('TRUNCATE TABLE refresh_tokens')
  await pool.query('TRUNCATE TABLE users')
  await pool.query('SET FOREIGN_KEY_CHECKS = 1')
}
