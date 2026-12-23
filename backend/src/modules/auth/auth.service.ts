import { randomUUID } from 'node:crypto'
import bcrypt from 'bcryptjs'
import type { Logger } from '../../common/logger.js'
import { AuthenticationError, ConflictError } from '../../common/errors.js'
import type { UserRecord, UsersRepository } from './users.repository.js'
import type { RefreshTokensRepository } from './refresh-tokens.repository.js'
import { generateRefreshToken, hashRefreshToken, signAccessToken } from './tokens.js'
import type { AccessTokenConfig } from './tokens.js'

// compared against when the email is unknown, so login takes the same
// amount of time either way and accounts cannot be probed by timing
const DUMMY_HASH = '$2b$10$kABK3Bg6VwEYJ.gCARSEkO1qyqWQhYszISbwN2.DuE8FWu1MZnH5G'

export interface SignUpInput {
  name: string
  email: string
  password: string
}

export interface LogInInput {
  email: string
  password: string
}

export interface PublicUser {
  id: string
  email: string
  name: string
  createdAt: Date
  updatedAt: Date
}

export interface AuthResult {
  user: PublicUser
  accessToken: string
  refreshToken: string
}

export interface AuthServiceDeps {
  users: UsersRepository
  refreshTokens: RefreshTokensRepository
  accessToken: AccessTokenConfig
  refreshTokenTtlDays: number
  bcryptCost: number
  logger: Logger
  // the current time, replaceable in tests
  now?: () => number
}

// a cookie that was just rotated and is sent again within this window is a
// second tab restoring its session at the same moment, not a stolen cookie.
// a replay later than this is treated as theft and ends every session of the user
const REUSE_GRACE_MS = 10_000

function toPublicUser(user: UserRecord): PublicUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  }
}

export class AuthService {
  private readonly deps: AuthServiceDeps

  constructor(deps: AuthServiceDeps) {
    this.deps = deps
  }

  async signUp(input: SignUpInput): Promise<AuthResult> {
    const email = input.email.toLowerCase()
    const existing = await this.deps.users.findByEmail(email)
    if (existing) {
      throw new ConflictError('an account with this email already exists')
    }

    const passwordHash = await bcrypt.hash(input.password, this.deps.bcryptCost)
    const user = await this.deps.users.create({
      id: randomUUID(),
      email,
      name: input.name,
      passwordHash,
    })

    const result = await this.issueTokens(user)
    this.deps.logger.info({ userId: user.id }, 'auth.signup')
    return result
  }

  async logIn(input: LogInInput): Promise<AuthResult> {
    const user = await this.deps.users.findByEmail(input.email.toLowerCase())
    const passwordMatches = user
      ? await bcrypt.compare(input.password, user.passwordHash)
      : await bcrypt.compare(input.password, DUMMY_HASH)

    if (!user || !passwordMatches) {
      this.deps.logger.warn({ email: input.email }, 'auth.login_failed')
      throw new AuthenticationError('invalid email or password')
    }

    await this.deps.refreshTokens.deleteExpiredForUser(user.id)
    const result = await this.issueTokens(user)
    this.deps.logger.info({ userId: user.id }, 'auth.login')
    return result
  }

  async refresh(refreshToken: string | undefined): Promise<AuthResult> {
    if (!refreshToken) {
      throw new AuthenticationError('no session to refresh', 'TOKEN_INVALID')
    }

    const stored = await this.deps.refreshTokens.findByTokenHash(hashRefreshToken(refreshToken))
    if (!stored) {
      throw new AuthenticationError('session no longer valid', 'TOKEN_INVALID')
    }

    if (stored.revokedAt) {
      const sinceRevoked = this.now() - stored.revokedAt.getTime()
      if (sinceRevoked >= REUSE_GRACE_MS) {
        // a rotated token replayed long after it was replaced is a leaked cookie
        // so every session of this user is removed
        const removed = await this.deps.refreshTokens.deleteAllForUser(stored.userId)
        this.deps.logger.warn({ userId: stored.userId, removed, sinceRevoked }, 'auth.refresh_reuse_detected')
        throw new AuthenticationError('session no longer valid', 'TOKEN_INVALID')
      }
      // inside the window this is a second tab, so it simply gets its own pair
      this.deps.logger.info({ userId: stored.userId, sinceRevoked }, 'auth.refresh_overlap')
    }

    if (stored.expiresAt.getTime() < this.now()) {
      throw new AuthenticationError('the session has expired, log in again', 'TOKEN_EXPIRED')
    }

    const user = await this.deps.users.findById(stored.userId)
    if (!user) {
      throw new AuthenticationError('account no longer exists')
    }

    await this.deps.refreshTokens.markRotated(stored.id, new Date(this.now()))
    await this.deps.refreshTokens.deleteExpiredForUser(user.id)
    const result = await this.issueTokens(user)
    this.deps.logger.info({ userId: user.id }, 'auth.refresh')
    return result
  }

  async logOut(refreshToken: string | undefined): Promise<void> {
    if (!refreshToken) {
      return
    }
    const stored = await this.deps.refreshTokens.findByTokenHash(hashRefreshToken(refreshToken))
    if (!stored || stored.revokedAt) {
      return
    }
    // the row is removed rather than revoked, so a logged out cookie is gone for good
    await this.deps.refreshTokens.deleteById(stored.id)
    this.deps.logger.info({ userId: stored.userId }, 'auth.logout')
  }

  async me(userId: string): Promise<PublicUser> {
    const user = await this.deps.users.findById(userId)
    if (!user) {
      throw new AuthenticationError('account no longer exists')
    }
    return toPublicUser(user)
  }

  private now(): number {
    return (this.deps.now ?? Date.now)()
  }

  private async issueTokens(user: UserRecord): Promise<AuthResult> {
    const accessToken = signAccessToken(user.id, this.deps.accessToken)
    const refreshToken = generateRefreshToken()
    await this.deps.refreshTokens.create({
      id: randomUUID(),
      userId: user.id,
      tokenHash: hashRefreshToken(refreshToken),
      expiresAt: new Date(this.now() + this.deps.refreshTokenTtlDays * 86_400_000),
    })
    return { user: toPublicUser(user), accessToken, refreshToken }
  }
}
