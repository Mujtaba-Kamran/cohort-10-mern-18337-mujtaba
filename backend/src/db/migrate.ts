import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createConnection } from 'mysql2/promise'
import type { RowDataPacket } from 'mysql2/promise'
import type { DbConfig } from './pool.js'

const MIGRATIONS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations')

interface MigrationRow extends RowDataPacket {
  name: string
}

export async function runMigrations(config: DbConfig): Promise<string[]> {
  const connection = await createConnection({
    host: config.host,
    port: config.port,
    user: config.user,
    password: config.password,
    database: config.database,
    multipleStatements: true,
    charset: 'utf8mb4',
    allowPublicKeyRetrieval: true,
  })

  try {
    await connection.query(
      'CREATE TABLE IF NOT EXISTS schema_migrations (name VARCHAR(255) PRIMARY KEY, applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3))',
    )

    const files = (await readdir(MIGRATIONS_DIR)).filter((file) => file.endsWith('.sql')).sort()
    const [rows] = await connection.query<MigrationRow[]>('SELECT name FROM schema_migrations')
    const appliedNames = new Set(rows.map((row) => row.name))
    const appliedNow: string[] = []

    for (const file of files) {
      if (appliedNames.has(file)) {
        continue
      }
      const sql = await readFile(path.join(MIGRATIONS_DIR, file), 'utf8')
      await connection.query(sql)
      await connection.query('INSERT INTO schema_migrations (name) VALUES (?)', [file])
      appliedNow.push(file)
    }

    return appliedNow
  } finally {
    await connection.end()
  }
}
