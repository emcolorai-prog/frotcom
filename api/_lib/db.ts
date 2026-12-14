/**
 * Optional shared database: any Postgres, such as Supabase or Neon.
 * Every record is stored as JSON in one table, keyed by collection + id.
 * On Vercel, connecting Supabase (Storage or Integrations) sets POSTGRES_URL for you.
 */
import postgres from 'postgres'
import { COLLECTIONS, type CollectionName, type Collections } from './shared/types.js'

/** DATABASE_URL or POSTGRES_URL, also when a Vercel storage connection added a prefix (e.g. STORAGE_DATABASE_URL). */
const url = () => {
  const direct = process.env.DATABASE_URL || process.env.POSTGRES_URL
  if (direct?.trim()) return direct.trim()
  const key = Object.keys(process.env)
    .filter((k) => /(^|_)(DATABASE_URL|POSTGRES_URL)$/.test(k) && process.env[k]?.trim())
    .sort((a, b) => Number(b.endsWith('DATABASE_URL')) - Number(a.endsWith('DATABASE_URL')))[0]
  return key ? process.env[key]!.trim() : ''
}
export const dbConfigured = () => !!url()

let client: ReturnType<typeof postgres> | null = null
let clientUrl = ''

/** One small connection per serverless instance. prepare:false suits Supabase's transaction pooler (port 6543). */
function sql() {
  const raw = url()
  if (!client || clientUrl !== raw) {
    const u = new URL(raw)
    const local = ['localhost', '127.0.0.1'].includes(u.hostname)
    const sslmode = u.searchParams.get('sslmode')
    // Providers add their own query parameters (e.g. Supabase's "supa=..."); Postgres rejects unknown ones.
    u.search = ''
    client = postgres(u.toString(), {
      ssl: local || sslmode === 'disable' ? false : 'require',
      max: 1,
      prepare: false,
      idle_timeout: 20,
      connect_timeout: 10,
      onnotice: () => {},
    })
    clientUrl = raw
  }
  return client
}

let ready: Promise<void> | null = null

async function ensureTable() {
  if (!ready) {
    ready = (async () => {
      const s = sql()
      await s`create table if not exists fleet_records (
        collection text not null,
        id text not null,
        data jsonb not null,
        updated_at timestamptz not null default now(),
        updated_by text,
        primary key (collection, id)
      )`
      // Supabase publishes the public schema through its REST API; with row level security on and no
      // policies, only this server (connecting as the database owner) can read or write the records.
      await s`alter table fleet_records enable row level security`
    })().catch((e) => { ready = null; throw e })
  }
  return ready
}

export function isCollection(c: string | undefined): c is CollectionName {
  return !!c && (COLLECTIONS as string[]).includes(c)
}

export async function loadAll(): Promise<Collections> {
  await ensureTable()
  const rows = await sql()<{ collection: string; data: any }[]>`select collection, data from fleet_records order by updated_at`
  const out = Object.fromEntries(COLLECTIONS.map((c) => [c, [] as any[]])) as unknown as Collections
  for (const r of rows) if (isCollection(r.collection)) (out[r.collection] as any[]).push(r.data)
  return out
}

export async function upsert(collection: CollectionName, items: { id: string }[], by: string) {
  await ensureTable()
  const s = sql()
  await s.begin(async (t) => {
    for (const item of items) {
      await t`insert into fleet_records (collection, id, data, updated_at, updated_by)
              values (${collection}, ${item.id}, ${t.json(item as any)}, now(), ${by})
              on conflict (collection, id) do update set data = excluded.data, updated_at = now(), updated_by = excluded.updated_by`
    }
  })
}

export async function remove(collection: CollectionName, id: string) {
  await ensureTable()
  await sql()`delete from fleet_records where collection = ${collection} and id = ${id}`
}
