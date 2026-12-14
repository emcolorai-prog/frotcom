import { body, q, type Req, type Res } from './_lib/http.js'
import { requireUser } from './_lib/auth.js'
import { dbConfigured, isCollection, loadAll, remove, upsert } from './_lib/db.js'

/**
 * GET    /api/data                      -> { database, collections }
 * POST   /api/data { collection, items } -> upsert
 * DELETE /api/data?collection=x&id=y    -> delete
 */
export default async function handler(req: Req, res: Res) {
  const user = await requireUser(req, res)
  if (!user) return
  res.setHeader('cache-control', 'no-store')
  if (!dbConfigured()) return res.status(200).json({ database: false })
  try {
    if (req.method === 'GET') return res.status(200).json({ database: true, collections: await loadAll() })
    if (req.method === 'POST') {
      const { collection, items } = body<{ collection?: string; items?: { id: string }[] }>(req)
      if (!isCollection(collection) || !Array.isArray(items) || items.some((i) => !i?.id)) {
        return res.status(400).json({ error: 'Send { collection, items: [{ id, ... }] }' })
      }
      await upsert(collection, items, user.username)
      return res.status(200).json({ ok: true, count: items.length })
    }
    if (req.method === 'DELETE') {
      const collection = q(req, 'collection')
      const id = q(req, 'id')
      if (!isCollection(collection) || !id) return res.status(400).json({ error: 'collection and id are required' })
      await remove(collection, id)
      return res.status(200).json({ ok: true })
    }
    res.status(405).json({ error: 'Use GET, POST or DELETE' })
  } catch (e: any) {
    console.error(e)
    res.status(500).json({ error: 'Database error: ' + (e?.message ?? String(e)) })
  }
}
