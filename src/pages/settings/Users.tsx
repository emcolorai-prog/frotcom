import { useEffect, useState, type FormEvent } from 'react'
import { KeyRound, Trash2, UserPlus } from 'lucide-react'
import { api } from '../../lib/api'
import { useStore } from '../../lib/store'
import { ago } from '../../lib/format'
import { Badge, Button, Field, Input, Modal, Panel, Select } from '../../components/ui'

interface Account { id: string; email: string; name: string; role: 'admin' | 'ops'; createdAt: string | null; lastSignIn: string | null }
type Editing = { kind: 'new' } | { kind: 'edit'; user: Account } | { kind: 'password'; user: Account }

const ROLE_LABEL = { admin: 'Administrator', ops: 'Operations' } as const

/** Accounts kept in Supabase. Shown to administrators. */
export function UsersPanel() {
  const me = useStore((s) => s.user)
  const notify = useStore((s) => s.notify)
  const [users, setUsers] = useState<Account[] | null>(null)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<Editing | null>(null)

  async function load() {
    try {
      const out = await api<{ users: Account[] }>('/api/auth/account?action=users')
      setUsers(out.users)
      setError('')
    } catch (e: any) {
      setError(e?.message ?? 'Could not load users.')
    }
  }
  useEffect(() => { load() }, [])

  async function remove(u: Account) {
    if (!confirm(`Remove ${u.name}? They will no longer be able to sign in.`)) return
    try {
      await api('/api/auth/account?action=delete', { method: 'POST', json: { id: u.id } })
      notify(`${u.name} removed`)
      load()
    } catch (e: any) {
      notify(e?.message ?? 'Could not remove the user.', 'error')
    }
  }

  return (
    <Panel
      title="Users"
      sub="People who can sign in"
      className="lg:col-span-2"
      flush
      actions={<Button size="sm" variant="primary" icon={<UserPlus size={15} />} onClick={() => setEditing({ kind: 'new' })}>Add user</Button>}
    >
      {error && <p className="px-4 py-3 text-red text-[13.5px] font-semibold">{error}</p>}
      {!error && !users && <p className="px-4 py-3 text-muted text-[13.5px]">Loading…</p>}
      {users && (
        <table className="dtable">
          <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Last signed in</th><th className="w-1" /></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td className="font-semibold whitespace-nowrap">{u.name}{u.id === me?.id && <span className="text-muted font-normal"> (you)</span>}</td>
                <td className="text-muted">{u.email}</td>
                <td><Badge tone={u.role === 'admin' ? 'ink' : 'neutral'}>{ROLE_LABEL[u.role]}</Badge></td>
                <td className="text-muted whitespace-nowrap">{u.lastSignIn ? ago(u.lastSignIn) : 'Never'}</td>
                <td className="whitespace-nowrap text-right">
                  <Button size="sm" onClick={() => setEditing({ kind: 'edit', user: u })}>Edit</Button>{' '}
                  <Button size="sm" icon={<KeyRound size={14} />} onClick={() => setEditing({ kind: 'password', user: u })}>Set password</Button>{' '}
                  {u.id !== me?.id && <Button size="sm" variant="ghost" aria-label={`Remove ${u.name}`} icon={<Trash2 size={14} />} onClick={() => remove(u)} />}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {editing && <UserForm editing={editing} onClose={() => setEditing(null)} onSaved={(msg) => { setEditing(null); notify(msg); load() }} />}
    </Panel>
  )
}

function UserForm({ editing, onClose, onSaved }: { editing: Editing; onClose: () => void; onSaved: (msg: string) => void }) {
  const u = editing.kind === 'new' ? null : editing.user
  const [name, setName] = useState(u?.name ?? '')
  const [email, setEmail] = useState(u?.email ?? '')
  const [role, setRole] = useState<'admin' | 'ops'>(u?.role ?? 'ops')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      if (editing.kind === 'new') {
        await api('/api/auth/account?action=create', { method: 'POST', json: { name, email, role, password } })
        onSaved(`${name} added. Give them their email and password to sign in.`)
      } else if (editing.kind === 'edit') {
        await api('/api/auth/account?action=update', { method: 'POST', json: { id: editing.user.id, name, role } })
        onSaved(`${name} updated`)
      } else {
        await api('/api/auth/account?action=update', { method: 'POST', json: { id: editing.user.id, password } })
        onSaved(`New password set for ${editing.user.name}`)
      }
    } catch (err: any) {
      setError(err?.message ?? 'Could not save.')
    } finally {
      setBusy(false)
    }
  }

  const title = editing.kind === 'new' ? 'Add user' : editing.kind === 'edit' ? `Edit ${editing.user.name}` : `Set a new password for ${editing.user.name}`
  const action = editing.kind === 'new' ? 'Add user' : editing.kind === 'edit' ? 'Save changes' : 'Set password'

  return (
    <Modal
      title={title}
      onClose={onClose}
      width={480}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" form="user-form" disabled={busy}>{busy ? 'Saving…' : action}</Button></>}
    >
      <form id="user-form" onSubmit={submit} className="space-y-4">
        {editing.kind !== 'password' && (
          <>
            <Field label="Full name" required><Input value={name} onChange={(e) => setName(e.target.value)} required /></Field>
            <Field label="Email" required hint={editing.kind === 'edit' ? 'The email cannot be changed here.' : 'They sign in with this email.'}>
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required disabled={editing.kind === 'edit'} autoComplete="off" />
            </Field>
            <Field label="Role" hint="Administrators can also manage users and connections.">
              <Select value={role} onChange={(e) => setRole(e.target.value as 'admin' | 'ops')}>
                <option value="ops">Operations</option>
                <option value="admin">Administrator</option>
              </Select>
            </Field>
          </>
        )}
        {editing.kind !== 'edit' && (
          <Field label="Password" required hint="At least 8 characters.">
            <Input type="text" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} required autoComplete="new-password" />
          </Field>
        )}
        {error && <p role="alert" className="text-red text-[13.5px] font-semibold">{error}</p>}
      </form>
    </Modal>
  )
}

/** Any signed-in user changes their own password. */
export function ChangePasswordPanel() {
  const notify = useStore((s) => s.notify)
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [repeat, setRepeat] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (next !== repeat) return setError('The new passwords do not match.')
    setBusy(true)
    setError('')
    try {
      await api('/api/auth/account?action=password', { method: 'POST', json: { current, next } })
      setCurrent(''); setNext(''); setRepeat('')
      notify('Password changed')
    } catch (err: any) {
      setError(err?.message ?? 'Could not change the password.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Panel title="Your password">
      <form onSubmit={submit} className="grid sm:grid-cols-3 gap-4 items-end">
        <Field label="Current password"><Input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} required autoComplete="current-password" /></Field>
        <Field label="New password"><Input type="password" value={next} onChange={(e) => setNext(e.target.value)} minLength={8} required autoComplete="new-password" /></Field>
        <Field label="Repeat new password"><Input type="password" value={repeat} onChange={(e) => setRepeat(e.target.value)} minLength={8} required autoComplete="new-password" /></Field>
        {error && <p role="alert" className="sm:col-span-3 text-red text-[13.5px] font-semibold">{error}</p>}
        <div className="sm:col-span-3"><Button type="submit" variant="primary" disabled={busy}>{busy ? 'Saving…' : 'Change password'}</Button></div>
      </form>
    </Panel>
  )
}
