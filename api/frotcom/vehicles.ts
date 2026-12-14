import type { Req, Res } from '../_lib/http.js'
import { requireUser } from '../_lib/auth.js'
import { fetchLivePositions, frotcomConfigured } from '../_lib/frotcom.js'
import type { LiveFeed } from '../_lib/shared/types.js'

export default async function handler(req: Req, res: Res) {
  if (!(await requireUser(req, res))) return
  res.setHeader('cache-control', 'no-store')
  const base = { fetchedAt: new Date().toISOString() }
  if (!frotcomConfigured()) {
    return res.status(200).json({ ...base, source: 'demo', configured: false, positions: [] } satisfies LiveFeed)
  }
  try {
    const { positions } = await fetchLivePositions()
    res.status(200).json({ ...base, source: 'frotcom', configured: true, positions } satisfies LiveFeed)
  } catch (e: any) {
    res.status(200).json({ ...base, source: 'frotcom', configured: true, positions: [], error: e?.message ?? String(e) } satisfies LiveFeed)
  }
}
