/**
 * Supabase Auth, called from the server only (no Supabase key ever reaches the browser).
 * Set SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY in Vercel; the Vercel
 * Supabase integration sets them for you (the NEXT_PUBLIC_ names are read too).
 */
import type { SessionUser } from './shared/types.js'

const env = (...names: string[]) => names.map((n) => process.env[n]).find((v) => v && v.trim())?.trim() ?? ''
const base = () => env('SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL').replace(/\/+$/, '')
const anonKey = () => env('SUPABASE_ANON_KEY', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEY', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY')
const serviceKey = () => env('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEY')

export const supabaseConfigured = () => !!(base() && anonKey() && serviceKey())

/** A Supabase user as the Auth admin API returns it. */
export interface SbUser {
  id: string
  email?: string
  app_metadata?: { role?: string; [k: string]: unknown }
  user_metadata?: { name?: string; full_name?: string; [k: string]: unknown }
  created_at?: string
  last_sign_in_at?: string | null
  banned_until?: string | null
}

export class SupabaseError extends Error {
  constructor(message: string, public status: number) { super(message) }
}

async function call<T>(path: string, init: { method?: string; body?: unknown; admin?: boolean; token?: string } = {}): Promise<T> {
  const key = init.admin ? serviceKey() : anonKey()
  const headers: Record<string, string> = { apikey: key, authorization: `Bearer ${init.token ?? key}` }
  if (init.body !== undefined) headers['content-type'] = 'application/json'
  const r = await fetch(`${base()}/auth/v1${path}`, {
    method: init.method ?? 'GET',
    headers,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(15000),
  })
  const text = await r.text()
  let data: any
  try { data = text ? JSON.parse(text) : undefined } catch { data = text }
  if (!r.ok) {
    const msg = data?.msg ?? data?.message ?? data?.error_description ?? data?.error ?? `Supabase answered ${r.status}`
    throw new SupabaseError(String(msg), r.status)
  }
  return data as T
}

/** Users created in the Supabase dashboard carry no role, so they are administrators. */
export function toSessionUser(u: SbUser): SessionUser {
  const email = u.email ?? ''
  const name = String(u.user_metadata?.name || u.user_metadata?.full_name || email.split('@')[0] || 'User')
  return { id: u.id, username: email, name, role: u.app_metadata?.role === 'ops' ? 'ops' : 'admin' }
}

/** Returns the user, or null when the email or password is wrong. */
export async function signInWithPassword(email: string, password: string): Promise<SbUser | null> {
  try {
    const out = await call<{ user: SbUser }>('/token?grant_type=password', { method: 'POST', body: { email, password } })
    return out.user
  } catch (e) {
    if (e instanceof SupabaseError && (e.status === 400 || e.status === 401 || e.status === 422)) return null
    throw e
  }
}

export async function listUsers(): Promise<SbUser[]> {
  const all: SbUser[] = []
  for (let page = 1; page <= 20; page++) {
    const out = await call<{ users: SbUser[] }>(`/admin/users?page=${page}&per_page=200`, { admin: true })
    all.push(...(out.users ?? []))
    if ((out.users ?? []).length < 200) break
  }
  return all
}

/** null when the user no longer exists. */
export async function getUserById(id: string): Promise<SbUser | null> {
  try {
    return await call<SbUser>(`/admin/users/${encodeURIComponent(id)}`, { admin: true })
  } catch (e) {
    if (e instanceof SupabaseError && e.status === 404) return null
    throw e
  }
}

export function createUser(p: { email: string; password: string; name: string; role: 'admin' | 'ops' }) {
  return call<SbUser>('/admin/users', {
    method: 'POST',
    admin: true,
    body: { email: p.email, password: p.password, email_confirm: true, user_metadata: { name: p.name }, app_metadata: { role: p.role } },
  })
}

export function updateUser(id: string, p: { name?: string; role?: 'admin' | 'ops'; password?: string }) {
  const body: Record<string, unknown> = {}
  if (p.name !== undefined) body.user_metadata = { name: p.name }
  if (p.role !== undefined) body.app_metadata = { role: p.role }
  if (p.password !== undefined) body.password = p.password
  return call<SbUser>(`/admin/users/${encodeURIComponent(id)}`, { method: 'PUT', admin: true, body })
}

export function deleteUser(id: string) {
  return call<unknown>(`/admin/users/${encodeURIComponent(id)}`, { method: 'DELETE', admin: true })
}

export const isBanned = (u: SbUser) => !!u.banned_until && new Date(u.banned_until).getTime() > Date.now()
