import { body, q, type Req, type Res } from '../_lib/http.js'
import { authMode, forgetCheck, requireAdmin, requireUser } from '../_lib/auth.js'
import { createUser, deleteUser, listUsers, signInWithPassword, SupabaseError, toSessionUser, updateUser, type SbUser } from '../_lib/supabase.js'

/**
 * User accounts, when they come from Supabase.
 * GET  ?action=users                                  -> list (admins)
 * POST ?action=create   { email, password, name, role } (admins)
 * POST ?action=update   { id, name?, role?, password? } (admins)
 * POST ?action=delete   { id }                         (admins)
 * POST ?action=password { current, next }              (any signed-in user, for themselves)
 */
const MIN_PASSWORD = 8
type Role = 'admin' | 'ops'
const role = (r: unknown): Role | undefined => (r === 'admin' || r === 'ops' ? r : undefined)

function view(u: SbUser) {
  const s = toSessionUser(u)
  return { id: u.id, email: s.username, name: s.name, role: s.role, createdAt: u.created_at ?? null, lastSignIn: u.last_sign_in_at ?? null }
}

export default async function handler(req: Req, res: Res) {
  res.setHeader('cache-control', 'no-store')
  if (authMode() !== 'supabase') return res.status(400).json({ error: 'User accounts are not managed in Supabase on this deployment.' })
  const action = q(req, 'action') ?? ''
  try {
    if (action === 'password') {
      const me = await requireUser(req, res)
      if (!me?.id) return me && res.status(400).json({ error: 'Sign out and in again first.' })
      const { current = '', next = '' } = body<{ current?: string; next?: string }>(req)
      if (String(next).length < MIN_PASSWORD) return res.status(400).json({ error: `The new password needs at least ${MIN_PASSWORD} characters.` })
      if (!(await signInWithPassword(me.username, String(current)))) return res.status(400).json({ error: 'Your current password is incorrect.' })
      await updateUser(me.id, { password: String(next) })
      return res.status(200).json({ ok: true })
    }

    const admin = await requireAdmin(req, res)
    if (!admin) return
    const users = await listUsers()
    const admins = users.filter((u) => toSessionUser(u).role === 'admin')

    if (action === 'users' && req.method === 'GET') {
      return res.status(200).json({ users: users.map(view).sort((a, b) => a.name.localeCompare(b.name)) })
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST' })
    const b = body<{ id?: string; email?: string; password?: string; name?: string; role?: string }>(req)

    if (action === 'create') {
      const email = String(b.email ?? '').trim().toLowerCase()
      const name = String(b.name ?? '').trim()
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Enter a valid email address.' })
      if (!name) return res.status(400).json({ error: 'Enter the person’s name.' })
      if (String(b.password ?? '').length < MIN_PASSWORD) return res.status(400).json({ error: `The password needs at least ${MIN_PASSWORD} characters.` })
      if (users.some((u) => u.email?.toLowerCase() === email)) return res.status(400).json({ error: 'Someone already signs in with that email.' })
      const u = await createUser({ email, password: String(b.password), name, role: role(b.role) ?? 'ops' })
      return res.status(200).json({ user: view(u) })
    }

    const target = users.find((u) => u.id === b.id)
    if (!target) return res.status(404).json({ error: 'That user no longer exists.' })
    const lastAdmin = toSessionUser(target).role === 'admin' && admins.length <= 1

    if (action === 'update') {
      const newRole = role(b.role)
      if (newRole === 'ops' && lastAdmin) return res.status(400).json({ error: 'Keep at least one administrator.' })
      if (b.password !== undefined && String(b.password).length < MIN_PASSWORD) return res.status(400).json({ error: `The password needs at least ${MIN_PASSWORD} characters.` })
      const name = b.name !== undefined ? String(b.name).trim() : undefined
      if (name === '') return res.status(400).json({ error: 'Enter the person’s name.' })
      const u = await updateUser(target.id, { name, role: newRole, password: b.password !== undefined ? String(b.password) : undefined })
      forgetCheck(target.id)
      return res.status(200).json({ user: view(u) })
    }

    if (action === 'delete') {
      if (target.id === admin.id) return res.status(400).json({ error: 'You cannot remove your own account.' })
      if (lastAdmin) return res.status(400).json({ error: 'Keep at least one administrator.' })
      await deleteUser(target.id)
      forgetCheck(target.id)
      return res.status(200).json({ ok: true })
    }

    res.status(400).json({ error: 'Unknown action' })
  } catch (e: any) {
    console.error(e)
    const status = e instanceof SupabaseError && e.status < 500 ? 400 : 502
    res.status(status).json({ error: e instanceof SupabaseError ? e.message : 'Could not reach Supabase. Try again in a minute.' })
  }
}
