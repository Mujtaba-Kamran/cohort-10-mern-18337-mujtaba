import 'dotenv/config'
import { runMigrations } from './migrate.js'
import { loadEnv } from '../config/env.js'

const env = loadEnv()
const applied = await runMigrations({
  host: env.DB_HOST,
  port: env.DB_PORT,
  user: env.DB_USER,
  password: env.DB_PASSWORD,
  database: env.DB_NAME,
})

if (applied.length === 0) {
  console.log('database is up to date')
} else {
  console.log(`applied ${applied.length} migration(s): ${applied.join(', ')}`)
}
process.exit(0)
