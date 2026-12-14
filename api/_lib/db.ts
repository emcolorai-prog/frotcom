/**
 * Optional shared database (Postgres, e.g. Neon via Vercel Storage).
 * Every record is stored as JSON in one table, keyed by collection + id.
 */
import { neon } from '@neondatabase/serverless'
import { COLLECTIONS, type CollectionName, type Collections } from './shared/types.js'

const url = () => process.env.DATABASE_URL || process.env.POSTGRES_URL || ''
export const dbConfigured = () => !!url()

let ready: Promise<void> | null = null
function sql() {
  return neon(url())
}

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
    })().catch((e) => { ready = null; throw e })
  }
  return ready
}

export function isCollection(c: string | undefined): c is CollectionName {
  return !!c && (COLLECTIONS as string[]).includes(c)
}

export async function loadAll(): Promise<Collections> {
  await ensureTable()
  const rows = (await sql()`select collection, data from fleet_records order by updated_at`) as { collection: string; data: any }[]
  const out = Object.fromEntries(COLLECTIONS.map((c) => [c, [] as any[]])) as unknown as Collections
  for (const r of rows) if (isCollection(r.collection)) (out[r.collection] as any[]).push(r.data)
  return out
}

export async function upsert(collection: CollectionName, items: { id: string }[], by: string) {
  await ensureTable()
  const s = sql()
  for (const item of items) {
    await s`insert into fleet_records (collection, id, data, updated_at, updated_by)
            values (${collection}, ${item.id}, ${JSON.stringify(item)}::jsonb, now(), ${by})
            on conflict (collection, id) do update set data = excluded.data, updated_at = now(), updated_by = excluded.updated_by`
  }
}

export async function remove(collection: CollectionName, id: string) {
  await ensureTable()
  await sql()`delete from fleet_records where collection = ${collection} and id = ${id}`
}
