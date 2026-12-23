import type { Pool, RowDataPacket } from 'mysql2/promise'

export interface NewRefreshToken {
  id: string
  userId: string
  tokenHash: string
  expiresAt: Date
}

export interface RefreshTokenRecord {
  id: string
  userId: string
  tokenHash: string
  expiresAt: Date
  revokedAt: Date | null
  createdAt: Date
}

interface RefreshTokenRow extends RowDataPacket {
  id: string
  user_id: string
  token_hash: string
  expires_at: Date
  revoked_at: Date | null
  created_at: Date
}

function toRecord(row: RefreshTokenRow): RefreshTokenRecord {
  return {
    id: row.id,
    userId: row.user_id,
    tokenHash: row.token_hash,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
    createdAt: row.created_at,
  }
}

const SELECT_COLUMNS = 'id, user_id, token_hash, expires_at, revoked_at, created_at'

export class RefreshTokensRepository {
  private readonly pool: Pool

  constructor(pool: Pool) {
    this.pool = pool
  }

  async create(token: NewRefreshToken): Promise<void> {
    await this.pool.execute(
      'INSERT INTO refresh_tokens (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)',
      [token.id, token.userId, token.tokenHash, token.expiresAt],
    )
  }

  async findByTokenHash(tokenHash: string): Promise<RefreshTokenRecord | null> {
    const [rows] = await this.pool.execute<RefreshTokenRow[]>(
      `SELECT ${SELECT_COLUMNS} FROM refresh_tokens WHERE token_hash = ?`,
      [tokenHash],
    )
    const row = rows[0]
    return row ? toRecord(row) : null
  }

  // rotation is the only thing that revokes a token. a revoked row is kept so a
  // replay can be told apart from an unknown cookie. the time comes from the app
  // rather than the database clock, so the two are never compared across machines
  async markRotated(id: string, rotatedAt: Date): Promise<void> {
    await this.pool.execute('UPDATE refresh_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL', [
      rotatedAt,
      id,
    ])
  }

  // logging out removes the row, so that cookie comes back as unknown and can
  // never be mistaken for a token that was merely rotated
  async deleteById(id: string): Promise<void> {
    await this.pool.execute('DELETE FROM refresh_tokens WHERE id = ?', [id])
  }

  // used when a cookie has leaked. every session of the user is removed
  async deleteAllForUser(userId: string): Promise<number> {
    const [result] = await this.pool.execute('DELETE FROM refresh_tokens WHERE user_id = ?', [userId])
    return (result as { affectedRows?: number }).affectedRows ?? 0
  }

  async deleteExpiredForUser(userId: string): Promise<void> {
    // revoked rows are kept so token reuse stays detectable
    await this.pool.execute(
      'DELETE FROM refresh_tokens WHERE user_id = ? AND expires_at < CURRENT_TIMESTAMP(3)',
      [userId],
    )
  }
}
