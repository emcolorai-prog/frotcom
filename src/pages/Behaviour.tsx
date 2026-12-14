import { useMemo, useState } from 'react'
import clsx from 'clsx'
import { Download, ArrowDown, ArrowUp } from 'lucide-react'
import type { DrivingScore } from '@shared/types'
import { useDriving } from '../lib/telemetry'
import { eatDayStart } from '../lib/sim'
import { downloadCsv } from '../lib/csv'
import { fmtNum } from '../lib/format'
import { Button, PageHeader, Plate, Segmented } from '../components/ui'

type Period = '7d' | '30d' | 'month'
type By = 'driver' | 'vehicle'
const DAY = 86_400_000

function band(score: number) {
  if (score >= 80) return { label: 'Good', bar: '#0f7c8c', text: 'text-teal', chip: 'bg-teal-soft text-teal' }
  if (score >= 60) return { label: 'Fair', bar: '#e8a317', text: 'text-amber-deep', chip: 'bg-amber-soft text-amber-deep' }
  return { label: 'Poor', bar: '#c8372d', text: 'text-red', chip: 'bg-red-soft text-red' }
}

const COLS: { key: keyof DrivingScore | 'per100'; label: string; fmt: (r: DrivingScore) => string; alert?: (r: DrivingScore) => boolean }[] = [
  { key: 'mileageKm', label: 'Distance', fmt: (r) => `${fmtNum(r.mileageKm)} km` },
  { key: 'drivingHours', label: 'Driving', fmt: (r) => `${fmtNum(r.drivingHours)} h` },
  { key: 'speeding', label: 'Speeding', fmt: (r) => fmtNum(r.speeding), alert: (r) => r.speeding / Math.max(1, r.mileageKm / 1000) > 6 },
  { key: 'harshBraking', label: 'Harsh braking', fmt: (r) => fmtNum(r.harshBraking) },
  { key: 'harshAccel', label: 'Harsh accel.', fmt: (r) => fmtNum(r.harshAccel) },
  { key: 'idling', label: 'Idling events', fmt: (r) => fmtNum(r.idling) },
  { key: 'idlePct', label: 'Idle time', fmt: (r) => (r.idlePct !== undefined ? `${fmtNum(r.idlePct, 1)}%` : '—') },
  { key: 'maxSpeed', label: 'Top speed', fmt: (r) => (r.maxSpeed ? `${r.maxSpeed} km/h` : '—'), alert: (r) => (r.maxSpeed ?? 0) > 95 },
  { key: 'avgConsumption', label: 'L/100 km', fmt: (r) => (r.avgConsumption ? fmtNum(r.avgConsumption, 1) : '—') },
]

export default function Behaviour() {
  const [period, setPeriod] = useState<Period>('30d')
  const [by, setBy] = useState<By>('driver')
  const [sort, setSort] = useState<{ key: keyof DrivingScore; dir: 1 | -1 }>({ key: 'score', dir: -1 })

  const { from, to } = useMemo(() => {
    const today = eatDayStart(Date.now())
    const end = today + DAY
    if (period === '7d') return { from: today - 6 * DAY, to: end }
    if (period === '30d') return { from: today - 29 * DAY, to: end }
    const d = new Date(Date.now() + 3 * 3_600_000)
    return { from: Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - 3 * 3_600_000, to: end }
  }, [period, Math.floor(Date.now() / (10 * 60_000))])

  const res = useDriving(from, to, by)
  const rows = res.data ?? []
  const name = (r: DrivingScore) => (by === 'driver' ? r.driverName ?? 'Unknown driver' : r.plate ?? r.key)

  const sorted = useMemo(() => [...rows].sort((a, b) => {
    const av = a[sort.key] ?? 0
    const bv = b[sort.key] ?? 0
    return (typeof av === 'string' ? String(av).localeCompare(String(bv)) : (av as number) - (bv as number)) * sort.dir
  }), [rows, sort])

  const km = rows.reduce((s, r) => s + r.mileageKm, 0)
  const fleetScore = km ? Math.round(rows.reduce((s, r) => s + r.score * r.mileageKm, 0) / km) : 0
  const ranked = [...rows].sort((a, b) => b.score - a.score)
  const coaching = rows.filter((r) => r.score < 60).length
  const speeding = rows.reduce((s, r) => s + r.speeding, 0)

  const head = (key: keyof DrivingScore, label: string, right = true) => (
    <th className={right ? 'text-right' : ''}>
      <button onClick={() => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : -1 }))} className="inline-flex items-center gap-1 hover:text-ink">
        {label}
        {sort.key === key && (sort.dir === 1 ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
      </button>
    </th>
  )

  function exportCsv() {
    downloadCsv(`driver-behaviour-${period}.csv`, [
      [by === 'driver' ? 'Driver' : 'Truck', by === 'driver' ? 'Truck' : 'Driver', 'Score', ...COLS.map((c) => c.label)],
      ...sorted.map((r) => [name(r), by === 'driver' ? r.plate : r.driverName, r.score, ...COLS.map((c) => c.fmt(r))]),
    ])
  }

  return (
    <div>
      <PageHeader
        title="Driver behaviour"
        sub={<>{res.source === 'frotcom' ? 'Frotcom eco-driving' : 'Simulated eco-driving data'}{res.error && <span className="text-red font-semibold ml-2">{res.error}</span>}</>}
        actions={<Button onClick={exportCsv} icon={<Download size={15} />} disabled={!rows.length}>Export CSV</Button>}
      />

      <div className="flex flex-wrap items-center gap-3 mb-5">
        <Segmented<Period> value={period} onChange={setPeriod} options={[{ value: '7d', label: '7 days' }, { value: '30d', label: '30 days' }, { value: 'month', label: 'This month' }]} />
        <Segmented<By> value={by} onChange={setBy} options={[{ value: 'driver', label: 'By driver' }, { value: 'vehicle', label: 'By truck' }]} />
      </div>

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4 mb-5">
        <div className="bg-white border border-line rounded-xl px-5 py-4">
          <div className={clsx('num font-bold text-[30px] leading-none', band(fleetScore).text)}>{fleetScore || '—'}</div>
          <div className="text-[13px] font-semibold mt-1.5">Fleet score</div>
          <div className="text-[12px] text-muted">out of 100, weighted by distance</div>
        </div>
        <div className="bg-white border border-line rounded-xl px-5 py-4">
          <div className="font-cond font-bold text-[21px] leading-tight truncate">{ranked[0] ? name(ranked[0]) : '—'}</div>
          <div className="text-[13px] font-semibold mt-1.5">Best {by === 'driver' ? 'driver' : 'truck'}</div>
          <div className="text-[12px] text-muted">{ranked[0] ? `Score ${ranked[0].score}` : ''}</div>
        </div>
        <div className="bg-white border border-line rounded-xl px-5 py-4">
          <div className={clsx('num font-bold text-[30px] leading-none', coaching && 'text-red')}>{coaching}</div>
          <div className="text-[13px] font-semibold mt-1.5">Need coaching</div>
          <div className="text-[12px] text-muted">score under 60</div>
        </div>
        <div className="bg-white border border-line rounded-xl px-5 py-4">
          <div className="num font-bold text-[30px] leading-none">{fmtNum(speeding)}</div>
          <div className="text-[13px] font-semibold mt-1.5">Speeding events</div>
          <div className="text-[12px] text-muted">{fmtNum(km)} km driven</div>
        </div>
      </div>

      <div className="grid xl:grid-cols-[420px_1fr] gap-5 items-start">
        <section className="bg-white border border-line rounded-xl">
          <header className="px-5 pt-4 pb-2">
            <h2 className="font-cond font-bold text-[19px]">Ranking</h2>
            <div className="flex gap-4 text-[12px] text-muted mt-1">
              {[90, 70, 40].map((s) => <span key={s} className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: band(s).bar }} />{band(s).label} {s === 90 ? '80+' : s === 70 ? '60 to 79' : 'under 60'}</span>)}
            </div>
          </header>
          {res.loading && !res.data ? <p className="p-6 text-muted text-[13px]">Loading…</p> : (
            <ol className="px-5 pb-5 pt-2 space-y-2">
              {ranked.map((r, i) => {
                const b = band(r.score)
                return (
                  <li key={r.key} className="grid grid-cols-[22px_1fr] items-center gap-2" title={`${name(r)}: ${r.score} (${b.label})`}>
                    <span className="num text-[12px] text-faint text-right">{i + 1}</span>
                    <div>
                      <div className="flex justify-between text-[13px]"><span className="font-semibold truncate pr-2">{name(r)}</span><span className={clsx('num font-bold', b.text)}>{r.score}</span></div>
                      <div className="h-2 rounded-full bg-line-soft mt-1"><div className="h-2 rounded-full" style={{ width: `${r.score}%`, background: b.bar }} /></div>
                    </div>
                  </li>
                )
              })}
              {!ranked.length && <li className="text-muted text-[13px]">No driving in this period.</li>}
            </ol>
          )}
        </section>

        <section className="bg-white border border-line rounded-xl min-w-0">
          <header className="px-5 pt-4 pb-3"><h2 className="font-cond font-bold text-[19px]">Details</h2></header>
          <div className="overflow-x-auto">
            <table className="dtable">
              <thead>
                <tr>
                  <th>{by === 'driver' ? 'Driver' : 'Truck'}</th>
                  {head('score', 'Score')}
                  {COLS.map((c) => <th key={c.key as string} className="text-right"><button onClick={() => setSort((s) => ({ key: c.key as keyof DrivingScore, dir: s.key === c.key ? (s.dir === 1 ? -1 : 1) : -1 }))} className="inline-flex items-center gap-1 hover:text-ink">{c.label}{sort.key === c.key && (sort.dir === 1 ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}</button></th>)}
                </tr>
              </thead>
              <tbody>
                {sorted.map((r) => {
                  const b = band(r.score)
                  return (
                    <tr key={r.key}>
                      <td className="whitespace-nowrap">
                        {by === 'driver' ? (
                          <div><div className="font-semibold">{name(r)}</div>{r.plate && <div className="text-[12px] text-muted">{r.plate}</div>}</div>
                        ) : (
                          <div className="flex items-center gap-2"><Plate>{name(r)}</Plate><span className="text-[12px] text-muted">{r.driverName}</span></div>
                        )}
                      </td>
                      <td className="text-right"><span className={clsx('inline-flex items-center gap-1.5 h-[22px] px-2 rounded-full text-[12px] font-bold num', b.chip)}>{r.score} <span className="font-semibold">{b.label}</span></span></td>
                      {COLS.map((c) => <td key={c.key as string} className={clsx('num text-right whitespace-nowrap', c.alert?.(r) && 'text-red font-semibold')}>{c.fmt(r)}</td>)}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  )
}
