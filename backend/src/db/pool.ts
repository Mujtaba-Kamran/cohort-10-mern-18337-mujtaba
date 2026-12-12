import { createPool } from 'mysql2/promise'
import type { Pool } from 'mysql2/promise'

export interface DbConfig {
  host: string
  port: number
  user: string
  password: string
  database: string
}

export function createDbPool(config: DbConfig): Pool {
  return createPool({
    host: config.host,
    port: config.port,
    user: config.user,
    password: config.password,
    database: config.database,
    connectionLimit: 10,
    charset: 'utf8mb4',
    timezone: 'Z',
    decimalNumbers: true,
    // mysql 8 asks for the rsa public key over plaintext on first connect,
    // which mysql2 refuses unless this is set. fine for local development.
    allowPublicKeyRetrieval: true,
  })
}
