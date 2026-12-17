import { expect } from 'chai'
import { randomUUID } from 'node:crypto'
import type { Pool } from 'mysql2/promise'
import { prepareTestDatabase, resetTables } from '../../db/test-bootstrap.js'
import { UsersRepository } from './users.repository.js'

const runDbTests = process.env.RUN_DB_TESTS === '1' ? describe : describe.skip

runDbTests('users repository', () => {
  let pool: Pool
  let users: UsersRepository

  before(async () => {
    pool = await prepareTestDatabase()
    users = new UsersRepository(pool)
  })

  beforeEach(async () => {
    await resetTables(pool)
  })

  after(async () => {
    await pool.end()
  })

  function sampleUser(email = 'amina@example.com') {
    return {
      id: randomUUID(),
      email,
      name: 'Amina Khan',
      passwordHash: 'a'.repeat(60),
    }
  }

  it('creates a user and reads it back by id and email', async () => {
    const created = await users.create(sampleUser())

    expect(typeof created.id).to.equal('string')
    expect(created.email).to.equal('amina@example.com')
    expect(created.name).to.equal('Amina Khan')

    const byId = await users.findById(created.id)
    expect(byId?.email).to.equal('amina@example.com')
    expect(byId?.passwordHash).to.have.length(60)

    const byEmail = await users.findByEmail('amina@example.com')
    expect(byEmail?.id).to.equal(created.id)
  })

  it('returns null when no user matches', async () => {
    expect(await users.findById(randomUUID())).to.equal(null)
    expect(await users.findByEmail('nobody@example.com')).to.equal(null)
  })

  it('rejects a duplicate email with a mysql duplicate key error', async () => {
    await users.create(sampleUser())

    try {
      await users.create(sampleUser())
      throw new Error('expected the duplicate insert to fail')
    } catch (err) {
      const code = (err as { code?: string }).code
      expect(code).to.equal('ER_DUP_ENTRY')
    }
  })

  it('treats emails case insensitively in the unique index', async () => {
    await users.create(sampleUser('case@example.com'))

    try {
      await users.create(sampleUser('CASE@EXAMPLE.COM'))
      throw new Error('expected the case variant insert to fail')
    } catch (err) {
      const code = (err as { code?: string }).code
      expect(code).to.equal('ER_DUP_ENTRY')
    }
  })
})
