import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import clsx from 'clsx'
import { Download, RefreshCw } from 'lucide-react'
import { useFleetLive, type TruckLive } from '../lib/live'
import { useStore } from '../lib/store'
import { describePosition } from '../lib/geo'
import { downloadCsv } from '../lib/csv'
import { ago, fmtDateTime, fmtNum } from '../lib/format'
import { Badge, Button, PageHeader, Plate, Segmented, type Tone } from '../components/ui'

type Bucket = 'ok' | 'late' | 'silent' | 'never'
const BUCKET: Record<Bucket, { label: string; tone: Tone; note: string }> = {
  ok: { label: 'Reporting', tone: 'green', note: 'last hour' },
  late: { label: 'Late', tone: 'amber', note: '1 to 24 hours' },
  silent: { label: 'Not reporting', tone: 'red', note: 'over 24 hours' },
  never: { label: 'No GPS data', tone: 'neutral', note: 'never reported' },
}

function bucketOf(r: TruckLive): Bucket {
  if (!r.pos || !Number.isFinite(r.pos.lat) || new Date(r.pos.lastSeen).getTime() <= 0) return 'never'
  const h = (Date.now() - new Date(r.pos.lastSeen).getTime()) / 3_600_000
  return h <= 1 ? 'ok' : h <= 24 ? 'late' : 'silent'
}

export default function NonReporting() {
  const live = useFleetLive()
  const drivers = useStore((s) => s.drivers)
  const [filter, setFilter] = useState<'problems' | Bucket | 'all'>('problems')

  const rows = useMemo(() => live.rows
    .map((r) => ({ r, b: bucketOf(r), t: r.pos ? new Date(r.pos.lastSeen).getTime() : 0 }))
    .sort((a, b) => a.t - b.t), [live.rows])

  const count = (b: Bucket) => rows.filter((x) => x.b === b).length
  const shown = rows.filter((x) => filter === 'all' || (filter === 'problems' ? x.b !== 'ok' : x.b === filter))
  const driver = (r: TruckLive) => r.pos?.driverName ?? drivers.find((d) => d.id === (r.trip?.driverId ?? r.truck.driverId))?.name

  function exportCsv() {
    downloadCsv('gps-reporting.csv', [
      ['Truck', 'Status', 'Last report', 'Last position', 'Driver', 'Trip'],
      ...shown.map(({ r, b }) => [r.truck.plate, BUCKET[b].label, r.pos ? fmtDateTime(r.pos.lastSeen) : '', r.pos ? r.pos.address ?? describePosition(r.pos.lat, r.pos.lng) : '', driver(r), r.trip?.ticketNo]),
    ])
  }

  return (
    <div>
      <PageHeader
        title="Non-reporting trucks"
        sub={<>{live.source === 'frotcom' ? 'Frotcom' : 'Simulated GPS'}, checked {ago(live.fetchedAt)}</>}
        actions={
          <>
            <Button onClick={() => live.refresh()} icon={<RefreshCw size={15} className={live.loading ? 'animate-spin' : ''} />}>Refresh</Button>
            <Button onClick={exportCsv} icon={<Download size={15} />}>Export CSV</Button>
          </>
        }
      />

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4 mb-5">
        {(Object.keys(BUCKET) as Bucket[]).map((b) => (
          <button key={b} onClick={() => setFilter(b)} className={clsx('text-left bg-white border rounded-xl px-5 py-4 hover:border-ink/30', filter === b ? 'border-ink ring-1 ring-ink' : 'border-line')}>
            <div className={clsx('num font-bold text-[30px] leading-none', b === 'silent' && count(b) && 'text-red', b === 'late' && count(b) && 'text-amber-deep', b === 'ok' && 'text-teal')}>{count(b)}</div>
            <div className="text-[13px] font-semibold mt-1.5">{BUCKET[b].label}</div>
            <div className="text-[12px] text-muted">{BUCKET[b].note}</div>
          </button>
        ))}
      </div>

      <section className="bg-white border border-line rounded-xl">
        <div className="px-4 py-3 border-b border-line-soft">
          <Segmented<'problems' | Bucket | 'all'>
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'problems', label: 'Needs checking', count: rows.length - count('ok') },
              { value: 'all', label: 'All trucks', count: rows.length },
            ]}
          />
        </div>
        {shown.length === 0 ? (
          <p className="p-10 text-center text-muted text-[13.5px]">Every truck reported in the last hour.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="dtable">
              <thead><tr><th>Truck</th><th>Status</th><th>Last report</th><th>Last known position</th><th>Driver</th><th>Trip</th><th className="text-right">Odometer</th></tr></thead>
              <tbody>
                {shown.map(({ r, b }) => (
                  <tr key={r.truck.id}>
                    <td><Link to={`/tracking?truck=${r.truck.id}`}><Plate>{r.truck.plate}</Plate></Link></td>
                    <td><Badge tone={BUCKET[b].tone} dot>{BUCKET[b].label}</Badge></td>
                    <td className="whitespace-nowrap">{r.pos && b !== 'never' ? <><div className="font-semibold">{ago(r.pos.lastSeen)}</div><div className="text-[12px] text-muted">{fmtDateTime(r.pos.lastSeen)}</div></> : '—'}</td>
                    <td className="text-[13px]">{r.pos && Number.isFinite(r.pos.lat) ? r.pos.address ?? describePosition(r.pos.lat, r.pos.lng) : '—'}</td>
                    <td className="whitespace-nowrap">{driver(r) ?? <span className="text-faint">—</span>}</td>
                    <td>{r.trip ? <Link to={`/trips?open=${r.trip.id}`} className="font-semibold hover:underline">{r.trip.ticketNo}</Link> : <span className="text-faint">—</span>}</td>
                    <td className="num text-right">{r.pos?.odometerKm ? `${fmtNum(r.pos.odometerKm)} km` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
