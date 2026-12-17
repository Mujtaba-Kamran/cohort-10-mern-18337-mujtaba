import { randomUUID } from 'node:crypto'
import type { Logger } from '../../common/logger.js'
import { NotFoundError, ValidationError } from '../../common/errors.js'
import type { NotePatch, NoteRecord, NotesRepository } from './notes.repository.js'
import { contentToPlainText, parseNoteContent } from './content.js'
import type { NoteDocument } from './content.js'

export interface NotesServiceDeps {
  notes: NotesRepository
  logger: Logger
}

export interface NoteListQuery {
  status?: string
  page?: string
  limit?: string
}

export interface NoteMeta {
  page: number
  limit: number
  total: number
}

export interface NoteListResult {
  items: Array<NoteRecord & { excerpt: string }>
  meta: NoteMeta
}

function toExcerpt(record: NoteRecord): NoteRecord & { excerpt: string } {
  return { ...record, excerpt: record.contentText.slice(0, 140) }
}

// trims, drops empties and dedupes tags case insensitively,
// keeping the first spelling of each
function normalizeTags(tags: string[] | undefined): string[] {
  if (!tags) {
    return []
  }
  const seen = new Set<string>()
  const unique: string[] = []
  for (const rawTag of tags) {
    const tag = rawTag.trim()
    if (tag.length === 0) {
      continue
    }
    const key = tag.toLowerCase()
    if (seen.has(key)) {
      continue
    }
    seen.add(key)
    unique.push(tag)
  }
  return unique
}

const EMPTY_DOCUMENT: NoteDocument = { type: 'doc', content: [] }

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export class NotesService {
  private readonly deps: NotesServiceDeps

  constructor(deps: NotesServiceDeps) {
    this.deps = deps
  }

  async create(
    userId: string,
    input: { title?: string; content?: unknown; tags?: string[] },
  ): Promise<NoteRecord & { excerpt: string }> {
    const doc = input.content === undefined ? EMPTY_DOCUMENT : parseNoteContent(input.content)
    const contentText = contentToPlainText(doc)
    const record = await this.deps.notes.create({
      id: randomUUID(),
      userId,
      title: input.title ?? 'Untitled',
      content: doc,
      contentText,
      tags: normalizeTags(input.tags),
      status: 'active',
      isPinned: false,
    })
    this.deps.logger.info({ userId, noteId: record.id }, 'note.created')
    return toExcerpt(record)
  }

  async get(userId: string, id: string): Promise<NoteRecord> {
    this.assertValidId(id)
    const record = await this.deps.notes.findById(id, userId)
    if (!record) {
      throw new NotFoundError('note not found')
    }
    return record
  }

  async list(userId: string, query: NoteListQuery): Promise<NoteListResult> {
    const status = query.status === 'archived' || query.status === 'all' ? query.status : 'active'
    const page = Math.max(1, Number.parseInt(query.page ?? '1', 10) || 1)
    const limitRaw = Number.parseInt(query.limit ?? '20', 10)
    const limit = Math.min(100, Math.max(1, Number.isNaN(limitRaw) ? 20 : limitRaw))

    const page_ = await this.deps.notes.list(userId, { status, page, limit })
    return {
      items: page_.items.map(toExcerpt),
      meta: { page, limit, total: page_.total },
    }
  }

  async update(userId: string, id: string, input: Record<string, unknown>): Promise<NoteRecord> {
    this.assertValidId(id)
    const existing = await this.deps.notes.findById(id, userId)
    if (!existing) {
      throw new NotFoundError('note not found')
    }

    const patch: NotePatch = {}
    if (typeof input['title'] === 'string') {
      patch.title = input['title']
    }
    if (input['content'] !== undefined) {
      const doc = parseNoteContent(input['content'])
      patch.content = doc
      patch.contentText = contentToPlainText(doc)
    }
    if (Array.isArray(input['tags'])) {
      patch.tags = normalizeTags(input['tags'] as string[])
    }
    if (input['status'] === 'active' || input['status'] === 'archived') {
      patch.status = input['status']
    }
    if (typeof input['isPinned'] === 'boolean') {
      patch.isPinned = input['isPinned']
    }

    const updated = await this.deps.notes.update(id, userId, patch)
    if (!updated) {
      throw new NotFoundError('note not found')
    }
    this.deps.logger.info({ userId, noteId: id }, 'note.updated')
    return updated
  }

  async delete(userId: string, id: string): Promise<void> {
    this.assertValidId(id)
    const deleted = await this.deps.notes.delete(id, userId)
    if (!deleted) {
      throw new NotFoundError('note not found')
    }
    this.deps.logger.info({ userId, noteId: id }, 'note.deleted')
  }

  // malformed ids can only come from a url, and they answer with not found
  // so real note ids are never confirmed to exist
  private assertValidId(id: string): void {
    if (!UUID_PATTERN.test(id)) {
      throw new ValidationError('the note id is not valid', [{ path: 'id', message: 'invalid note id' }])
    }
  }
}
