import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import clsx from 'clsx'
import { Download, Route as RouteIcon } from 'lucide-react'
import type { AlertKind, AlertSeverity } from '@shared/types'
import { useFleetLive } from '../lib/live'
import { useAlerts, truckForAlert } from '../lib/telemetry'
import { ALERT_KINDS, ALERT_META, SEVERITY, alertDetails, alertPlace, eatDate } from '../lib/alertMeta'
import { eatDayStart } from '../lib/sim'
import { downloadCsv } from '../lib/csv'
import { ago } from '../lib/format'
import { Button, PageHeader, Plate, Segmented, SearchBox } from '../components/ui'

type Period = 'today' | 'yesterday' | '7d' | '30d'
const DAY = 86_400_000

export const ALERTS_SEEN_KEY = 'fl_alerts_seen'

function range(p: Period): [number, number | undefined] {
  const today = eatDayStart(Date.now())
  switch (p) {
    case 'today': return [today, undefined]
    case 'yesterday': return [today - DAY, today]
    case '7d': return [today - 6 * DAY, undefined]
    case '30d': return [today - 29 * DAY, undefined]
  }
}

const time = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
const date = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })

export default function Alerts() {
  const [params, setParams] = useSearchParams()
  const period = (params.get('p') as Period) || 'today'
  const kind = (params.get('k') as AlertKind | null) ?? null
  const [sev, setSev] = useState<'all' | AlertSeverity>('all')
  const [q, setQ] = useState('')
  const [limit, setLimit] = useState(150)
  const live = useFleetLive()
  const [from, to] = range(period)
  const alerts = useAlerts(from, to)
  const all = alerts.data ?? []

  // Opening this page marks alerts as seen (clears the sidebar count)
  useEffect(() => { localStorage.setItem(ALERTS_SEEN_KEY, new Date().toISOString()); window.dispatchEvent(new Event('alerts-seen')) }, [alerts.data])

  const set = (k: string, v: string | null) => {
    const next = new URLSearchParams(params)
    if (v) next.set(k, v)
    else next.delete(k)
    setParams(next, { replace: true })
  }

  const counts = useMemo(() => {
    const c: Partial<Record<AlertKind, number>> = {}
    for (const a of all) c[a.kind] = (c[a.kind] ?? 0) + 1
    return c
  }, [all])

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase()
    return all
      .filter((a) => !kind || a.kind === kind)
      .filter((a) => sev === 'all' || a.severity === sev)
      .filter((a) => !term || `${a.plate} ${a.driverName ?? ''} ${a.name} ${alertPlace(a)}`.toLowerCase().includes(term))
  }, [all, kind, sev, q])

  const high = all.filter((a) => a.severity === 'high').length

  function exportCsv() {
    downloadCsv(`alerts-${period}.csv`, [
      ['Date', 'Time', 'Severity', 'Alert', 'Truck', 'Driver', 'Details', 'Location'],
      ...rows.map((a) => [date(a.startedAt), time(a.startedAt), SEVERITY[a.severity].label, a.name, a.plate, a.driverName, alertDetails(a), alertPlace(a)]),
    ])
  }

  return (
    <div>
      <PageHeader
        title="Alerts"
        sub={
          <>
            {alerts.source === 'frotcom' ? 'Frotcom alarms' : 'Simulated alarms'}, updated {ago(alerts.fetchedAt)}
            {alerts.error && <span className="text-red font-semibold ml-2">{alerts.error}</span>}
          </>
        }
        actions={<Button onClick={exportCsv} icon={<Download size={15} />} disabled={!rows.length}>Export CSV</Button>}
      />

      <div className="flex flex-wrap items-center gap-3 mb-4">
        <Segmented<Period>
          value={period}
          onChange={(v) => set('p', v === 'today' ? null : v)}
          options={[
            { value: 'today', label: 'Today' },
            { value: 'yesterday', label: 'Yesterday' },
            { value: '7d', label: '7 days' },
            { value: '30d', label: '30 days' },
          ]}
        />
        <span className="text-[13px] text-muted">
          <b className="text-ink num">{all.length}</b> alerts, <b className="text-red num">{high}</b> high priority
        </span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-9 gap-2.5 mb-5">
        {ALERT_KINDS.filter((k) => k.kind !== 'other' || counts.other).filter((k) => k.kind !== 'safety' || counts.safety).map((k) => {
          const n = counts[k.kind] ?? 0
          const on = kind === k.kind
          return (
            <button
              key={k.kind}
              onClick={() => set('k', on ? null : k.kind)}
              className={clsx('text-left rounded-lg border px-3 py-2.5 transition-colors', on ? 'bg-ink border-ink text-white' : 'bg-white border-line hover:border-ink/30')}
            >
              <div className="flex items-center justify-between">
                <k.icon size={16} className={on ? 'text-amber' : n ? 'text-ink' : 'text-faint'} />
                <span className={clsx('num font-bold text-[20px] leading-none', !on && !n && 'text-faint')}>{n}</span>
              </div>
              <div className={clsx('text-[12.5px] font-semibold mt-1.5 truncate', on ? 'text-white' : n ? 'text-ink' : 'text-faint')}>{k.label}</div>
            </button>
          )
        })}
      </div>

      <section className="bg-white border border-line rounded-[10px]">
        <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-line-soft">
          <SearchBox value={q} onChange={setQ} placeholder="Truck, driver or place" />
          <Segmented<'all' | AlertSeverity>
            value={sev}
            onChange={setSev}
            options={[
              { value: 'all', label: 'All' },
              { value: 'high', label: 'High' },
              { value: 'medium', label: 'Medium' },
              { value: 'low', label: 'Low' },
            ]}
          />
          {kind && (
            <button onClick={() => set('k', null)} className="text-[13px] font-semibold text-teal hover:underline">
              Showing {ALERT_META[kind].label.toLowerCase()} only, show all
            </button>
          )}
          <span className="ml-auto text-[12.5px] text-muted num">{rows.length} shown</span>
        </div>

        {alerts.loading && !alerts.data ? (
          <p className="p-8 text-center text-muted text-[13.5px]">Loading alerts…</p>
        ) : rows.length === 0 ? (
          <p className="p-10 text-center text-muted text-[13.5px]">No alerts for this period.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="dtable">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Alert</th>
                  <th>Truck</th>
                  <th>Driver</th>
                  <th>Details</th>
                  <th>Location</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, limit).map((a) => {
                  const M = ALERT_META[a.kind]
                  const truck = truckForAlert(live.rows, a)
                  return (
                    <tr key={a.id}>
                      <td className="whitespace-nowrap">
                        <div className="num font-semibold">{time(a.startedAt)}</div>
                        <div className="text-[12px] text-muted">{date(a.startedAt)}</div>
                      </td>
                      <td>
                        <div className="flex items-center gap-2.5 min-w-[200px]">
                          <span className="relative shrink-0">
                            <M.icon size={17} className="text-ink" />
                            <span className={clsx('absolute -right-1 -top-1 w-2 h-2 rounded-full ring-2 ring-white', SEVERITY[a.severity].dot)} title={`${SEVERITY[a.severity].label} priority`} />
                          </span>
                          <span className="font-semibold text-[13.5px]">{a.name}</span>
                        </div>
                      </td>
                      <td>{a.plate ? <Plate>{truck?.truck.plate ?? a.plate}</Plate> : '—'}</td>
                      <td className="whitespace-nowrap">{a.driverName ?? <span className="text-faint">Unknown</span>}</td>
                      <td className="text-[13px] text-muted min-w-[200px]">{alertDetails(a) || '—'}</td>
                      <td className="text-[13px] min-w-[150px]">{alertPlace(a)}</td>
                      <td className="text-right">
                        {truck && (
                          <Link
                            to={`/history?truck=${truck.truck.id}&date=${eatDate(a.startedAt)}&at=${encodeURIComponent(a.startedAt)}`}
                            className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-teal hover:underline whitespace-nowrap"
                          >
                            <RouteIcon size={14} /> Route
                          </Link>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {rows.length > limit && (
              <div className="p-3 text-center border-t border-line-soft">
                <Button size="sm" onClick={() => setLimit((l) => l + 300)}>Show {Math.min(300, rows.length - limit)} more</Button>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  )
}
