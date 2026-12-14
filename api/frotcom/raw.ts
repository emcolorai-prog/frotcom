import { q, type Req, type Res } from '../_lib/http.js'
import { requireUser } from '../_lib/auth.js'
import { frotcomGet } from '../_lib/frotcom.js'

/**
 * Admin-only, read-only explorer for Frotcom resources, e.g. /api/frotcom/raw?path=/v2/drivers
 * Used while wiring up new reports. Only GET requests are ever sent to Frotcom.
 */
export default async function handler(req: Req, res: Res) {
  const user = await requireUser(req, res)
  if (!user) return
  if (user.role !== 'admin') return res.status(403).json({ error: 'Admins only' })
  const path = q(req, 'path') ?? ''
  if (!/^\/v2\/[A-Za-z0-9/_.-]+$/.test(path) || path.includes('authorize')) {
    return res.status(400).json({ error: 'path must look like /v2/vehicles' })
  }
  const params = Object.fromEntries(Object.entries(req.query).filter(([k, v]) => k !== 'path' && typeof v === 'string')) as Record<string, string>
  try {
    res.status(200).json(await frotcomGet(path, params))
  } catch (e: any) {
    res.status(502).json({ error: e?.message ?? String(e) })
  }
}
