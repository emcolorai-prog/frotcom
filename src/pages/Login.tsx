import { useState, type FormEvent } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { useStore } from '../lib/store'
import { Button } from '../components/ui'

/** Schematic of the corridor used as the sign-in backdrop. */
function CorridorArt() {
  const stops = [
    { x: 40, y: 330, name: 'Dar es Salaam' },
    { x: 150, y: 300, name: 'Morogoro' },
    { x: 250, y: 262, name: 'Iringa' },
    { x: 345, y: 232, name: 'Mbeya' },
    { x: 400, y: 200, name: 'Tunduma', border: true },
    { x: 452, y: 160, name: 'Mpika' },
    { x: 500, y: 118, name: 'Kapiri Mposhi' },
    { x: 535, y: 86, name: 'Kasumbalesa', border: true },
    { x: 560, y: 60, name: 'Lubumbashi' },
  ]
  const d = stops.map((s, i) => `${i ? 'L' : 'M'}${s.x} ${s.y}`).join(' ')
  return (
    <svg viewBox="0 0 680 380" className="w-full max-w-[640px]" role="img" aria-label="Route from Dar es Salaam to Lubumbashi">
      <path d={d} fill="none" stroke="rgb(255 255 255 / 0.12)" strokeWidth="14" strokeLinecap="round" strokeLinejoin="round" />
      <path d={d} fill="none" stroke="#e8a317" strokeWidth="2.5" strokeDasharray="10 8" strokeLinecap="round" />
      {stops.map((s) => (
        <g key={s.name}>
          {s.border ? (
            <rect x={s.x - 7} y={s.y - 7} width="14" height="14" fill="#14202e" stroke="#e8a317" strokeWidth="2.5" transform={`rotate(45 ${s.x} ${s.y})`} />
          ) : (
            <circle cx={s.x} cy={s.y} r="5" fill="#14202e" stroke="#fff" strokeWidth="2" />
          )}
          <text x={s.x + 14} y={s.y + 4} fill={s.border ? '#e8a317' : 'rgb(255 255 255 / 0.7)'} fontSize="13" fontFamily="Barlow Semi Condensed" fontWeight={s.border ? 700 : 500}>{s.name}</text>
        </g>
      ))}
      {[0.18, 0.47, 0.81].map((p, i) => {
        const seg = Math.floor(p * (stops.length - 1))
        const t = p * (stops.length - 1) - seg
        const a = stops[seg], b = stops[seg + 1]
        return <circle key={i} cx={a.x + (b.x - a.x) * t} cy={a.y + (b.y - a.y) * t} r="6" fill="#0f7c8c" stroke="#fff" strokeWidth="2" />
      })}
    </svg>
  )
}

export function Login() {
  const signIn = useStore((s) => s.signIn)
  const config = useStore((s) => s.config)
  const [username, setUsername] = useState(config.demoLogin ? 'demo' : '')
  const [password, setPassword] = useState(config.demoLogin ? 'demo' : '')
  const [remember, setRemember] = useState(true)
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const byEmail = config.auth === 'supabase'

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await signIn(username, password, remember)
    } catch (err: any) {
      setError(err?.status === 401 ? (byEmail ? 'Email or password is incorrect.' : 'Username or password is incorrect.') : err?.message ?? 'Could not sign in.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="min-h-full grid lg:grid-cols-[minmax(420px,5fr)_7fr] bg-white">
      <div className="flex flex-col justify-center px-8 sm:px-16 py-12">
        <div className="max-w-[360px] w-full mx-auto">
          <svg viewBox="0 0 32 32" width="44" height="44" aria-hidden>
            <rect width="32" height="32" rx="7" fill="#14202e" />
            <path d="M6 22 L13 10 L19 18 L23 13 L27 22" fill="none" stroke="#e8a317" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <h1 className="font-cond font-bold text-[32px] leading-[1.05] mt-6">{config.companyName || 'Fleet operations'}</h1>
          <p className="text-muted mt-2">Sign in to dispatch trips, follow trucks and run reports.</p>

          <form onSubmit={submit} className="mt-8 space-y-4">
            <label className="block">
              <span className="block text-[13px] font-semibold mb-1.5">{byEmail ? 'Email' : 'Username'}</span>
              <input className="field-input !h-11" type={byEmail ? 'email' : 'text'} autoComplete={byEmail ? 'email' : 'username'} value={username} onChange={(e) => setUsername(e.target.value)} required />
            </label>
            <label className="block">
              <span className="block text-[13px] font-semibold mb-1.5">Password</span>
              <div className="relative">
                <input className="field-input !h-11 !pr-11" type={show ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
                <button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'} className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-muted hover:text-ink">
                  {show ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </label>
            <label className="flex items-center gap-2 text-[13.5px] select-none">
              <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="w-4 h-4 accent-ink" />
              Keep me signed in for 30 days
            </label>
            {error && <p role="alert" className="text-red text-[13.5px] font-semibold">{error}</p>}
            <Button type="submit" variant="primary" className="w-full !h-11 text-[15px]" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</Button>
          </form>

          {byEmail && <p className="mt-5 text-[13px] text-muted">Forgot your password? Ask an administrator to set a new one.</p>}
          {config.auth === 'closed' && (
            <p className="mt-6 text-[12.5px] text-muted border-l-2 border-red pl-3">
              No user accounts are set up yet. Connect Supabase in Vercel, then add people in Supabase under Authentication, Users.
            </p>
          )}
          {config.demoLogin && (
            <p className="mt-6 text-[12.5px] text-muted border-l-2 border-amber pl-3">
              Demo mode: sign in with <b>demo</b> / <b>demo</b>. Connect Supabase in Vercel to use real accounts.
            </p>
          )}
        </div>
      </div>
      <div className="hidden lg:flex flex-col justify-between bg-ink text-white px-14 py-12 relative overflow-hidden">
        <div>
          <div className="font-cond font-semibold text-amber text-[15px]">Dar es Salaam to the Copperbelt</div>
          <p className="font-cond font-bold text-[40px] leading-[1.05] mt-3 max-w-[520px]">Every truck, every border, every ticket on one screen.</p>
        </div>
        <CorridorArt />
        <div className="text-[12px] text-white/40">Live positions from Frotcom</div>
      </div>
    </div>
  )
}
