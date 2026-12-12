import type { Pool, RowDataPacket } from 'mysql2/promise'

export interface NewUser {
  id: string
  email: string
  name: string
  passwordHash: string
}

export interface UserRecord {
  id: string
  email: string
  name: string
  passwordHash: string
  createdAt: Date
  updatedAt: Date
}

interface UserRow extends RowDataPacket {
  id: string
  email: string
  name: string
  password_hash: string
  created_at: Date
  updated_at: Date
}

function toRecord(row: UserRow): UserRecord {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    passwordHash: row.password_hash,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

const SELECT_COLUMNS = 'id, email, name, password_hash, created_at, updated_at'

export class UsersRepository {
  private readonly pool: Pool

  constructor(pool: Pool) {
    this.pool = pool
  }

  async create(user: NewUser): Promise<UserRecord> {
    await this.pool.execute('INSERT INTO users (id, email, name, password_hash) VALUES (?, ?, ?, ?)', [
      user.id,
      user.email,
      user.name,
      user.passwordHash,
    ])
    const created = await this.findById(user.id)
    if (!created) {
      throw new Error(`user ${user.id} was not found right after insert`)
    }
    return created
  }

  async findById(id: string): Promise<UserRecord | null> {
    const [rows] = await this.pool.execute<UserRow[]>(
      `SELECT ${SELECT_COLUMNS} FROM users WHERE id = ?`,
      [id],
    )
    const row = rows[0]
    return row ? toRecord(row) : null
  }

  async findByEmail(email: string): Promise<UserRecord | null> {
    const [rows] = await this.pool.execute<UserRow[]>(
      `SELECT ${SELECT_COLUMNS} FROM users WHERE email = ?`,
      [email],
    )
    const row = rows[0]
    return row ? toRecord(row) : null
  }
}
