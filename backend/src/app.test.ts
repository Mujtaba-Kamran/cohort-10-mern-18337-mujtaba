import { expect } from 'chai'
import { pino } from 'pino'
import request from 'supertest'
import type { Pool } from 'mysql2/promise'
import { createApp } from './app.js'
import type { AuthAppConfig } from './app.js'

const testAuthConfig: AuthAppConfig = {
  secret: 'a'.repeat(40),
  accessTokenTtl: '15m',
  refreshTokenTtlDays: 7,
  bcryptCost: 4,
  cookieSecure: false,
  clientOrigin: 'http://localhost:5173',
  rateLimitAuthMax: 1000,
  rateLimitMax: 1000,
}

function buildTestApp(db?: Record<string, unknown>) {
  return createApp({
    logger: pino({ level: 'silent' }),
    db: {
      query: async () => {
        throw new Error('this stub database has no behavior')
      },
      ...db,
    } as unknown as Pool,
    auth: testAuthConfig,
  })
}

describe('app', () => {
  it('answers the health check when the database answers', async () => {
    const res = await request(buildTestApp({ query: async () => [[{ 1: 1 }], []] })).get('/api/health')

    expect(res.status).to.equal(200)
    expect(res.body).to.deep.equal({ status: 'ok', database: 'ok' })
  })

  it('reports degraded when the database check fails', async () => {
    const res = await request(buildTestApp()).get('/api/health')

    expect(res.status).to.equal(503)
    expect(res.body).to.deep.equal({ status: 'degraded', database: 'unavailable' })
  })

  it('returns a json error envelope for unknown routes', async () => {
    const res = await request(buildTestApp()).get('/api/nope')

    expect(res.status).to.equal(404)
    expect(res.body.error.code).to.equal('NOT_FOUND')
    expect(res.body.error.message).to.include('/api/nope')
    expect(typeof res.body.error.requestId).to.equal('string')
  })

  it('returns a validation error envelope for malformed json', async () => {
    const res = await request(buildTestApp())
      .post('/api/health')
      .set('content-type', 'application/json')
      .send('{"broken":')

    expect(res.status).to.equal(400)
    expect(res.body.error.code).to.equal('VALIDATION_ERROR')
  })

  it('requires a bearer token for the profile endpoint', async () => {
    const res = await request(buildTestApp()).get('/api/auth/me')

    expect(res.status).to.equal(401)
    expect(res.body.error.code).to.equal('AUTHENTICATION_ERROR')
  })

  it('rejects a malformed bearer token with a token error code', async () => {
    const res = await request(buildTestApp())
      .get('/api/auth/me')
      .set('authorization', 'Bearer not-a-real-token')

    expect(res.status).to.equal(401)
    expect(res.body.error.code).to.equal('TOKEN_INVALID')
  })
})
