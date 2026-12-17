import type { Pool, RowDataPacket } from 'mysql2/promise'
import type { NoteDocument } from './content.js'

export type NoteStatus = 'active' | 'archived'

export interface NewNote {
  id: string
  userId: string
  title: string
  content: NoteDocument
  contentText: string
  tags: string[]
  status: NoteStatus
  isPinned: boolean
}

export interface NotePatch {
  title?: string
  content?: NoteDocument
  contentText?: string
  tags?: string[]
  status?: NoteStatus
  isPinned?: boolean
}

export interface NoteRecord {
  id: string
  userId: string
  title: string
  content: NoteDocument
  contentText: string
  tags: string[]
  status: NoteStatus
  isPinned: boolean
  createdAt: Date
  updatedAt: Date
}

export interface ListOptions {
  status: NoteStatus | 'all'
  page: number
  limit: number
}

export interface NotePage {
  items: NoteRecord[]
  total: number
}

interface NoteRow extends RowDataPacket {
  id: string
  user_id: string
  title: string
  content: NoteDocument
  content_text: string
  tags: string[]
  status: string
  is_pinned: number
  created_at: Date
  updated_at: Date
}

function toRecord(row: NoteRow): NoteRecord {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    content: row.content,
    contentText: row.content_text,
    tags: row.tags,
    status: row.status === 'archived' ? 'archived' : 'active',
    isPinned: row.is_pinned === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

const SELECT_COLUMNS =
  'id, user_id, title, content, content_text, tags, status, is_pinned, created_at, updated_at'

// every patch column is mapped from this fixed table, never from client input
const PATCH_COLUMNS: Record<keyof NotePatch, string> = {
  title: 'title',
  content: 'content',
  contentText: 'content_text',
  tags: 'tags',
  status: 'status',
  isPinned: 'is_pinned',
}

function encodePatchValue(value: unknown): string | number {
  if (typeof value === 'boolean') {
    return value ? 1 : 0
  }
  if (typeof value === 'string') {
    return value
  }
  return JSON.stringify(value)
}

type SqlParam = string | number

export class NotesRepository {
  private readonly pool: Pool

  constructor(pool: Pool) {
    this.pool = pool
  }

  async create(note: NewNote): Promise<NoteRecord> {
    await this.pool.execute(
      `INSERT INTO notes (id, user_id, title, content, content_text, tags, status, is_pinned)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        note.id,
        note.userId,
        note.title,
        JSON.stringify(note.content),
        note.contentText,
        JSON.stringify(note.tags),
        note.status,
        note.isPinned ? 1 : 0,
      ],
    )
    const created = await this.findById(note.id, note.userId)
    if (!created) {
      throw new Error(`note ${note.id} was not found right after insert`)
    }
    return created
  }

  async findById(id: string, userId: string): Promise<NoteRecord | null> {
    const [rows] = await this.pool.execute<NoteRow[]>(
      `SELECT ${SELECT_COLUMNS} FROM notes WHERE id = ? AND user_id = ?`,
      [id, userId],
    )
    const row = rows[0]
    return row ? toRecord(row) : null
  }

  async list(userId: string, options: ListOptions): Promise<NotePage> {
    const page = Math.max(1, Math.floor(options.page))
    const limit = Math.min(100, Math.max(1, Math.floor(options.limit)))
    const offset = (page - 1) * limit

    const filters = ['user_id = ?']
    const params: SqlParam[] = [userId]
    if (options.status !== 'all') {
      filters.push('status = ?')
      params.push(options.status)
    }
    const where = filters.join(' AND ')

    const [countRows] = await this.pool.execute<RowDataPacket[]>(
      `SELECT COUNT(*) AS total FROM notes WHERE ${where}`,
      params,
    )
    const total = Number(countRows[0]?.total ?? 0)

    // page and limit are clamped integers computed above, never raw client input
    const [rows] = await this.pool.execute<NoteRow[]>(
      `SELECT ${SELECT_COLUMNS} FROM notes WHERE ${where}
       ORDER BY updated_at DESC, id DESC
       LIMIT ${limit} OFFSET ${offset}`,
      params,
    )

    return { items: rows.map(toRecord), total }
  }

  async update(id: string, userId: string, patch: NotePatch): Promise<NoteRecord | null> {
    const assignments: string[] = []
    const params: SqlParam[] = []

    for (const key of Object.keys(patch) as (keyof NotePatch)[]) {
      const value = patch[key]
      if (value === undefined) {
        continue
      }
      assignments.push(`${PATCH_COLUMNS[key]} = ?`)
      params.push(encodePatchValue(value))
    }

    if (assignments.length === 0) {
      return this.findById(id, userId)
    }

    params.push(id, userId)
    await this.pool.execute(`UPDATE notes SET ${assignments.join(', ')} WHERE id = ? AND user_id = ?`, params)
    return this.findById(id, userId)
  }

  async delete(id: string, userId: string): Promise<boolean> {
    const [result] = await this.pool.execute('DELETE FROM notes WHERE id = ? AND user_id = ?', [id, userId])
    const affected = (result as { affectedRows?: number }).affectedRows ?? 0
    return affected > 0
  }
}
