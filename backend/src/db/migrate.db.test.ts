import { expect } from 'chai'
import type { Pool, RowDataPacket } from 'mysql2/promise'
import { prepareTestDatabase, resetTables } from './test-bootstrap.js'
import { runMigrations } from './migrate.js'
import { testDbConfigFromEnv } from './test-bootstrap.js'

const runDbTests = process.env.RUN_DB_TESTS === '1' ? describe : describe.skip

runDbTests('migration runner', () => {
  let pool: Pool

  before(async () => {
    pool = await prepareTestDatabase()
  })

  beforeEach(async () => {
    await resetTables(pool)
  })

  after(async () => {
    await pool.end()
  })

  async function tableExists(name: string): Promise<boolean> {
    const [rows] = await pool.query<RowDataPacket[]>('SHOW TABLES LIKE ?', [name])
    return rows.length === 1
  }

  it('applies pending migrations and creates the tables', async () => {
    const applied = await runMigrations(testDbConfigFromEnv())
    expect(applied).to.have.length(0)

    expect(await tableExists('users')).to.equal(true)
    expect(await tableExists('notes')).to.equal(true)
    expect(await tableExists('refresh_tokens')).to.equal(true)
    expect(await tableExists('schema_migrations')).to.equal(true)
  })

  it('does not reapply migrations that already ran', async () => {
    const first = await runMigrations(testDbConfigFromEnv())
    const second = await runMigrations(testDbConfigFromEnv())

    expect(first).to.have.length(0)
    expect(second).to.have.length(0)
  })
})
