import { method, type Req, type Res } from '../_lib/http.js'
import { clearSession } from '../_lib/auth.js'

export default async function handler(req: Req, res: Res) {
  if (!method(req, res, 'POST')) return
  clearSession(res)
  res.status(200).json({ ok: true })
}
