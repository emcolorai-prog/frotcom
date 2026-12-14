import crypto from 'node:crypto'
import type { SessionUser } from './shared/types.js'
import { parseCookies, type Req, type Res } from './http.js'
import { getUserById, isBanned, signInWithPassword, supabaseConfigured, toSessionUser } from './supabase.js'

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

/**
 * Where accounts come from, in order: Supabase, then APP_USERS, then demo / demo.
 * demo / demo works only while nothing real is connected; with Frotcom set and no accounts, sign-in is closed.
 */
export type AuthMode = 'supabase' | 'users' | 'demo' | 'closed'
export function authMode(): AuthMode {
  if (supabaseConfigured()) return 'supabase'
  if (configuredUsers().length) return 'users'
  return process.env.FROTCOM_USERNAME && process.env.FROTCOM_PASSWORD ? 'closed' : 'demo'
}
export const demoLoginEnabled = () => authMode() === 'demo'

function secret(): string {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET
  // No SESSION_SECRET: derive one from the deployment's own secrets, never from a value in this public code.
  const own = [process.env.SUPABASE_SERVICE_ROLE_KEY, process.env.SUPABASE_SECRET_KEY, process.env.APP_USERS, process.env.FROTCOM_PASSWORD, process.env.DATABASE_URL, process.env.POSTGRES_URL]
    .filter(Boolean)
    .join('|')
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

export async function checkCredentials(username: string, password: string): Promise<SessionUser | null> {
  const mode = authMode()
  if (mode === 'supabase') {
    const u = await signInWithPassword(username, password)
    return u && !isBanned(u) ? toSessionUser(u) : null
  }
  if (mode === 'demo') return username === 'demo' && password === 'demo' ? { username: 'demo', name: 'Demo user', role: 'admin' } : null
  if (mode === 'closed') return null
  const u = configuredUsers().find((x) => x.username.toLowerCase() === username.toLowerCase())
  if (!u || !safeEqual(u.password, password)) return null
  return { username: u.username, name: u.name, role: u.role }
}

export function setSession(res: Res, user: SessionUser, remember: boolean) {
  const maxAge = remember ? 60 * 60 * 24 * 30 : 60 * 60 * 12
  const payload = Buffer.from(JSON.stringify({ ...user, remember, exp: Date.now() + maxAge * 1000 })).toString('base64url')
  const value = `${payload}.${sign(payload)}`
  const secure = process.env.VERCEL ? '; Secure' : ''
  res.setHeader('set-cookie', `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`)
}

export function clearSession(res: Res) {
  res.setHeader('set-cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`)
}

/** The user in the session cookie, without checking that the account still exists. */
export function getUser(req: Req): SessionUser | null {
  const raw = parseCookies(req)[COOKIE]
  if (!raw) return null
  const [payload, sig] = raw.split('.')
  if (!payload || !sig || !safeEqual(sign(payload), sig)) return null
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
    if (typeof data.exp !== 'number' || data.exp < Date.now()) return null
    return { id: data.id, username: data.username, name: data.name, role: data.role }
  } catch {
    return null
  }
}

/** Supabase accounts are re-checked at most every 2 minutes, so a removed user or a changed role takes effect quickly. */
const RECHECK_MS = 2 * 60 * 1000
const checked = new Map<string, { at: number; user: SessionUser | null }>()

export function forgetCheck(id: string) {
  checked.delete(id)
}

/** The signed-in user, confirmed against Supabase when accounts come from there. */
export async function currentUser(req: Req): Promise<SessionUser | null> {
  const u = getUser(req)
  if (!u) return null
  const mode = authMode()
  if (mode === 'supabase') {
    if (!u.id) return null // a session from before Supabase was connected
    const hit = checked.get(u.id)
    if (hit && Date.now() - hit.at < RECHECK_MS) return hit.user
    try {
      const sb = await getUserById(u.id)
      const user = sb && !isBanned(sb) ? toSessionUser(sb) : null
      checked.set(u.id, { at: Date.now(), user })
      return user
    } catch {
      return hit?.user ?? u // Supabase unreachable: keep the last known answer rather than signing everyone out
    }
  }
  if (mode === 'users') {
    const c = configuredUsers().find((x) => x.username.toLowerCase() === u.username.toLowerCase())
    return c ? { username: c.username, name: c.name, role: c.role } : null
  }
  if (mode === 'demo') return u.username === 'demo' ? u : null
  return null
}

/** Returns the signed-in user, or answers 401 and returns null. */
export async function requireUser(req: Req, res: Res): Promise<SessionUser | null> {
  const u = await currentUser(req)
  if (!u) res.status(401).json({ error: 'Sign in to continue' })
  return u
}

/** Returns the signed-in administrator, or answers 401 / 403 and returns null. */
export async function requireAdmin(req: Req, res: Res): Promise<SessionUser | null> {
  const u = await requireUser(req, res)
  if (u && u.role !== 'admin') {
    res.status(403).json({ error: 'Only administrators can do this.' })
    return null
  }
  return u
}

/** Vercel Cron sends `Authorization: Bearer $CRON_SECRET`. */
export function isCron(req: Req): boolean {
  const s = process.env.CRON_SECRET
  return !!s && req.headers.authorization === `Bearer ${s}`
}
