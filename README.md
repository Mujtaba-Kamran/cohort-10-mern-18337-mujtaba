# cohort-10-mern-18337-mujtaba
Cohort 10 — MERN (NodeJS+ReactJS) assignment for Mujtaba Kamran

A full-stack notes application. Users sign up, log in, and manage rich text notes that only they can see.

## Stack

- backend: node.js, express 5, typescript, pino, mysql, mocha/chai/supertest
- frontend: react, vite, typescript, jest (coming in a later PR)
- see [architecture.md](architecture.md) for how the pieces fit together

## Backend setup

requires node 24 (see `.nvmrc`) and mysql 8.

1. start mysql, either way works:
   - `docker compose up -d mysql-dev` (user `notes_app`, password `notes_app`, database `notes_app`)
   - or a local mysql instance; adjust `backend/.env` to match
2. `cd backend && npm install`
3. `cp .env.example .env` and adjust values if needed
4. `npm run db:migrate` to create the schema

```bash
npm run dev        # api on http://localhost:4000
npm test           # unit tests, no database needed
npm run test:integration   # needs mysql (defaults to the compose test service on port 3307)
npm run lint && npm run typecheck
```

integration tests read `TEST_DB_*` variables from `.env` (see `.env.example`). with `docker compose up -d mysql-test`, set `TEST_DB_PORT=3307`.

