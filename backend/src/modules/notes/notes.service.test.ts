import { expect } from 'chai'
import { pino } from 'pino'
import { NotesService } from './notes.service.js'
import type { NotesServiceDeps } from './notes.service.js'
import type { ListOptions, NewNote, NotePatch, NoteRecord } from './notes.repository.js'
import { NotFoundError, ValidationError } from '../../common/errors.js'

class FakeNotesRepository {
  private readonly rows = new Map<string, NoteRecord>()

  async create(note: NewNote): Promise<NoteRecord> {
    const record: NoteRecord = { ...note, createdAt: new Date(), updatedAt: new Date() }
    this.rows.set(record.id, record)
    return record
  }

  async findById(id: string, userId: string): Promise<NoteRecord | null> {
    const record = this.rows.get(id)
    return record && record.userId === userId ? record : null
  }

  async list(userId: string, options: ListOptions): Promise<{ items: NoteRecord[]; total: number }> {
    const all = [...this.rows.values()].filter((record) => record.userId === userId)
    const filtered = options.status === 'all' ? all : all.filter((record) => record.status === options.status)
    const items = filtered.slice((options.page - 1) * options.limit, options.page * options.limit)
    return { items, total: filtered.length }
  }

  async update(id: string, userId: string, patch: NotePatch): Promise<NoteRecord | null> {
    const record = await this.findById(id, userId)
    if (!record) {
      return null
    }
    Object.assign(record, patch)
    return record
  }

  async delete(id: string, userId: string): Promise<boolean> {
    const record = await this.findById(id, userId)
    if (!record) {
      return false
    }
    this.rows.delete(id)
    return true
  }
}

describe('notes service', () => {
  let service: NotesService
  const userId = '11111111-1111-4111-8111-111111111111'
  const otherUserId = '22222222-2222-4222-8222-222222222222'

  beforeEach(() => {
    const deps: NotesServiceDeps = {
      notes: new FakeNotesRepository() as unknown as NotesServiceDeps['notes'],
      logger: pino({ level: 'silent' }),
    }
    service = new NotesService(deps)
  })

  const simpleContent = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hello' }] }] }

  it('creates a note with a plain text copy and an excerpt', async () => {
    const note = await service.create(userId, { title: 'plan', content: simpleContent, tags: ['work'] })

    expect(note.title).to.equal('plan')
    expect(note.contentText).to.equal('hello')
    expect(note.excerpt).to.equal('hello')
    expect(note.status).to.equal('active')
  })

  it('defaults the title and strips duplicate tags', async () => {
    const note = await service.create(userId, {
      content: simpleContent,
      tags: ['Work', 'work', '  home  '],
    })

    expect(note.title).to.equal('Untitled')
    expect(note.tags).to.deep.equal(['Work', 'home'])
  })

  it('rejects invalid rich text content', async () => {
    const bad = await service
      .create(userId, {
        content: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [{ type: 'text', text: 'x', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] }],
            },
          ],
        },
      })
      .catch((err: unknown) => err)

    expect(bad).to.be.instanceOf(ValidationError)
  })

  it('hides notes from other users on read, update and delete', async () => {
    const note = await service.create(userId, { content: simpleContent })

    expect(await service.get(otherUserId, note.id).catch((err: unknown) => err)).to.be.instanceOf(NotFoundError)
    expect(await service.update(otherUserId, note.id, { title: 'stolen' }).catch((err: unknown) => err)).to.be.instanceOf(
      NotFoundError,
    )
    expect(await service.delete(otherUserId, note.id).catch((err: unknown) => err)).to.be.instanceOf(NotFoundError)
  })

  it('returns not found for malformed ids', async () => {
    const err = await service.get(userId, 'not-a-uuid').catch((e: unknown) => e)
    expect(err).to.be.instanceOf(ValidationError)
  })

  it('updates title, tags, status and pin, and refreshes the plain text', async () => {
    const note = await service.create(userId, { title: 'first', content: simpleContent })

    const updated = await service.update(userId, note.id, {
      title: 'renamed',
      tags: ['home'],
      isPinned: true,
      status: 'archived',
      content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'new words' }] }] },
    })

    expect(updated?.title).to.equal('renamed')
    expect(updated?.tags).to.deep.equal(['home'])
    expect(updated?.isPinned).to.equal(true)
    expect(updated?.status).to.equal('archived')
    expect(updated?.contentText).to.equal('new words')
  })

  it('lists with status filter, pagination and excerpt metadata', async () => {
    await service.create(userId, { title: 'one', content: simpleContent })
    await service.create(userId, { title: 'two', content: simpleContent })
    const three = await service.create(userId, { title: 'three', content: simpleContent })
    await service.update(userId, three.id, { status: 'archived' })

    const active = await service.list(userId, { status: 'active', page: '1', limit: '1' })
    expect(active.meta.total).to.equal(2)
    expect(active.items).to.have.length(1)
    expect(typeof active.items[0]?.excerpt).to.equal('string')

    const archived = await service.list(userId, { status: 'archived', page: '1', limit: '10' })
    expect(archived.meta.total).to.equal(1)
    expect(archived.items[0]?.title).to.equal('three')

    const everything = await service.list(userId, { status: 'all', page: '1', limit: '10' })
    expect(everything.meta.total).to.equal(3)
  })
})
