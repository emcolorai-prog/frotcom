import crypto from 'node:crypto'
import type { SessionUser } from './shared/types.js'
import { parseCookies, type Req, type Res } from './http.js'

const COOKIE = 'fl_session'

interface ConfiguredUser extends SessionUser { password: string }

/** APP_USERS="user:pass:Display Name:role;user2:pass2:Name:ops" */
export function configuredUsers(): ConfiguredUser[] {
  const raw = process.env.APP_USERS?.trim()
  if (!raw) return []
  return raw
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((entry) => {
      const [username, password, name, role] = entry.split(':')
      return { username: username.trim(), password: password ?? '', name: (name || username).trim(), role: role?.trim() === 'ops' ? 'ops' : 'admin' } as ConfiguredUser
    })
}

/** demo / demo works only while nothing real is connected: no users set and no Frotcom login. */
export const demoLoginEnabled = () =>
  configuredUsers().length === 0 && !(process.env.FROTCOM_USERNAME && process.env.FROTCOM_PASSWORD)

function secret(): string {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET
  // No SESSION_SECRET: derive one from the deployment's own secrets, never from a value in this public code.
  const own = [process.env.APP_USERS, process.env.FROTCOM_PASSWORD, process.env.DATABASE_URL].filter(Boolean).join('|')
  return own ? crypto.createHash('sha256').update('fl-session|' + own).digest('hex') : 'dev-only-secret-set-SESSION_SECRET-in-vercel'
}

function sign(payload: string) {
  return crypto.createHmac('sha256', secret()).update(payload).digest('base64url')
}

function safeEqual(a: string, b: string) {
  const ab = Buffer.from(a)
  const bb = Buffer.from(b)
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb)
}

export function checkCredentials(username: string, password: string): SessionUser | null {
  const users = configuredUsers()
  if (users.length === 0) {
    if (!demoLoginEnabled()) return null
    return username === 'demo' && password === 'demo' ? { username: 'demo', name: 'Demo user', role: 'admin' } : null
  }
  const u = users.find((x) => x.username.toLowerCase() === username.toLowerCase())
  if (!u || !safeEqual(u.password, password)) return null
  return { username: u.username, name: u.name, role: u.role }
}

export function setSession(res: Res, user: SessionUser, remember: boolean) {
  const maxAge = remember ? 60 * 60 * 24 * 30 : 60 * 60 * 12
  const payload = Buffer.from(JSON.stringify({ ...user, exp: Date.now() + maxAge * 1000 })).toString('base64url')
  const value = `${payload}.${sign(payload)}`
  const secure = process.env.VERCEL ? '; Secure' : ''
  res.setHeader('set-cookie', `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`)
}

export function clearSession(res: Res) {
  res.setHeader('set-cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`)
}

export function getUser(req: Req): SessionUser | null {
  const raw = parseCookies(req)[COOKIE]
  if (!raw) return null
  const [payload, sig] = raw.split('.')
  if (!payload || !sig || !safeEqual(sign(payload), sig)) return null
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
    if (typeof data.exp !== 'number' || data.exp < Date.now()) return null
    return { username: data.username, name: data.name, role: data.role }
  } catch {
    return null
  }
}

/** Returns the signed-in user, or answers 401 and returns null. */
export function requireUser(req: Req, res: Res): SessionUser | null {
  const u = getUser(req)
  if (!u) res.status(401).json({ error: 'Sign in to continue' })
  return u
}

/** Vercel Cron sends `Authorization: Bearer $CRON_SECRET`. */
export function isCron(req: Req): boolean {
  const s = process.env.CRON_SECRET
  return !!s && req.headers.authorization === `Bearer ${s}`
}
