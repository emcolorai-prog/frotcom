import type { Req, Res } from '../_lib/http.js'
import { demoLoginEnabled, getUser } from '../_lib/auth.js'
import { frotcomConfigured } from '../_lib/frotcom.js'
import { dbConfigured } from '../_lib/db.js'

export default async function handler(req: Req, res: Res) {
  const config = {
    frotcom: frotcomConfigured(),
    database: dbConfigured(),
    email: !!(process.env.RESEND_API_KEY && process.env.REPORT_TO),
    demoLogin: demoLoginEnabled(),
    companyName: process.env.COMPANY_NAME || '',
  }
  const user = getUser(req)
  res.setHeader('cache-control', 'no-store')
  res.status(user ? 200 : 401).json({ user, config })
}
