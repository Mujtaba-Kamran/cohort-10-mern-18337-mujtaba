import { expect } from 'chai'
import { randomUUID } from 'node:crypto'
import type { Pool } from 'mysql2/promise'
import { prepareTestDatabase, resetTables } from '../../db/test-bootstrap.js'
import { UsersRepository } from '../auth/users.repository.js'
import { NotesRepository } from './notes.repository.js'
import type { NewNote } from './notes.repository.js'

const runDbTests = process.env.RUN_DB_TESTS === '1' ? describe : describe.skip

runDbTests('notes repository', () => {
  let pool: Pool
  let users: UsersRepository
  let notes: NotesRepository
  let userId: string

  before(async () => {
    pool = await prepareTestDatabase()
    users = new UsersRepository(pool)
    notes = new NotesRepository(pool)
  })

  beforeEach(async () => {
    await resetTables(pool)
    const user = await users.create({
      id: randomUUID(),
      email: 'note-owner@example.com',
      name: 'Note Owner',
      passwordHash: 'a'.repeat(60),
    })
    userId = user.id
  })

  after(async () => {
    await pool.end()
  })

  function sampleNote(overrides: Partial<NewNote> = {}): NewNote {
    return {
      id: randomUUID(),
      userId,
      title: 'Weekly plan',
      content: { type: 'doc', content: [] },
      contentText: 'plan for the week',
      tags: ['work'],
      status: 'active',
      isPinned: false,
      ...overrides,
    }
  }

  it('creates a note and reads it back for its owner', async () => {
    const created = await notes.create(sampleNote())

    expect(created.title).to.equal('Weekly plan')
    expect(created.tags).to.deep.equal(['work'])
    expect(created.status).to.equal('active')
    expect(created.isPinned).to.equal(false)
    expect(created.content).to.deep.equal({ type: 'doc', content: [] })

    const fetched = await notes.findById(created.id, userId)
    expect(fetched?.id).to.equal(created.id)
  })

  it('hides notes from other users', async () => {
    const created = await notes.create(sampleNote())
    expect(await notes.findById(created.id, randomUUID())).to.equal(null)
  })

  it('lists notes newest first with pagination and a total', async () => {
    const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
    const oldest = await notes.create(sampleNote({ title: 'oldest' }))
    await pause(15)
    const middle = await notes.create(sampleNote({ title: 'middle' }))
    await pause(15)
    const newest = await notes.create(sampleNote({ title: 'newest' }))

    const page1 = await notes.list(userId, { status: 'all', page: 1, limit: 2 })
    expect(page1.total).to.equal(3)
    expect(page1.items).to.have.length(2)
    expect(page1.items[0]?.id).to.equal(newest.id)
    expect(page1.items[1]?.id).to.equal(middle.id)

    const page2 = await notes.list(userId, { status: 'all', page: 2, limit: 2 })
    expect(page2.items).to.have.length(1)
    expect(page2.items[0]?.id).to.equal(oldest.id)
  })

  it('filters the list by status', async () => {
    await notes.create(sampleNote({ title: 'kept', status: 'active' }))
    await notes.create(sampleNote({ title: 'stored away', status: 'archived' }))

    const active = await notes.list(userId, { status: 'active', page: 1, limit: 10 })
    expect(active.total).to.equal(1)
    expect(active.items[0]?.title).to.equal('kept')

    const archived = await notes.list(userId, { status: 'archived', page: 1, limit: 10 })
    expect(archived.total).to.equal(1)
    expect(archived.items[0]?.title).to.equal('stored away')
  })

  it('applies partial updates', async () => {
    const created = await notes.create(sampleNote())

    const updated = await notes.update(created.id, userId, {
      title: 'renamed',
      isPinned: true,
      tags: ['work', 'home'],
    })

    expect(updated?.title).to.equal('renamed')
    expect(updated?.isPinned).to.equal(true)
    expect(updated?.tags).to.deep.equal(['work', 'home'])
    expect(updated?.contentText).to.equal('plan for the week')
  })

  it('deletes only the owners note', async () => {
    const created = await notes.create(sampleNote())

    expect(await notes.delete(created.id, randomUUID())).to.equal(false)
    expect(await notes.delete(created.id, userId)).to.equal(true)
    expect(await notes.findById(created.id, userId)).to.equal(null)
  })
})
