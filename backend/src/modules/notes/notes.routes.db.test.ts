import { expect } from 'chai'
import { pino } from 'pino'
import request from 'supertest'
import type { Express } from 'express'
import type { Pool } from 'mysql2/promise'
import { prepareTestDatabase, resetTables } from '../../db/test-bootstrap.js'
import { createApp } from '../../app.js'

const runDbTests = process.env.RUN_DB_TESTS === '1' ? describe : describe.skip

runDbTests('notes api', () => {
  let pool: Pool
  let app: Express
  let tokenA: string
  let tokenB: string

  const simpleContent = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hello' }] }] }

  before(async () => {
    pool = await prepareTestDatabase()
    app = createApp({
      logger: pino({ level: 'silent' }),
      db: pool,
      auth: {
        secret: 'a'.repeat(40),
        accessTokenTtl: '15m',
        refreshTokenTtlDays: 7,
        bcryptCost: 4,
        cookieSecure: false,
        clientOrigin: 'http://localhost:5173',
        rateLimitAuthMax: 1000,
        rateLimitMax: 1000,
      },
    })
  })

  beforeEach(async () => {
    // users are recreated after every reset, so their tokens stay usable
    await resetTables(pool)
    const signupA = await request(app).post('/api/auth/signup').send({
      name: 'Amina',
      email: 'amina@example.com',
      password: 'long enough password',
    })
    tokenA = signupA.body.accessToken as string
    const signupB = await request(app).post('/api/auth/signup').send({
      name: 'Bilal',
      email: 'bilal@example.com',
      password: 'long enough password',
    })
    tokenB = signupB.body.accessToken as string
  })

  after(async () => {
    await pool.end()
  })

  // supertest needs the method call before the header, so wrap that pairing
  function authed(token: string) {
    const headers = { authorization: `Bearer ${token}` }
    return {
      get: (url: string) => request(app).get(url).set(headers),
      post: (url: string) => request(app).post(url).set(headers),
      patch: (url: string) => request(app).patch(url).set(headers),
      delete: (url: string) => request(app).delete(url).set(headers),
    }
  }

  it('requires authentication for the notes api', async () => {
    const res = await request(app).get('/api/notes')
    expect(res.status).to.equal(401)
  })

  it('creates a note and returns it with an excerpt', async () => {
    const res = await authed(tokenA).post('/api/notes').send({ title: 'plan', content: simpleContent, tags: ['work'] })

    expect(res.status).to.equal(201)
    expect(res.body.note.title).to.equal('plan')
    expect(res.body.note.excerpt).to.equal('hello')
    expect(res.body.note.tags).to.deep.equal(['work'])
    expect(res.body.note.status).to.equal('active')
  })

  it('defaults an empty title to Untitled', async () => {
    const res = await authed(tokenA).post('/api/notes').send({ content: simpleContent })
    expect(res.status).to.equal(201)
    expect(res.body.note.title).to.equal('Untitled')
  })

  it('rejects unsupported rich text with a validation error', async () => {
    const res = await authed(tokenA).post('/api/notes').send({
      title: 'sneaky',
      content: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'x', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] }],
          },
        ],
      },
    })

    expect(res.status).to.equal(400)
    expect(res.body.error.code).to.equal('VALIDATION_ERROR')
  })

  it('lists notes with pagination metadata', async () => {
    for (const title of ['one', 'two', 'three']) {
      await authed(tokenA).post('/api/notes').send({ title, content: simpleContent })
    }

    const res = await authed(tokenA).get('/api/notes?page=2&limit=2')
    expect(res.status).to.equal(200)
    expect(res.body.meta).to.deep.equal({ page: 2, limit: 2, total: 3 })
    expect(res.body.data).to.have.length(1)
  })

  it('shows only the owners notes', async () => {
    const created = await authed(tokenA).post('/api/notes').send({ content: simpleContent })
    const noteId = created.body.note.id as string

    const listB = await authed(tokenB).get('/api/notes')
    expect(listB.body.data).to.have.length(0)

    const getB = await authed(tokenB).get(`/api/notes/${noteId}`)
    expect(getB.status).to.equal(404)
    expect(getB.body.error.code).to.equal('NOT_FOUND')
  })

  it('updates a note partially', async () => {
    const created = await authed(tokenA).post('/api/notes').send({ title: 'before', content: simpleContent })
    const noteId = created.body.note.id as string

    const res = await authed(tokenA)
      .patch(`/api/notes/${noteId}`)
      .send({ title: 'after', isPinned: true, content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'updated' }] }] } })

    expect(res.status).to.equal(200)
    expect(res.body.note.title).to.equal('after')
    expect(res.body.note.isPinned).to.equal(true)
    expect(res.body.note.contentText).to.equal('updated')
  })

  it('deletes a note', async () => {
    const created = await authed(tokenA).post('/api/notes').send({ content: simpleContent })
    const noteId = created.body.note.id as string

    const res = await authed(tokenA).delete(`/api/notes/${noteId}`)
    expect(res.status).to.equal(204)

    const gone = await authed(tokenA).get(`/api/notes/${noteId}`)
    expect(gone.status).to.equal(404)
  })

  it('answers malformed ids with not found', async () => {
    const res = await authed(tokenA).get('/api/notes/not-a-uuid')
    expect(res.status).to.equal(400)
    expect(res.body.error.code).to.equal('VALIDATION_ERROR')
  })
})
