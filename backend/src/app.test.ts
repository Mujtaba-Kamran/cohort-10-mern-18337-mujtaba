import { expect } from 'chai'
import { pino } from 'pino'
import request from 'supertest'
import { createApp } from './app.js'

function buildTestApp() {
  return createApp({ logger: pino({ level: 'silent' }) })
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
})
