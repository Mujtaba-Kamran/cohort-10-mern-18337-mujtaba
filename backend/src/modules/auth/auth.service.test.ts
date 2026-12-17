import { expect } from 'chai'
import { pino } from 'pino'
import { AuthService } from './auth.service.js'
import type { AuthServiceDeps } from './auth.service.js'
import type { NewRefreshToken, RefreshTokenRecord } from './refresh-tokens.repository.js'
import type { NewUser, UserRecord } from './users.repository.js'
import { AuthenticationError, ConflictError } from '../../common/errors.js'

class FakeUsers {
  private readonly rows = new Map<string, UserRecord>()

  async create(user: NewUser): Promise<UserRecord> {
    const record: UserRecord = { ...user, createdAt: new Date(), updatedAt: new Date() }
    this.rows.set(record.id, record)
    return record
  }

  async findById(id: string): Promise<UserRecord | null> {
    return this.rows.get(id) ?? null
  }

  async findByEmail(email: string): Promise<UserRecord | null> {
    for (const record of this.rows.values()) {
      if (record.email === email) {
        return record
      }
    }
    return null
  }
}

class FakeRefreshTokens {
  private readonly rows = new Map<string, RefreshTokenRecord>()

  async create(token: NewRefreshToken): Promise<void> {
    this.rows.set(token.tokenHash, {
      id: token.id,
      userId: token.userId,
      tokenHash: token.tokenHash,
      expiresAt: token.expiresAt,
      revokedAt: null,
      createdAt: new Date(),
    })
  }

  async findByTokenHash(tokenHash: string): Promise<RefreshTokenRecord | null> {
    return this.rows.get(tokenHash) ?? null
  }

  async markRotated(id: string, rotatedAt: Date): Promise<void> {
    for (const record of this.rows.values()) {
      if (record.id === id) {
        record.revokedAt = rotatedAt
      }
    }
  }

  async deleteById(id: string): Promise<void> {
    for (const [key, record] of this.rows) {
      if (record.id === id) {
        this.rows.delete(key)
      }
    }
  }

  async deleteAllForUser(userId: string): Promise<number> {
    let count = 0
    for (const [key, record] of this.rows) {
      if (record.userId === userId) {
        this.rows.delete(key)
        count += 1
      }
    }
    return count
  }

  async deleteExpiredForUser(): Promise<void> {
    // nothing expires inside these tests
  }
}

describe('auth service', () => {
  let users: FakeUsers
  let refreshTokens: FakeRefreshTokens
  let service: AuthService
  let clock: { now: number }

  beforeEach(() => {
    users = new FakeUsers()
    refreshTokens = new FakeRefreshTokens()
    clock = { now: Date.now() }
    const deps: AuthServiceDeps = {
      users: users as unknown as AuthServiceDeps['users'],
      refreshTokens: refreshTokens as unknown as AuthServiceDeps['refreshTokens'],
      accessToken: { secret: 'a'.repeat(40), ttl: '15m' },
      refreshTokenTtlDays: 7,
      bcryptCost: 4,
      logger: pino({ level: 'silent' }),
      now: () => clock.now,
    }
    service = new AuthService(deps)
  })

  const sampleSignUp = { name: 'Amina Khan', email: 'Amina@Example.com', password: 'long enough password' }

  async function signUpAndLogIn() {
    await service.signUp(sampleSignUp)
    return await service.logIn({ email: 'amina@example.com', password: 'long enough password' })
  }

  it('signs up with a hashed password and a normalized email', async () => {
    const result = await service.signUp(sampleSignUp)

    expect(result.user.email).to.equal('amina@example.com')
    expect(typeof result.accessToken).to.equal('string')
    expect(result.accessToken.length).to.be.greaterThan(20)
    expect(result.refreshToken.length).to.equal(64)

    const stored = await users.findByEmail('amina@example.com')
    expect(stored?.passwordHash).to.not.equal('long enough password')
    expect(stored?.passwordHash?.startsWith('$2')).to.equal(true)
  })

  it('rejects a duplicate email with a conflict', async () => {
    await service.signUp(sampleSignUp)

    try {
      await service.signUp(sampleSignUp)
      throw new Error('expected a conflict')
    } catch (err) {
      expect(err).to.be.instanceOf(ConflictError)
    }
  })

  it('logs in with valid credentials', async () => {
    await service.signUp(sampleSignUp)
    const result = await service.logIn({ email: 'amina@example.com', password: 'long enough password' })

    expect(result.user.email).to.equal('amina@example.com')
    expect(result.refreshToken).to.have.length(64)
  })

  it('answers wrong password and unknown email with the same message', async () => {
    await service.signUp(sampleSignUp)

    const wrongPassword = await service
      .logIn({ email: 'amina@example.com', password: 'nope' })
      .catch((err: unknown) => err)
    const unknownEmail = await service
      .logIn({ email: 'nobody@example.com', password: 'nope' })
      .catch((err: unknown) => err)

    expect(wrongPassword).to.be.instanceOf(AuthenticationError)
    expect(unknownEmail).to.be.instanceOf(AuthenticationError)
    expect((wrongPassword as Error).message).to.equal((unknownEmail as Error).message)
  })

  it('rotates the refresh token on refresh', async () => {
    const login = await signUpAndLogIn()
    const oldRefreshToken = login.refreshToken

    const refreshed = await service.refresh(oldRefreshToken)

    expect(refreshed.refreshToken).to.not.equal(oldRefreshToken)
    const oldRecord = await refreshTokens.findByTokenHash(oldRefreshToken)
    expect(oldRecord?.revokedAt).to.not.equal(null)
  })

  it('lets a second tab refresh with a cookie that was just rotated', async () => {
    const login = await signUpAndLogIn()
    const firstTab = await service.refresh(login.refreshToken)

    // both tabs sent the same cookie because they loaded at the same moment
    const secondTab = await service.refresh(login.refreshToken)

    expect(secondTab.refreshToken).to.not.equal(firstTab.refreshToken)
    // and both tabs keep a working session afterwards
    expect((await service.refresh(firstTab.refreshToken)).accessToken.length).to.be.greaterThan(20)
    expect((await service.refresh(secondTab.refreshToken)).accessToken.length).to.be.greaterThan(20)
  })

  it('revokes the whole family when a rotated token is replayed long after', async () => {
    const login = await signUpAndLogIn()
    const oldRefreshToken = login.refreshToken
    const secondLogin = await service.refresh(oldRefreshToken)

    // well past the window in which a replay counts as a second tab
    clock.now += 60_000

    try {
      await service.refresh(oldRefreshToken)
      throw new Error('expected token reuse to fail')
    } catch (err) {
      expect(err).to.be.instanceOf(AuthenticationError)
    }

    const replay = await service.refresh(secondLogin.refreshToken).catch((err: unknown) => err)
    expect(replay).to.be.instanceOf(AuthenticationError)
    expect((replay as Error).message).to.equal('session no longer valid')
  })

  it('logs out for good, a logged out cookie is refused at once', async () => {
    const login = await signUpAndLogIn()

    await service.logOut(login.refreshToken)
    const reuse = await service.refresh(login.refreshToken).catch((err: unknown) => err)

    expect(reuse).to.be.instanceOf(AuthenticationError)
  })

  it('returns the profile for the authenticated user', async () => {
    const login = await signUpAndLogIn()
    const profile = await service.me(login.user.id)

    expect(profile.email).to.equal('amina@example.com')
  })
})
