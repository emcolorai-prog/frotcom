import { useMemo, useState } from 'react'
import clsx from 'clsx'
import type { FuelSample } from '@shared/types'
import { useFleetLive } from '../../lib/live'
import { useCompany } from '../../lib/store'
import { useFleetFuel } from '../../lib/telemetry'
import { TANK_LITRES } from '../../lib/sim'
import { ago, fmtDateTime, fmtNum } from '../../lib/format'
import { Badge, Plate, Segmented } from '../../components/ui'

const REFUEL_L = 60
const DROP_L = 45

interface FuelEvent { truckId: string; plate: string; at: string; kind: 'refuel' | 'drop'; litres: number; before: number; after: number }

/** One reading per hour, so refuels and drops are compared over the same window for any sample rate. */
function hourly(samples: FuelSample[], tank: number) {
  const byHour = new Map<number, { at: string; litres: number }>()
  for (const s of samples) {
    const litres = s.litres ?? (s.pct !== undefined ? (s.pct / 100) * tank : undefined)
    if (litres === undefined) continue
    byHour.set(Math.floor(new Date(s.at).getTime() / 3_600_000), { at: s.at, litres })
  }
  return [...byHour.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v)
}

function Sparkline({ points, tank }: { points: { litres: number }[]; tank: number }) {
  if (points.length < 2) return <span className="text-faint">—</span>
  const w = 160
  const h = 32
  const d = points.map((p, i) => `${(i / (points.length - 1)) * w},${h - (Math.min(p.litres, tank) / tank) * h}`).join(' ')
  return (
    <svg width={w} height={h} className="block" aria-hidden>
      <line x1="0" x2={w} y1={h * 0.75} y2={h * 0.75} stroke="var(--color-line)" strokeDasharray="3 3" />
      <polyline points={d} fill="none" stroke="#257de0" strokeWidth="1.75" strokeLinejoin="round" />
    </svg>
  )
}

export function TankLevels() {
  const live = useFleetLive()
  const company = useCompany()
  const tank = company.tankLitres ?? TANK_LITRES
  const [days, setDays] = useState<1 | 7>(7)
  const fuel = useFleetFuel(live.rows, days)
  const [eventKind, setEventKind] = useState<'all' | 'refuel' | 'drop'>('all')

  const trucks = useMemo(() => live.rows.map((r) => {
    const pts = hourly(fuel.data[r.truck.id] ?? [], tank)
    const events: FuelEvent[] = []
    for (let i = 1; i < pts.length; i++) {
      const diff = pts[i].litres - pts[i - 1].litres
      if (diff >= REFUEL_L) events.push({ truckId: r.truck.id, plate: r.truck.plate, at: pts[i].at, kind: 'refuel', litres: Math.round(diff), before: pts[i - 1].litres, after: pts[i].litres })
      else if (-diff >= DROP_L) events.push({ truckId: r.truck.id, plate: r.truck.plate, at: pts[i].at, kind: 'drop', litres: Math.round(-diff), before: pts[i - 1].litres, after: pts[i].litres })
    }
    const last = pts[pts.length - 1]
    return { r, pts, events, litres: last?.litres, pct: last ? Math.round((last.litres / tank) * 100) : undefined, at: last?.at }
  }), [live.rows, fuel.data, tank])

  const withData = trucks.filter((t) => t.litres !== undefined)
  const events = trucks.flatMap((t) => t.events).sort((a, b) => b.at.localeCompare(a.at))
  const refuels = events.filter((e) => e.kind === 'refuel')
  const drops = events.filter((e) => e.kind === 'drop')
  const low = withData.filter((t) => (t.pct ?? 100) < 25)
  const avg = withData.length ? Math.round(withData.reduce((s, t) => s + (t.pct ?? 0), 0) / withData.length) : undefined

  if (fuel.loading) return <p className="p-10 text-center text-muted">Reading tank levels…</p>

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <Segmented<'1' | '7'> value={String(days) as '1' | '7'} onChange={(v) => setDays(Number(v) as 1 | 7)} options={[{ value: '1', label: 'Last 24 hours' }, { value: '7', label: '7 days' }]} />
        <span className="text-[12.5px] text-muted">{fuel.source === 'frotcom' ? 'Frotcom fuel sensors' : 'Simulated fuel sensors'}, tank size {fmtNum(tank)} L{fuel.error && <span className="text-red font-semibold"> {fuel.error}</span>}</span>
      </div>

      {withData.length === 0 ? (
        <section className="bg-white border border-line rounded-xl p-10 text-center text-muted text-[13.5px]">No tank level readings from Frotcom for these trucks.</section>
      ) : (
        <>
          <div className="grid grid-cols-2 xl:grid-cols-4 gap-4 mb-5">
            {[
              [avg !== undefined ? `${avg}%` : '—', 'Average tank level', `${withData.length} trucks with a fuel sensor`, ''],
              [low.length, 'Below 25%', 'need fuel soon', low.length ? 'text-amber-deep' : ''],
              [refuels.length, 'Refuels', `${fmtNum(refuels.reduce((s, e) => s + e.litres, 0))} L added`, ''],
              [drops.length, 'Suspicious drops', `${fmtNum(drops.reduce((s, e) => s + e.litres, 0))} L lost`, drops.length ? 'text-red' : ''],
            ].map(([v, l, n, c]) => (
              <div key={l as string} className="bg-white border border-line rounded-xl px-5 py-4">
                <div className={clsx('num font-bold text-[30px] leading-none', c)}>{v}</div>
                <div className="text-[13px] font-semibold mt-1.5">{l}</div>
                <div className="text-[12px] text-muted">{n}</div>
              </div>
            ))}
          </div>

          <div className="grid xl:grid-cols-[3fr_2fr] gap-5 items-start">
            <section className="bg-white border border-line rounded-xl min-w-0">
              <header className="px-5 pt-4 pb-3"><h2 className="font-cond font-bold text-[19px]">Tank level by truck</h2></header>
              <div className="overflow-x-auto">
                <table className="dtable">
                  <thead><tr><th>Truck</th><th>Level now</th><th className="text-right">Litres</th><th>Last {days === 1 ? '24 hours' : '7 days'}</th><th className="text-right">Refuels</th><th className="text-right">Drops</th><th>Reading</th></tr></thead>
                  <tbody>
                    {[...trucks].sort((a, b) => (a.pct ?? 999) - (b.pct ?? 999)).map((t) => (
                      <tr key={t.r.truck.id}>
                        <td><Plate>{t.r.truck.plate}</Plate></td>
                        <td className="min-w-[150px]">
                          {t.pct === undefined ? <span className="text-faint">No sensor</span> : (
                            <div className="flex items-center gap-2">
                              <div className="h-2.5 w-24 rounded-full bg-line-soft overflow-hidden"><div className="h-full rounded-full" style={{ width: `${Math.min(100, t.pct)}%`, background: t.pct < 25 ? '#c8372d' : t.pct < 40 ? '#e8a317' : '#0f7c8c' }} /></div>
                              <span className={clsx('num font-semibold text-[13px]', t.pct < 25 && 'text-red')}>{t.pct}%</span>
                            </div>
                          )}
                        </td>
                        <td className="num text-right">{t.litres !== undefined ? fmtNum(t.litres) : '—'}</td>
                        <td><Sparkline points={t.pts} tank={tank} /></td>
                        <td className="num text-right">{t.events.filter((e) => e.kind === 'refuel').length || '—'}</td>
                        <td className={clsx('num text-right', t.events.some((e) => e.kind === 'drop') && 'text-red font-semibold')}>{t.events.filter((e) => e.kind === 'drop').length || '—'}</td>
                        <td className="text-[12.5px] text-muted whitespace-nowrap">{t.at ? ago(t.at) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="bg-white border border-line rounded-xl">
              <header className="px-5 pt-4 pb-3 flex items-center justify-between gap-3">
                <h2 className="font-cond font-bold text-[19px]">Fuel events</h2>
                <Segmented<'all' | 'refuel' | 'drop'> value={eventKind} onChange={setEventKind} options={[{ value: 'all', label: 'All', count: events.length }, { value: 'refuel', label: 'Refuels', count: refuels.length }, { value: 'drop', label: 'Drops', count: drops.length }]} />
              </header>
              <ul className="divide-y divide-line-soft max-h-[560px] overflow-y-auto">
                {events.filter((e) => eventKind === 'all' || e.kind === eventKind).map((e) => (
                  <li key={e.truckId + e.at + e.kind} className="px-5 py-3 flex items-center gap-3">
                    <Plate>{e.plate}</Plate>
                    <div className="flex-1 min-w-0">
                      <div className="text-[13.5px] font-semibold">{e.kind === 'refuel' ? `Refuelled ${fmtNum(e.litres)} L` : `Lost ${fmtNum(e.litres)} L`}</div>
                      <div className="text-[12px] text-muted">{fmtDateTime(e.at)}, {fmtNum(e.before)} to {fmtNum(e.after)} L</div>
                    </div>
                    {e.kind === 'refuel' ? <Badge tone="green">Refuel</Badge> : <Badge tone="red">Check</Badge>}
                  </li>
                ))}
                {!events.length && <li className="px-5 py-8 text-center text-muted text-[13px]">No refuels or drops in this period.</li>}
              </ul>
            </section>
          </div>
        </>
      )}
    </div>
  )
}
