import { useMemo, useRef, useState, type MutableRefObject } from 'react'
import { useSearchParams } from 'react-router-dom'
import clsx from 'clsx'
import { Download, Printer, Mail, ArrowUp, ArrowDown, Truck, Wallet, Gauge, CalendarClock } from 'lucide-react'
import type { Trip } from '@shared/types'
import { buildFleetReport, renderReportHtml, toUsd } from '@shared/report'
import { useStore, useCompany } from '../lib/store'
import { useFleetLive } from '../lib/live'
import { api } from '../lib/api'
import { Badge, Button, Input, Panel } from '../components/ui'
import { fmtDateTime } from '../lib/format'
import { downloadCsv } from '../lib/csv'
import type { Period, ReportCtx, ReportDef, ReportOutput } from './reports/types'
import { REPORTS } from './reports/defs'

type CsvRef = MutableRefObject<(() => (string | number | undefined)[][]) | null>

const DAY = 86_400_000
type Preset = 'this_month' | 'last_month' | '30' | '90' | 'this_year' | 'custom'
const PRESETS: { value: Preset; label: string }[] = [
  { value: 'this_month', label: 'This month' },
  { value: 'last_month', label: 'Last month' },
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
  { value: 'this_year', label: 'This year' },
  { value: 'custom', label: 'Custom' },
]

const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const fmtD = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

function periodFor(p: Preset, from?: string, to?: string): Period {
  const now = new Date()
  const endToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59)
  let a: Date, b: Date = endToday, label: string
  switch (p) {
    case 'this_month': a = new Date(now.getFullYear(), now.getMonth(), 1); label = now.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }); break
    case 'last_month': a = new Date(now.getFullYear(), now.getMonth() - 1, 1); b = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59); label = a.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }); break
    case 'this_year': a = new Date(now.getFullYear(), 0, 1); label = String(now.getFullYear()); break
    case 'custom': a = from ? new Date(from + 'T00:00:00') : new Date(now.getTime() - 30 * DAY); b = to ? new Date(to + 'T23:59:59') : endToday; label = `${fmtD(a)} to ${fmtD(b)}`; break
    default: a = new Date(now.getTime() - Number(p) * DAY); label = `Last ${p} days`
  }
  return { from: a, to: b, label, days: Math.max(1, (b.getTime() - a.getTime()) / DAY) }
}

const GROUP_ICON = { Operations: Truck, Finance: Wallet, Fleet: Gauge }

function ReportView({ def, ctx, csvRef }: { def: ReportDef; ctx: ReportCtx; csvRef: CsvRef }) {
  const out: ReportOutput = useMemo(() => def.build(ctx), [def, ctx])
  const [sort, setSort] = useState<{ key: string; dir: 'asc' | 'desc' } | null>(out.table.defaultSort ?? null)
  const cols = out.table.columns
  const rows = useMemo(() => {
    if (!sort) return out.table.rows
    const col = cols.find((c) => c.key === sort.key)
    if (!col) return out.table.rows
    const dir = sort.dir === 'asc' ? 1 : -1
    return [...out.table.rows].sort((a, b) => {
      const x = col.value(a), y = col.value(b)
      if (typeof x === 'number' && typeof y === 'number') return (x - y) * dir
      return String(x ?? '').localeCompare(String(y ?? '')) * dir
    })
  }, [out, sort, cols])

  csvRef.current = () => [cols.map((c) => c.label), ...rows.map((r) => cols.map((c) => c.value(r)))]

  return (
    <div className="space-y-5">
      {out.kpis && (
        <Panel>
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-x-6 gap-y-5">
            {out.kpis.map((k) => (
              <div key={k.label} className="min-w-0">
                <div className={clsx('num font-bold text-[27px] leading-none truncate', k.tone === 'red' && 'text-red', k.tone === 'amber' && 'text-amber-deep', k.tone === 'teal' && 'text-teal')}>{k.value}</div>
                <div className="text-[13px] font-semibold mt-1.5">{k.label}</div>
                {k.note && <div className="text-[12px] text-muted mt-0.5 truncate" title={k.note}>{k.note}</div>}
              </div>
            ))}
          </div>
        </Panel>
      )}

      {out.chart && (
        <Panel title={out.chart.title} sub={out.chart.sub} className="break-inside-avoid">
          {out.chart.node}
        </Panel>
      )}

      <Panel flush title={out.table.title ?? 'Details'} actions={<span className="text-[12.5px] text-muted">{rows.length} row{rows.length === 1 ? '' : 's'}</span>}>
        {rows.length === 0 ? (
          <p className="px-5 py-10 text-center text-muted">{out.table.empty}</p>
        ) : (
          <div className="overflow-x-auto max-h-[640px] print:max-h-none">
            <table className="dtable">
              <thead>
                <tr>
                  {cols.map((c) => (
                    <th key={c.key} className={clsx(c.align === 'right' && 'text-right')}>
                      <button
                        className={clsx('inline-flex items-center gap-1 hover:text-ink', sort?.key === c.key && 'text-ink')}
                        onClick={() => setSort((s) => (s?.key === c.key ? { key: c.key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key: c.key, dir: c.align === 'right' ? 'desc' : 'asc' }))}
                      >
                        {c.label}
                        {sort?.key === c.key && (sort.dir === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i}>
                    {cols.map((c) => (
                      <td key={c.key} className={clsx(c.align === 'right' && 'num text-right', c.className)}>
                        {c.render ? c.render(r) : (c.value(r) ?? '—')}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
              {out.table.total && (
                <tfoot>
                  <tr className="bg-[#fafbfc] font-bold">
                    {cols.map((c) => (
                      <td key={c.key} className={clsx('!border-t-2 !border-line', c.align === 'right' && 'num text-right')}>{out.table.total![c.key] ?? ''}</td>
                    ))}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}
      </Panel>
    </div>
  )
}

function DailyReport({ ctx }: { ctx: ReportCtx }) {
  const { config, mode, notify } = useStore()
  const [sending, setSending] = useState(false)
  const html = useMemo(() => renderReportHtml(buildFleetReport(ctx.data, ctx.live, 1)), [ctx])
  const ready = config.email && mode === 'database'

  async function sendNow() {
    setSending(true)
    try {
      const r = await api<{ emailed: string | false; warnings: string[] }>('/api/reports/daily?send=1')
      if (r.emailed) notify(`Report sent to ${r.emailed}`)
      else notify(r.warnings[0] ?? 'Report was not sent', 'error')
    } catch (e: any) {
      notify(e?.message ?? 'Could not send the report', 'error')
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="space-y-5">
      <Panel>
        <div className="flex flex-wrap items-center gap-3">
          <Badge tone={ready ? 'green' : 'amber'} dot>{ready ? 'Scheduled daily, 07:00 EAT' : 'Email not configured'}</Badge>
          <span className="text-[13px] text-muted flex-1 min-w-[200px]">{ready ? 'Recipients: REPORT_TO' : 'Needs a database (Supabase), RESEND_API_KEY and REPORT_TO'}</span>
          <Button icon={<Mail size={15} />} disabled={!ready || sending} onClick={sendNow}>{sending ? 'Sending…' : 'Send now'}</Button>
        </div>
      </Panel>
      <Panel flush title="Today's report">
        <iframe title="Daily fleet report" srcDoc={html} className="w-full h-[78vh] border-0 rounded-b-[10px]" />
      </Panel>
    </div>
  )
}

export default function Reports() {
  const { vehicles, drivers, customers, trips, fuel, jobs, settings } = useStore()
  const company = useCompany()
  const live = useFleetLive()
  const [params, setParams] = useSearchParams()
  const key = params.get('r') ?? 'transit'
  const preset = (params.get('p') as Preset) ?? 'this_month'
  const [from, setFrom] = useState(params.get('from') ?? isoDay(new Date(Date.now() - 30 * DAY)))
  const [to, setTo] = useState(params.get('to') ?? isoDay(new Date()))

  const set = (patch: Record<string, string>) => {
    const p = new URLSearchParams(params)
    for (const [k, v] of Object.entries(patch)) p.set(k, v)
    setParams(p, { replace: true })
  }

  const period = useMemo(() => periodFor(preset, from, to), [preset, from, to])
  const csvRef: CsvRef = useRef(null)

  const ctx: ReportCtx = useMemo(() => {
    const vById = new Map(vehicles.map((v) => [v.id, v.plate]))
    const cById = new Map(customers.map((c) => [c.id, c.name]))
    const dById = new Map(drivers.map((d) => [d.id, d.name]))
    const usd = (a: number, c: string) => toUsd(a, c, company)
    const fuelByTrip = new Map<string, number>()
    for (const f of fuel) if (f.tripId) fuelByTrip.set(f.tripId, (fuelByTrip.get(f.tripId) ?? 0) + usd(f.litres * f.pricePerLitre, f.currency))
    const a = period.from.getTime(), b = period.to.getTime()
    return {
      data: { vehicles, drivers, customers, trips, fuel, jobs, settings },
      company,
      period,
      live: live.positions,
      inPeriod: (iso?: string) => { if (!iso) return false; const t = new Date(iso).getTime(); return t >= a && t <= b },
      plate: (id?: string) => (id ? vById.get(id) ?? '—' : '—'),
      customer: (id: string) => cById.get(id) ?? '—',
      driver: (id: string) => dById.get(id) ?? '—',
      tripCost: (t: Trip) => (fuelByTrip.get(t.id) ?? 0) + t.expenses.reduce((s, e) => s + usd(e.amount, e.currency), 0),
      usd,
    }
  }, [vehicles, drivers, customers, trips, fuel, jobs, settings, company, period, live.positions])

  const def = REPORTS.find((d) => d.key === key)
  const isDaily = key === 'daily'
  const title = isDaily ? 'Daily fleet report' : def?.title ?? 'Report'
  const groups = (['Operations', 'Finance', 'Fleet'] as const).map((g) => ({ g, items: REPORTS.filter((d) => d.group === g) }))

  return (
            <div className="grid lg:grid-cols-[230px_minmax(0,1fr)] gap-6 print-flow">
              <nav className="no-print lg:sticky lg:top-0 self-start" aria-label="Reports">
                <h1 className="font-cond font-bold text-[26px] leading-none mb-4">Reports</h1>
                <div className="bg-white border border-line rounded-[10px] p-2">
                  {groups.map(({ g, items }) => {
                    const Icon = GROUP_ICON[g]
                    return (
                      <div key={g} className="mb-2 last:mb-0">
                        <div className="flex items-center gap-1.5 px-2.5 pt-2 pb-1 text-[12px] font-semibold text-faint"><Icon size={13} />{g}</div>
                        {items.map((d) => (
                          <button key={d.key} onClick={() => set({ r: d.key })} className={clsx('w-full text-left px-2.5 h-8 rounded-md text-[13.5px] font-medium', key === d.key ? 'bg-ink text-white' : 'hover:bg-paper')}>
                            {d.title}
                          </button>
                        ))}
                      </div>
                    )
                  })}
                  <div className="border-t border-line-soft mt-2 pt-2">
                    <div className="flex items-center gap-1.5 px-2.5 pb-1 text-[12px] font-semibold text-faint"><CalendarClock size={13} />Scheduled</div>
                    <button onClick={() => set({ r: 'daily' })} className={clsx('w-full text-left px-2.5 h-8 rounded-md text-[13.5px] font-medium', isDaily ? 'bg-ink text-white' : 'hover:bg-paper')}>Daily fleet report</button>
                  </div>
                </div>
              </nav>

              <div className="min-w-0">
                <div className="hidden print:flex items-end justify-between border-b-4 border-ink pb-3 mb-5">
                  <div>
                    <div className="font-cond font-bold text-[22px] leading-tight">{company.name}</div>
                    <div className="font-cond font-semibold text-[18px]">{title}</div>
                  </div>
                  <div className="text-right text-[12px] text-muted">
                    {def?.usesPeriod && <div className="text-ink font-semibold">{period.label}</div>}
                    <div>Printed {fmtDateTime(new Date().toISOString())}</div>
                  </div>
                </div>

                <div className="flex flex-wrap items-end justify-between gap-3 mb-5 no-print">
                  <div className="min-w-0">
                    <h2 className="font-cond font-bold text-[24px] leading-none">{title}</h2>
                    <p className="text-muted text-[13.5px] mt-1.5">{isDaily ? 'Emailed every morning to management' : def?.sub}{def?.usesPeriod ? <>, <b className="text-ink font-semibold">{period.label}</b></> : null}</p>
                  </div>
                  {!isDaily && (
                    <div className="flex gap-2">
                      <Button icon={<Printer size={15} />} onClick={() => window.print()}>Print / PDF</Button>
                      <Button icon={<Download size={15} />} onClick={() => downloadCsv(`${def!.key}-${isoDay(new Date())}.csv`, csvRef.current?.() ?? [])}>Export CSV</Button>
                    </div>
                  )}
                </div>

                {def?.usesPeriod && (
                  <div className="flex flex-wrap items-center gap-2 mb-5 no-print">
                    <div className="inline-flex flex-wrap bg-white border border-line rounded-md p-0.5 gap-0.5" role="tablist" aria-label="Period">
                      {PRESETS.map((p) => (
                        <button key={p.value} role="tab" aria-selected={preset === p.value} onClick={() => set({ p: p.value })} className={clsx('h-7 px-2.5 rounded-[5px] text-[13px] font-semibold', preset === p.value ? 'bg-ink text-white' : 'text-muted hover:text-ink')}>
                          {p.label}
                        </button>
                      ))}
                    </div>
                    {preset === 'custom' && (
                      <div className="flex items-center gap-2">
                        <Input type="date" value={from} max={to} onChange={(e) => { setFrom(e.target.value); set({ from: e.target.value }) }} className="!h-9 !w-40" aria-label="From" />
                        <span className="text-muted">to</span>
                        <Input type="date" value={to} min={from} onChange={(e) => { setTo(e.target.value); set({ to: e.target.value }) }} className="!h-9 !w-40" aria-label="To" />
                      </div>
                    )}
                  </div>
                )}

                {isDaily ? <DailyReport ctx={ctx} /> : def ? <ReportView key={def.key} def={def} ctx={ctx} csvRef={csvRef} /> : <p className="text-muted">This report does not exist.</p>}
              </div>
            </div>
  )
}
