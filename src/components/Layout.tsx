import { useEffect, useMemo, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import clsx from 'clsx'
import { LayoutGrid, Map, Ticket, Truck, Users, Fuel, Wrench, Building2, FileBarChart, Settings, LogOut, Menu, X, Search, Database, Satellite, Bell, Route, Hexagon, Gauge, WifiOff } from 'lucide-react'
import { useStore, useCompany } from '../lib/store'
import { useLiveStore, useFleetLive } from '../lib/live'
import { useAlerts } from '../lib/telemetry'
import { useZoneWatch } from '../lib/zoneWatch'
import { eatDayStart } from '../lib/sim'
import { normalizePlate } from '@shared/util'
import { Toasts } from './Toasts'

const NAV = [
  { group: 'Operations', items: [
    { to: '/', label: 'Overview', icon: LayoutGrid, end: true },
    { to: '/tracking', label: 'Live map', icon: Map },
    { to: '/trips', label: 'Trip tickets', icon: Ticket },
    { to: '/alerts', label: 'Alerts', icon: Bell },
    { to: '/history', label: 'Route history', icon: Route },
    { to: '/geofences', label: 'Geofences', icon: Hexagon },
  ] },
  { group: 'Fleet', items: [
    { to: '/fleet', label: 'Trucks & trailers', icon: Truck },
    { to: '/drivers', label: 'Drivers', icon: Users },
    { to: '/behaviour', label: 'Driver behaviour', icon: Gauge },
    { to: '/fuel', label: 'Fuel', icon: Fuel },
    { to: '/workshop', label: 'Workshop', icon: Wrench },
    { to: '/non-reporting', label: 'Non-reporting', icon: WifiOff },
  ] },
  { group: 'Business', items: [
    { to: '/customers', label: 'Customers', icon: Building2 },
    { to: '/reports', label: 'Reports', icon: FileBarChart },
  ] },
]

function Mark() {
  return (
    <svg viewBox="0 0 32 32" width="30" height="30" aria-hidden>
      <rect width="32" height="32" rx="7" fill="#e8a317" />
      <path d="M6 22 L13 10 L19 18 L23 13 L27 22" fill="none" stroke="#14202e" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/** Alerts since the user last opened the Alerts page (today only). */
function useNewAlertCount() {
  const alerts = useAlerts(eatDayStart(Date.now()))
  const [seen, setSeen] = useState(() => localStorage.getItem('fl_alerts_seen') ?? '')
  useEffect(() => {
    const h = () => setSeen(localStorage.getItem('fl_alerts_seen') ?? '')
    window.addEventListener('alerts-seen', h)
    return () => window.removeEventListener('alerts-seen', h)
  }, [])
  return (alerts.data ?? []).filter((a) => a.severity !== 'low' && a.startedAt > seen).length
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const company = useCompany()
  const user = useStore((s) => s.user)
  const signOut = useStore((s) => s.signOut)
  const activeTrips = useStore((s) => s.trips.filter((t) => !['planned', 'completed', 'cancelled'].includes(t.stage)).length)
  const openJobs = useStore((s) => s.jobs.filter((j) => j.status !== 'done').length)
  const newAlerts = useNewAlertCount()
  const live = useFleetLive()
  const silent = live.rows.filter((r) => r.motion === 'offline' || r.motion === 'unknown').length
  const counts: Record<string, number> = { '/trips': activeTrips, '/workshop': openJobs, '/alerts': newAlerts, '/non-reporting': silent }
  const urgent = new Set(['/alerts', '/non-reporting'])

  return (
    <div className="h-full flex flex-col bg-ink text-white/80">
      <div className="flex items-center gap-2.5 px-4 h-16 border-b border-white/8">
        <Mark />
        <div className="min-w-0">
          <div className="font-cond font-bold text-white text-[16px] leading-tight truncate">{company.name}</div>
          <div className="text-[11.5px] text-white/50">Fleet operations</div>
        </div>
      </div>
      <nav className="flex-1 overflow-y-auto px-2.5 py-3" aria-label="Main">
        {NAV.map((g) => (
          <div key={g.group} className="mb-4">
            <div className="px-2.5 mb-1 text-[11.5px] font-semibold text-white/40">{g.group}</div>
            {g.items.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                onClick={onNavigate}
                className={({ isActive }) =>
                  clsx(
                    'relative flex items-center gap-2.5 h-9 px-2.5 rounded-md text-[14px] font-medium',
                    isActive ? 'bg-ink-3 text-white before:absolute before:left-0 before:top-2 before:bottom-2 before:w-[3px] before:rounded-full before:bg-amber' : 'hover:bg-ink-2 hover:text-white',
                  )
                }
              >
                <Icon size={17} strokeWidth={1.8} />
                <span className="flex-1">{label}</span>
                {counts[to] ? (
                  urgent.has(to)
                    ? <span className="num min-w-[20px] h-[18px] px-1.5 grid place-items-center rounded-full bg-red text-white text-[11px] font-bold">{counts[to] > 99 ? '99+' : counts[to]}</span>
                    : <span className="num text-[12px] text-amber font-semibold">{counts[to]}</span>
                ) : null}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
      <div className="border-t border-white/8 p-2.5">
        <NavLink to="/settings" onClick={onNavigate} className={({ isActive }) => clsx('flex items-center gap-2.5 h-9 px-2.5 rounded-md text-[14px] font-medium', isActive ? 'bg-ink-3 text-white' : 'hover:bg-ink-2 hover:text-white')}>
          <Settings size={17} strokeWidth={1.8} /> Settings
        </NavLink>
        <div className="flex items-center gap-2.5 px-2.5 pt-3 pb-1">
          <div className="w-8 h-8 rounded-full bg-ink-3 grid place-items-center font-cond font-bold text-amber">{user?.name?.[0] ?? '?'}</div>
          <div className="flex-1 min-w-0">
            <div className="text-[13px] text-white font-semibold truncate">{user?.name}</div>
            <div className="text-[11.5px] text-white/45">{user?.role === 'admin' ? 'Administrator' : 'Operations'}</div>
          </div>
          <button onClick={signOut} title="Sign out" aria-label="Sign out" className="p-1.5 rounded-md hover:bg-ink-2 hover:text-white"><LogOut size={16} /></button>
        </div>
      </div>
    </div>
  )
}

function GlobalSearch() {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const nav = useNavigate()
  const vehicles = useStore((s) => s.vehicles)
  const trips = useStore((s) => s.trips)
  const drivers = useStore((s) => s.drivers)

  const results = useMemo(() => {
    const term = q.trim().toLowerCase()
    if (term.length < 2) return []
    const np = normalizePlate(term)
    const out: { label: string; sub: string; to: string }[] = []
    for (const t of trips) if (t.ticketNo.toLowerCase().includes(term)) out.push({ label: t.ticketNo, sub: `${t.origin} to ${t.destination}`, to: `/trips?open=${t.id}` })
    for (const v of vehicles) if (np && normalizePlate(v.plate).includes(np)) out.push({ label: v.plate, sub: `${v.kind === 'truck' ? 'Truck' : 'Trailer'}, ${v.make} ${v.model}`, to: `/fleet?open=${v.id}` })
    for (const d of drivers) if (d.name.toLowerCase().includes(term)) out.push({ label: d.name, sub: d.phone, to: `/drivers?open=${d.id}` })
    return out.slice(0, 8)
  }, [q, trips, vehicles, drivers])

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === '/' && !(e.target as HTMLElement).closest('input,textarea,select')) {
        e.preventDefault()
        document.getElementById('global-search')?.focus()
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [])

  return (
    <div className="relative w-full max-w-md">
      <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-faint pointer-events-none" />
      <input
        id="global-search"
        type="search"
        value={q}
        onChange={(e) => { setQ(e.target.value); setOpen(true) }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => { if (e.key === 'Enter' && results[0]) { nav(results[0].to); setQ(''); setOpen(false) } }}
        placeholder="Find a truck, ticket or driver   ( / )"
        className="field-input !h-9 !pl-9 !bg-paper !border-transparent focus:!bg-white focus:!border-line"
        aria-label="Search"
      />
      {open && results.length > 0 && (
        <div className="absolute top-11 left-0 right-0 bg-white border border-line rounded-lg shadow-lg z-50 py-1">
          {results.map((r) => (
            <button key={r.to} onMouseDown={() => { nav(r.to); setQ(''); setOpen(false) }} className="w-full text-left px-3 py-2 hover:bg-paper">
              <div className="font-semibold text-[13.5px]">{r.label}</div>
              <div className="text-[12px] text-muted">{r.sub}</div>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function SourcePills() {
  const mode = useStore((s) => s.mode)
  const feed = useLiveStore((s) => s.feed)
  const gpsLive = !!feed?.configured && !feed.error
  const gpsError = !!feed?.configured && !!feed.error
  return (
    <div className="hidden md:flex items-center gap-2">
      <NavLink to="/settings" title={gpsLive ? 'Live positions from Frotcom' : gpsError ? feed?.error : 'Frotcom is not connected yet; positions are simulated'} className={clsx('inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-[12px] font-semibold border', gpsLive ? 'border-teal/30 text-teal bg-teal-soft' : gpsError ? 'border-red/30 text-red bg-red-soft' : 'border-line text-muted bg-white')}>
        <Satellite size={13} /> {gpsLive ? 'Frotcom live' : gpsError ? 'Frotcom error' : 'Simulated GPS'}
      </NavLink>
      <NavLink to="/settings" title={mode === 'database' ? 'Shared database' : 'Data is stored in this browser only'} className={clsx('inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-[12px] font-semibold border', mode === 'database' ? 'border-teal/30 text-teal bg-teal-soft' : 'border-line text-muted bg-white')}>
        <Database size={13} /> {mode === 'database' ? 'Shared data' : 'This browser'}
      </NavLink>
    </div>
  )
}

export function Layout() {
  const [mobileOpen, setMobileOpen] = useState(false)
  const loc = useLocation()
  useEffect(() => setMobileOpen(false), [loc.pathname])
  const fullBleed = loc.pathname === '/tracking' || loc.pathname === '/history'
  useZoneWatch()

  return (
    <div className="h-full flex">
      <aside className="hidden lg:block w-[232px] shrink-0 no-print"><Sidebar /></aside>
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-[950] bg-ink/40" onClick={() => setMobileOpen(false)}>
          <div className="w-[260px] h-full drawer-in" onClick={(e) => e.stopPropagation()}><Sidebar onNavigate={() => setMobileOpen(false)} /></div>
          <button className="absolute top-4 left-[272px] text-white" aria-label="Close menu"><X /></button>
        </div>
      )}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 shrink-0 bg-white border-b border-line flex items-center gap-3 px-4 lg:px-6 no-print">
          <button className="lg:hidden p-2 -ml-2 rounded-md hover:bg-paper" onClick={() => setMobileOpen(true)} aria-label="Open menu"><Menu size={20} /></button>
          <GlobalSearch />
          <div className="flex-1" />
          <SourcePills />
        </header>
        <main className={clsx('flex-1 min-h-0', fullBleed ? 'overflow-hidden' : 'overflow-y-auto')}>
          <div className={clsx(fullBleed ? 'h-full' : 'px-4 lg:px-7 py-6 max-w-[1480px] mx-auto')}>
            <Outlet />
          </div>
        </main>
      </div>
      <Toasts />
    </div>
  )
}
