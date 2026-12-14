import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { RefreshCw, Truck, Route, Clock, Wrench, ChevronRight } from 'lucide-react'
import clsx from 'clsx'
import type { JobStatus, TripStage } from '@shared/types'
import { daysBetween } from '@shared/util'
import { paceOf } from '@shared/status'
import { useStore } from '../lib/store'
import { useFleetLive, type Motion } from '../lib/live'
import { describePosition } from '../lib/geo'
import { Badge, Plate, StageBadge, type Tone } from '../components/ui'
import { ago, fmtDateTime } from '../lib/format'

// Categorical order from the report charts, so stage colours match everywhere.
const STAGE_GROUPS: { key: string; label: string; stages: TripStage[]; color: string }[] = [
  { key: 'load', label: 'Loading and documents', stages: ['loading', 'documents'], color: '#257de0' },
  { key: 'road', label: 'On the road', stages: ['transit'], color: '#f47230' },
  { key: 'border', label: 'At a border', stages: ['border'], color: '#00b894' },
  { key: 'drop', label: 'Offloading and POD', stages: ['offloading', 'pod'], color: '#f2a600' },
  { key: 'back', label: 'Returning', stages: ['returning'], color: '#ee7fac' },
]

const JOB_BADGE: Record<JobStatus, { tone: Tone; label: string }> = {
  open: { tone: 'red', label: 'Open' },
  in_progress: { tone: 'amber', label: 'In progress' },
  waiting_parts: { tone: 'violet', label: 'Waiting for parts' },
  done: { tone: 'green', label: 'Done' },
}

const JOB_TYPE: Record<string, string> = { service: 'Service', repair: 'Repair', tyres: 'Tyres', breakdown: 'Breakdown', inspection: 'Inspection' }

export function Dashboard() {
  const vehicles = useStore((s) => s.vehicles)
  const drivers = useStore((s) => s.drivers)
  const customers = useStore((s) => s.customers)
  const trips = useStore((s) => s.trips)
  const jobs = useStore((s) => s.jobs)
  const live = useFleetLive()

  const d = useMemo(() => {
    const trucks = vehicles.filter((v) => v.kind === 'truck' && v.status !== 'retired')
    const trailers = vehicles.filter((v) => v.kind === 'trailer' && v.status !== 'retired')
    const openJobs = jobs.filter((j) => j.status !== 'done').sort((a, b) => b.openedAt.localeCompare(a.openedAt))
    const inWorkshop = new Set([...trucks.filter((t) => t.status === 'workshop').map((t) => t.id), ...openJobs.map((j) => j.vehicleId)])
    const active = trips.filter((t) => !['planned', 'completed', 'cancelled'].includes(t.stage))
    const planned = trips.filter((t) => t.stage === 'planned')
    const late = active.filter((t) => paceOf(t) === 'overdue')
    const now = new Date()
    const closedThisMonth = trips.filter((t) => {
      if (t.stage !== 'completed' || !t.closedAt) return false
      const c = new Date(t.closedAt)
      return c.getFullYear() === now.getFullYear() && c.getMonth() === now.getMonth()
    })

    const status = { moving: 0, stopped: 0, workshop: 0, offline: 0 }
    for (const r of live.rows) {
      if (inWorkshop.has(r.truck.id)) status.workshop++
      else if (r.motion === 'moving') status.moving++
      else if (r.motion === 'stopped') status.stopped++
      else status.offline++
    }

    const groups = STAGE_GROUPS.map((g) => ({ ...g, count: active.filter((t) => g.stages.includes(t.stage)).length }))
    const breakdowns = openJobs.filter((j) => j.type === 'breakdown' || j.type === 'repair').length

    return { trucks, trailers, openJobs, inWorkshop, active, planned, late, closedThisMonth, status, groups, breakdowns }
  }, [vehicles, trips, jobs, live.rows])

  const plateOf = (id?: string) => vehicles.find((v) => v.id === id)?.plate ?? '—'
  const driverOf = (id?: string) => drivers.find((x) => x.id === id)?.name
  const customerOf = (id?: string) => customers.find((x) => x.id === id)?.name ?? '—'
  const rowByTruck = new Map(live.rows.map((r) => [r.truck.id, r]))

  const activity = live.rows
    .filter((r) => r.pos)
    .sort((a, b) => (b.pos!.lastSeen ?? '').localeCompare(a.pos!.lastSeen ?? ''))

  const activeSorted = [...d.active].sort((a, b) => {
    const rank = (t: typeof a) => ({ overdue: 0, watch: 1, on_track: 2 } as const)[paceOf(t) ?? 'on_track']
    return rank(a) - rank(b) || (a.dispatchedAt ?? a.createdAt).localeCompare(b.dispatchedAt ?? b.createdAt)
  })

  const today = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-cond font-bold text-[28px] leading-none">Dashboard</h1>
          <p className="text-muted mt-1.5 text-[13.5px]">Overview of your fleet operations, {today}</p>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-[12.5px] text-muted">Positions updated {ago(live.fetchedAt)}</span>
          <button
            onClick={() => live.refresh()}
            className="inline-flex items-center justify-center w-9 h-9 rounded-md border border-line bg-white hover:border-ink/40"
            aria-label="Refresh positions"
            title="Refresh positions"
          >
            <RefreshCw size={15} className={live.loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {/* Headline cards */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiCard to="/fleet" icon={<Truck size={20} />} tint="ink" value={d.trucks.length} label="Total fleet" note={`${d.trailers.length} trailers`} />
        <KpiCard to="/trips" icon={<Route size={20} />} tint="teal" value={d.active.length} label="On a trip" note={`${d.planned.length} waiting to load`} />
        <KpiCard to="/trips" icon={<Clock size={20} />} tint={d.late.length ? 'red' : 'neutral'} value={d.late.length} label="Late trips" note="past planned days" valueTone={d.late.length ? 'red' : undefined} />
        <KpiCard to="/workshop" icon={<Wrench size={20} />} tint="amber" value={d.inWorkshop.size} label="In workshop" note={`${d.openJobs.length} open job cards`} valueTone={d.inWorkshop.size ? 'amber' : undefined} />
      </div>

      {/* Charts */}
      <div className="grid lg:grid-cols-2 gap-5">
        <Card title="Fleet status" sub={`${d.trucks.length} trucks, from GPS`}>
          <StatusBars
            total={d.trucks.length}
            bars={[
              { label: 'Moving', value: d.status.moving, color: '#0f7c8c' },
              { label: 'Stopped', value: d.status.stopped, color: '#7b8794' },
              { label: 'In workshop', value: d.status.workshop, color: '#e8a317' },
              { label: 'No GPS signal', value: d.status.offline, color: '#c8372d' },
            ]}
          />
        </Card>

        <Card title="Trips overview" sub="Active trips by stage">
          <TripsDonut groups={d.groups} total={d.active.length} />
          <div className="grid grid-cols-3 border-t border-line-soft mt-4 pt-4 text-center">
            <MiniStat value={d.active.length} label="Active" />
            <MiniStat value={d.planned.length} label="Waiting to load" />
            <MiniStat value={d.closedThisMonth.length} label="Closed this month" />
          </div>
        </Card>
      </div>

      {/* Lists */}
      <div className="grid lg:grid-cols-[1.35fr_1fr] gap-5">
        <Card
          title={<>Workshop and breakdowns <span className="font-normal text-muted text-[14px]">({d.openJobs.length} open)</span></>}
          action={<ViewAll to="/workshop" />}
          flush
        >
          {d.openJobs.length === 0 ? (
            <p className="px-5 py-8 text-center text-muted text-[13.5px]">No open job cards</p>
          ) : (
            <ul className="p-3 space-y-2.5 max-h-[372px] overflow-y-auto">
              {d.openJobs.map((j) => (
                <li key={j.id}>
                  <Link to="/workshop" className="flex items-start gap-3 rounded-lg border border-line-soft px-4 py-3 hover:border-line hover:bg-paper/60">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <Plate>{plateOf(j.vehicleId)}</Plate>
                        <span className="text-[12px] text-muted">{JOB_TYPE[j.type] ?? j.type}, {j.jobNo}</span>
                      </div>
                      <div className="text-[13.5px] mt-1.5 truncate">{j.issue}</div>
                      <div className="text-[12px] text-faint mt-0.5">
                        {fmtDateTime(j.openedAt)}
                        {j.location ? `, ${j.location}` : ''}
                        {` (${Math.max(0, Math.floor(daysBetween(j.openedAt)))} d)`}
                      </div>
                    </div>
                    <Badge tone={JOB_BADGE[j.status].tone}>{JOB_BADGE[j.status].label}</Badge>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Recent activity" sub={live.source === 'frotcom' ? 'Latest Frotcom GPS reports' : 'Latest GPS reports (simulated)'} action={<ViewAll to="/tracking" />} flush>
          <ul className="p-3 space-y-2.5 max-h-[372px] overflow-y-auto">
            {activity.map((r) => {
              const driver = driverOf(r.trip?.driverId ?? r.truck.driverId)
              return (
                <li key={r.truck.id} className="rounded-lg border border-line-soft px-4 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <Plate>{r.truck.plate}</Plate>
                    <MotionLabel motion={r.motion} speed={r.pos!.speedKmh} />
                  </div>
                  <div className="text-[12.5px] text-muted mt-1.5 truncate">
                    {driver ?? 'No driver assigned'}
                    <span className="text-faint">, </span>
                    {describePosition(r.pos!.lat, r.pos!.lng)}
                  </div>
                  <div className="text-[12px] text-faint mt-0.5">{fmtDateTime(r.pos!.lastSeen)}</div>
                </li>
              )
            })}
          </ul>
        </Card>
      </div>

      <Card
        title={
          <span className="inline-flex items-center gap-2.5">
            Active trips
            <span className="inline-flex items-center gap-1.5 text-[12.5px] font-normal text-muted font-sans">
              <span className="relative flex w-2 h-2">
                <span className="absolute inset-0 rounded-full bg-[#00b894] opacity-60 animate-ping" />
                <span className="relative w-2 h-2 rounded-full bg-[#00b894]" />
              </span>
              {d.active.length} live, refreshes every minute
            </span>
          </span>
        }
        action={<ViewAll to="/trips" />}
        flush
      >
        {activeSorted.length === 0 ? (
          <p className="px-5 py-8 text-center text-muted text-[13.5px]">No trucks on a trip</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="dtable">
              <thead>
                <tr>
                  <th>Truck</th>
                  <th>Route</th>
                  <th>Status</th>
                  <th className="text-right">Day</th>
                  <th className="text-right">Speed</th>
                </tr>
              </thead>
              <tbody>
                {activeSorted.map((t) => {
                  const r = rowByTruck.get(t.truckId)
                  const pace = paceOf(t)
                  const day = Math.floor(daysBetween(t.dispatchedAt ?? t.createdAt)) + 1
                  return (
                    <tr key={t.id} className="hover:bg-paper/60">
                      <td>
                        <Link to={`/trips?open=${t.id}`} className="flex items-center gap-2.5">
                          <Plate>{plateOf(t.truckId)}</Plate>
                          <span className="font-semibold text-[13px] hover:underline">{t.ticketNo}</span>
                        </Link>
                      </td>
                      <td className="min-w-[220px]">
                        <div className="font-semibold text-[13.5px]">{t.origin} → {t.destination}</div>
                        <div className="text-[12px] text-muted truncate max-w-[320px]">{customerOf(t.customerId)}</div>
                      </td>
                      <td><StageBadge trip={t} /></td>
                      <td className={clsx('num text-right whitespace-nowrap', pace === 'overdue' ? 'text-red font-semibold' : pace === 'watch' ? 'text-amber-deep font-semibold' : 'text-muted')}>
                        {day} of {t.plannedDays}
                      </td>
                      <td className="text-right">
                        {r?.motion === 'moving' ? (
                          <span className="inline-flex items-center h-[22px] px-2 rounded-md bg-[#257de0] text-white text-[12px] font-semibold num">{Math.round(r.pos!.speedKmh)} km/h</span>
                        ) : (
                          <span className="text-[12.5px] text-muted">{r?.motion === 'stopped' ? 'Stopped' : 'No signal'}</span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}

// ── Pieces ────────────────────────────────────────────────────────

function Card({ title, sub, action, children, flush }: { title: ReactNode; sub?: ReactNode; action?: ReactNode; children: ReactNode; flush?: boolean }) {
  return (
    <section className="bg-white border border-line rounded-xl min-w-0">
      <header className="flex items-start justify-between gap-3 px-5 pt-4 pb-3">
        <div className="min-w-0">
          <h2 className="font-cond font-bold text-[19px] leading-tight">{title}</h2>
          {sub && <p className="text-[12.5px] text-muted mt-0.5">{sub}</p>}
        </div>
        {action}
      </header>
      <div className={flush ? '' : 'px-5 pb-5'}>{children}</div>
    </section>
  )
}

function ViewAll({ to }: { to: string }) {
  return (
    <Link to={to} className="inline-flex items-center gap-0.5 text-[13px] font-semibold text-ink hover:text-teal shrink-0 mt-0.5">
      View all <ChevronRight size={15} />
    </Link>
  )
}

const TINT = {
  ink: 'bg-ink/[0.07] text-ink',
  teal: 'bg-teal-soft text-teal',
  red: 'bg-red-soft text-red',
  amber: 'bg-amber-soft text-amber-deep',
  neutral: 'bg-line-soft text-muted',
}

function KpiCard({ to, icon, tint, value, label, note, valueTone }: { to: string; icon: ReactNode; tint: keyof typeof TINT; value: ReactNode; label: string; note?: string; valueTone?: 'red' | 'amber' }) {
  return (
    <Link to={to} className="group flex items-center gap-4 bg-white border border-line rounded-xl px-5 py-4 hover:border-ink/30 transition-colors">
      <span className={clsx('grid place-items-center w-12 h-12 rounded-full shrink-0', TINT[tint])}>{icon}</span>
      <div className="min-w-0">
        <div className={clsx('num font-bold text-[30px] leading-none', valueTone === 'red' && 'text-red', valueTone === 'amber' && 'text-amber-deep')}>{value}</div>
        <div className="text-[13.5px] font-semibold mt-1.5">{label}</div>
        {note && <div className="text-[12px] text-muted">{note}</div>}
      </div>
    </Link>
  )
}

function MiniStat({ value, label }: { value: ReactNode; label: string }) {
  return (
    <div>
      <div className="num font-bold text-[24px] leading-none">{value}</div>
      <div className="text-[12.5px] text-muted mt-1">{label}</div>
    </div>
  )
}

function MotionLabel({ motion, speed }: { motion: Motion; speed: number }) {
  if (motion === 'moving') return <span className="text-[12.5px] font-semibold text-teal num">Moving, {Math.round(speed)} km/h</span>
  if (motion === 'stopped') return <span className="text-[12.5px] font-semibold text-amber-deep">Parked</span>
  return <span className="text-[12.5px] font-semibold text-red">No signal</span>
}

/** Vertical bars with the count above each bar. */
function StatusBars({ bars, total }: { bars: { label: string; value: number; color: string }[]; total: number }) {
  const [hover, setHover] = useState<number | null>(null)
  const max = Math.max(1, ...bars.map((b) => b.value))
  return (
    <div>
      <div className="relative h-[232px] flex items-end gap-4 sm:gap-8 px-2 border-b border-line">
        {[0.25, 0.5, 0.75, 1].map((f) => (
          <div key={f} className="absolute left-0 right-0 border-t border-dashed border-line-soft" style={{ bottom: `${f * 85}%` }} />
        ))}
        {bars.map((b, i) => (
          <div
            key={b.label}
            className="relative flex-1 h-full flex flex-col justify-end items-center cursor-default"
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
          >
            <div className="num font-bold text-[15px] mb-1.5">{b.value}</div>
            <div
              className="w-full max-w-[92px] rounded-t-[4px] transition-opacity"
              style={{ height: `${(b.value / max) * 85}%`, minHeight: b.value ? 4 : 2, background: b.value ? b.color : 'var(--color-line)', opacity: hover === null || hover === i ? 1 : 0.45 }}
            />
            {hover === i && (
              <div className="absolute bottom-[calc(100%-8px)] z-10 whitespace-nowrap rounded-md bg-ink text-white text-[12px] px-2.5 py-1.5 shadow-lg pointer-events-none">
                <span className="font-semibold">{b.value} trucks</span> {b.label.toLowerCase()}, {total ? Math.round((b.value / total) * 100) : 0}% of fleet
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="flex gap-4 sm:gap-8 px-2 pt-2.5">
        {bars.map((b) => (
          <div key={b.label} className="flex-1 flex items-center justify-center gap-1.5 text-[12.5px] text-muted text-center">
            <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: b.color }} />
            {b.label}
          </div>
        ))}
      </div>
    </div>
  )
}

/** Donut of active trips by stage, with a legend that doubles as the data table. */
function TripsDonut({ groups, total }: { groups: { key: string; label: string; count: number; color: string }[]; total: number }) {
  const [hover, setHover] = useState<string | null>(null)
  const R = 78
  const SW = 26
  const C = 2 * Math.PI * R
  const shown = groups.filter((g) => g.count > 0)
  const gap = shown.length > 1 ? 3 : 0
  let offset = 0
  const segs = shown.map((g) => {
    const len = (g.count / Math.max(1, total)) * C
    const s = { ...g, dash: Math.max(0.5, len - gap), offset }
    offset += len
    return s
  })
  const active = groups.find((g) => g.key === hover)

  return (
    <div className="flex flex-col sm:flex-row items-center gap-6 sm:gap-8">
      <div className="relative w-[200px] h-[200px] shrink-0">
        <svg viewBox="0 0 200 200" className="w-full h-full -rotate-90">
          <circle cx="100" cy="100" r={R} fill="none" stroke="var(--color-line-soft)" strokeWidth={SW} />
          {segs.map((s) => (
            <circle
              key={s.key}
              cx="100"
              cy="100"
              r={R}
              fill="none"
              stroke={s.color}
              strokeWidth={hover === s.key ? SW + 6 : SW}
              strokeDasharray={`${s.dash} ${C - s.dash}`}
              strokeDashoffset={-s.offset}
              style={{ opacity: hover && hover !== s.key ? 0.35 : 1, transition: 'opacity .15s, stroke-width .15s' }}
              onMouseEnter={() => setHover(s.key)}
              onMouseLeave={() => setHover(null)}
            />
          ))}
        </svg>
        <div className="absolute inset-0 grid place-items-center pointer-events-none text-center">
          <div>
            <div className="num font-bold text-[34px] leading-none">{active ? active.count : total}</div>
            <div className="text-[12px] text-muted mt-1 max-w-[110px] leading-tight">{active ? active.label : 'Active trips'}</div>
          </div>
        </div>
      </div>
      <ul className="flex-1 w-full space-y-1">
        {groups.map((g) => (
          <li
            key={g.key}
            onMouseEnter={() => setHover(g.key)}
            onMouseLeave={() => setHover(null)}
            className={clsx('flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13.5px]', hover === g.key && 'bg-paper')}
          >
            <span className="w-3 h-3 rounded-[3px] shrink-0" style={{ background: g.color }} />
            <span className="flex-1">{g.label}</span>
            <span className="num font-semibold">{g.count}</span>
            <span className="num text-[12px] text-muted w-10 text-right">{total ? Math.round((g.count / total) * 100) : 0}%</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
