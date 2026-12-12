import { expect } from 'chai'
import { pino } from 'pino'
import request from 'supertest'
import type { Pool } from 'mysql2/promise'
import { createApp } from './app.js'

function buildTestApp(db?: Pool) {
  return createApp({ logger: pino({ level: 'silent' }), db })
}

describe('app', () => {
  it('answers the health check', async () => {
    const res = await request(buildTestApp()).get('/api/health')

    expect(res.status).to.equal(200)
    expect(res.body).to.deep.equal({ status: 'ok' })
  })

  it('returns a json error envelope for unknown routes', async () => {
    const res = await request(buildTestApp()).get('/api/nope')

    expect(res.status).to.equal(404)
    expect(res.body.error.code).to.equal('NOT_FOUND')
    expect(res.body.error.message).to.include('/api/nope')
    expect(res.body.error.requestId).to.be.a('string')
  })

  it('returns a validation error envelope for malformed json', async () => {
    const res = await request(buildTestApp())
      .post('/api/health')
      .set('content-type', 'application/json')
      .send('{"broken":')

    expect(res.status).to.equal(400)
    expect(res.body.error.code).to.equal('VALIDATION_ERROR')
  })

  it('keeps the parser status for unsupported charsets', async () => {
    const res = await request(buildTestApp())
      .post('/api/health')
      .set('content-type', 'application/json; charset=iso-8859-1')
      .send('{}')

    expect(res.status).to.equal(415)
    expect(res.body.error.code).to.equal('UNSUPPORTED_MEDIA_TYPE')
  })

  it('reports the database status when a pool is wired in', async () => {
    const db = { query: async () => [[{ 1: 1 }], null] } as unknown as Pool
    const res = await request(buildTestApp(db)).get('/api/health')

    expect(res.status).to.equal(200)
    expect(res.body).to.deep.equal({ status: 'ok', database: 'ok' })
  })

  it('reports degraded when the database check fails', async () => {
    const db = {
      query: async () => {
        throw new Error('connection refused')
      },
    } as unknown as Pool
    const res = await request(buildTestApp(db)).get('/api/health')

    expect(res.status).to.equal(503)
    expect(res.body).to.deep.equal({ status: 'degraded', database: 'unavailable' })
  })
})
