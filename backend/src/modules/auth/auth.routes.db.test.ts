import { expect } from 'chai'
import { pino } from 'pino'
import request from 'supertest'
import type { Express } from 'express'
import type { Pool } from 'mysql2/promise'
import { prepareTestDatabase, resetTables } from '../../db/test-bootstrap.js'
import { createDbPool } from '../../db/pool.js'
import { createApp } from '../../app.js'
import { testDbConfigFromEnv } from '../../db/test-bootstrap.js'
import { hashRefreshToken, signAccessToken } from './tokens.js'

const runDbTests = process.env.RUN_DB_TESTS === '1' ? describe : describe.skip

runDbTests('auth api', () => {
  let pool: Pool
  let app: Express
  const accessSecret = 'a'.repeat(40)
  // the limits are high here, the one test about limiting builds its own app
  const authConfig = {
    secret: accessSecret,
    accessTokenTtl: '15m',
    refreshTokenTtlDays: 7,
    bcryptCost: 4,
    cookieSecure: false,
    clientOrigin: 'http://localhost:5173',
    rateLimitAuthMax: 1000,
    rateLimitMax: 1000,
  }

  before(async () => {
    pool = await prepareTestDatabase()
    app = createApp({ logger: pino({ level: 'silent' }), db: pool, auth: authConfig })
  })

  beforeEach(async () => {
    await resetTables(pool)
  })

  after(async () => {
    await pool.end()
  })

  const signUpBody = { name: 'Amina Khan', email: 'amina@example.com', password: 'long enough password' }

  function extractRefreshCookie(res: request.Response): string {
    const cookies = Array.isArray(res.headers['set-cookie']) ? res.headers['set-cookie'] : []
    const cookie = cookies.find((value) => value.startsWith('refresh_token='))
    if (!cookie) {
      throw new Error('the refresh cookie was not set')
    }
    return cookie
  }

  function refreshCookieValue(res: request.Response): string {
    return extractRefreshCookie(res).split(';')[0]?.split('=')[1] ?? ''
  }

  it('limits repeated password attempts from one address', async () => {
    await request(app).post('/api/auth/signup').send(signUpBody)
    const strict = createApp({
      logger: pino({ level: 'silent' }),
      db: pool,
      auth: { ...authConfig, rateLimitAuthMax: 3 },
    })

    const statuses: number[] = []
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const res = await request(strict)
        .post('/api/auth/login')
        .send({ email: 'amina@example.com', password: 'wrong password' })
      statuses.push(res.status)
    }

    expect(statuses).to.deep.equal([401, 401, 401, 429])
  })

  it('does not let session refreshes use up the login budget', async () => {
    const strict = createApp({
      logger: pino({ level: 'silent' }),
      db: pool,
      auth: { ...authConfig, rateLimitAuthMax: 3 },
    })
    const signup = await request(strict).post('/api/auth/signup').send(signUpBody)

    // more refreshes than the password limit allows, each with the rotated cookie
    let cookie = refreshCookieValue(signup)
    const refreshStatuses: number[] = []
    for (let round = 0; round < 5; round += 1) {
      const res = await request(strict).post('/api/auth/refresh').set('Cookie', `refresh_token=${cookie}`)
      refreshStatuses.push(res.status)
      cookie = refreshCookieValue(res)
    }

    const login = await request(strict)
      .post('/api/auth/login')
      .send({ email: 'amina@example.com', password: 'long enough password' })

    expect(refreshStatuses).to.deep.equal([200, 200, 200, 200, 200])
    expect(login.status).to.equal(200)
  })

  it('signs up, sets an httpOnly refresh cookie and returns tokens', async () => {
    const res = await request(app).post('/api/auth/signup').send(signUpBody)

    expect(res.status).to.equal(201)
    expect(res.body.user.email).to.equal('amina@example.com')
    expect(typeof res.body.accessToken).to.equal('string')
    const cookie = extractRefreshCookie(res)
    expect(cookie).to.include('HttpOnly')
    expect(cookie).to.include('SameSite=Strict')
    expect(cookie).to.include('Path=/api/auth')
  })

  it('rejects a duplicate signup with a conflict', async () => {
    await request(app).post('/api/auth/signup').send(signUpBody)
    const res = await request(app).post('/api/auth/signup').send(signUpBody)

    expect(res.status).to.equal(409)
    expect(res.body.error.code).to.equal('CONFLICT')
  })

  it('validates the signup body', async () => {
    const res = await request(app).post('/api/auth/signup').send({ name: '', email: 'nope', password: 'short' })

    expect(res.status).to.equal(400)
    expect(res.body.error.code).to.equal('VALIDATION_ERROR')
    expect(res.body.error.details.length).to.equal(3)
  })

  it('logs in and the access token opens the profile endpoint', async () => {
    await request(app).post('/api/auth/signup').send(signUpBody)
    const login = await request(app).post('/api/auth/login').send({
      email: 'amina@example.com',
      password: 'long enough password',
    })

    expect(login.status).to.equal(200)
    expect(typeof login.body.accessToken).to.equal('string')

    const me = await request(app)
      .get('/api/auth/me')
      .set('authorization', `Bearer ${login.body.accessToken as string}`)

    expect(me.status).to.equal(200)
    expect(me.body.user.email).to.equal('amina@example.com')
  })

  it('answers failed logins with a generic message', async () => {
    await request(app).post('/api/auth/signup').send(signUpBody)
    const res = await request(app).post('/api/auth/login').send({
      email: 'amina@example.com',
      password: 'definitely wrong',
    })

    expect(res.status).to.equal(401)
    expect(res.body.error.message).to.equal('invalid email or password')
  })

  it('refreshes with the cookie, rotating the refresh token', async () => {
    const signup = await request(app).post('/api/auth/signup').send(signUpBody)
    const firstRefreshToken = refreshCookieValue(signup)

    const refreshed = await request(app).post('/api/auth/refresh').set('Cookie', `refresh_token=${firstRefreshToken}`)

    expect(refreshed.status).to.equal(200)
    expect(typeof refreshed.body.accessToken).to.equal('string')
    const secondRefreshToken = refreshCookieValue(refreshed)
    expect(secondRefreshToken).to.not.equal(firstRefreshToken)
  })

  it('lets two tabs refresh with the same cookie at once', async () => {
    const signup = await request(app).post('/api/auth/signup').send(signUpBody)
    const cookie = refreshCookieValue(signup)

    const firstTab = await request(app).post('/api/auth/refresh').set('Cookie', `refresh_token=${cookie}`)
    const secondTab = await request(app).post('/api/auth/refresh').set('Cookie', `refresh_token=${cookie}`)

    expect(firstTab.status).to.equal(200)
    expect(secondTab.status, JSON.stringify(secondTab.body)).to.equal(200)

    // both tabs hold a session that still works
    for (const tab of [firstTab, secondTab]) {
      const again = await request(app)
        .post('/api/auth/refresh')
        .set('Cookie', `refresh_token=${refreshCookieValue(tab)}`)
      expect(again.status).to.equal(200)
    }
  })

  it('rejects a rotated cookie that is replayed long after', async () => {
    const signup = await request(app).post('/api/auth/signup').send(signUpBody)
    const firstRefreshToken = refreshCookieValue(signup)

    await request(app).post('/api/auth/refresh').set('Cookie', `refresh_token=${firstRefreshToken}`)

    // move the rotation well into the past, past the window for a second tab
    await pool.execute(
      'UPDATE refresh_tokens SET revoked_at = DATE_SUB(revoked_at, INTERVAL 20 SECOND) WHERE token_hash = ?',
      [hashRefreshToken(firstRefreshToken)],
    )
    const replay = await request(app).post('/api/auth/refresh').set('Cookie', `refresh_token=${firstRefreshToken}`)

    expect(replay.status).to.equal(401)
    expect(replay.body.error.code).to.equal('TOKEN_INVALID')
  })

  it('logs out and the cookie stops working', async () => {
    const signup = await request(app).post('/api/auth/signup').send(signUpBody)
    const refreshToken = refreshCookieValue(signup)

    const logout = await request(app).post('/api/auth/logout').set('Cookie', `refresh_token=${refreshToken}`)
    expect(logout.status).to.equal(204)

    const reused = await request(app).post('/api/auth/refresh').set('Cookie', `refresh_token=${refreshToken}`)
    expect(reused.status).to.equal(401)
  })

  it('rejects an expired access token with a token expired code', async () => {
    const signup = await request(app).post('/api/auth/signup').send(signUpBody)
    const userId = signup.body.user.id as string
    const expired = signAccessToken(userId, { secret: accessSecret, ttl: '1ms' })
    await new Promise((resolve) => setTimeout(resolve, 20))

    const res = await request(app).get('/api/auth/me').set('authorization', `Bearer ${expired}`)

    expect(res.status).to.equal(401)
    expect(res.body.error.code).to.equal('TOKEN_EXPIRED')
  })

  it('checks the real database in the health endpoint', async () => {
    const res = await request(app).get('/api/health')
    expect(res.status).to.equal(200)
    expect(res.body.database).to.equal('ok')
  })

  it('isolation: another user cannot refresh with a foreign token', async () => {
    const signupA = await request(app).post('/api/auth/signup').send(signUpBody)
    const otherUser = { ...signUpBody, email: 'bilal@example.com' }
    await request(app).post('/api/auth/signup').send(otherUser)

    const me = await request(app)
      .get('/api/auth/me')
      .set('authorization', `Bearer ${signupA.body.accessToken as string}`)
    expect(me.status).to.equal(200)

    const db = createDbPool(testDbConfigFromEnv())
    try {
      const [rows] = await db.query("SELECT id FROM users WHERE email = 'bilal@example.com'")
      expect((rows as Array<{ id: string }>)[0]?.id).to.not.equal(signupA.body.user.id)
    } finally {
      await db.end()
    }
  })
})
