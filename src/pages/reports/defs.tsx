import type { ExpenseCategory, Trip, JobType } from '@shared/types'
import { ACTIVE_STAGES, STAGES } from '@shared/stages'
import { daysBetween, daysUntil, normalizePlate } from '@shared/util'
import { PACE_LABEL, daysInStage, paceOf, statusText } from '@shared/status'
import { Badge, Plate, StageBadge } from '../../components/ui'
import { Bars, RankBars } from '../../components/Charts'
import { ago, durationDays, fmtDate, fmtNum, fmtUsd } from '../../lib/format'
import { monthlyRevenue } from '../../lib/analytics'
import type { ReportCtx, ReportDef, ReportOutput } from './types'

const DAY = 86_400_000

/** Lets TypeScript infer the row type of a report's table from its rows. */
const report = <R,>(o: ReportOutput<R>): ReportOutput<R> => o
const round1 = (n: number) => Math.round(n * 10) / 10
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0)
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)

function closedIn(ctx: ReportCtx) {
  return ctx.data.trips.filter((t) => t.stage === 'completed' && ctx.inPeriod(t.closedAt))
}

const tripDays = (t: Trip) => daysBetween(t.dispatchedAt ?? t.createdAt, t.closedAt ?? new Date())

function monthsOf(ctx: ReportCtx) {
  const out: { key: string; label: string }[] = []
  const d = new Date(ctx.period.from.getFullYear(), ctx.period.from.getMonth(), 1)
  while (d <= ctx.period.to && out.length < 24) {
    out.push({ key: `${d.getFullYear()}-${d.getMonth()}`, label: d.toLocaleDateString('en-GB', { month: 'short', year: out.length && d.getMonth() === 0 ? '2-digit' : undefined }) })
    d.setMonth(d.getMonth() + 1)
  }
  return out
}
const monthKey = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${d.getMonth()}` }

/** Overlap in days between [a0, a1] and the report period (capped at now). */
function overlapDays(ctx: ReportCtx, a0: Date, a1: Date) {
  const end = Math.min(ctx.period.to.getTime(), Date.now())
  return Math.max(0, (Math.min(a1.getTime(), end) - Math.max(a0.getTime(), ctx.period.from.getTime())) / DAY)
}

function mergedOverlap(ctx: ReportCtx, ranges: [Date, Date][]) {
  const sorted = ranges.map(([a, b]) => [a.getTime(), b.getTime()]).sort((x, y) => x[0] - y[0])
  const merged: number[][] = []
  for (const r of sorted) {
    const last = merged[merged.length - 1]
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1])
    else merged.push([...r])
  }
  return merged.reduce((s, [a, b]) => s + overlapDays(ctx, new Date(a), new Date(b)), 0)
}

const PaceBadge = ({ t }: { t: Trip }) => {
  const p = paceOf(t)
  if (!p) return <span className="text-faint">—</span>
  return <Badge tone={p === 'overdue' ? 'red' : p === 'watch' ? 'amber' : 'green'}>{PACE_LABEL[p]}</Badge>
}

// ── Operations ─────────────────────────────────────────────────

const transit: ReportDef = {
  key: 'transit',
  group: 'Operations',
  title: 'Transit report',
  sub: 'Every truck on a trip right now, longest on the road first',
  usesPeriod: false,
  build(ctx) {
    const livePlate = new Map(ctx.live.map((p) => [normalizePlate(p.plate), p]))
    const rows = ctx.data.trips.filter((t) => ACTIVE_STAGES.includes(t.stage)).sort((a, b) => tripDays(b) - tripDays(a))
    const pace = (k: string) => rows.filter((t) => paceOf(t) === k).length
    const byStage = STAGES.filter((s) => ACTIVE_STAGES.includes(s.key)).map((s) => ({ label: s.label, value: rows.filter((t) => t.stage === s.key).length }))
    return report({
      kpis: [
        { label: 'Trucks on trips', value: rows.length },
        { label: 'On track', value: pace('on_track'), tone: 'teal' },
        { label: 'Watch', value: pace('watch'), tone: pace('watch') ? 'amber' : undefined, note: 'over 85% of planned days' },
        { label: 'Overdue', value: pace('overdue'), tone: pace('overdue') ? 'red' : undefined, note: 'past planned days' },
        { label: 'At a border', value: rows.filter((t) => t.stage === 'border').length },
      ],
      chart: { title: 'Trucks by stage', node: <RankBars data={byStage} unit="n" name="Trucks" /> },
      table: {
        empty: 'No trucks are on a trip.',
        rows,
        columns: [
          { key: 'ticket', label: 'Ticket', value: (t) => t.ticketNo, className: 'font-semibold whitespace-nowrap' },
          { key: 'truck', label: 'Truck', value: (t) => ctx.plate(t.truckId), render: (t) => <Plate>{ctx.plate(t.truckId)}</Plate> },
          { key: 'driver', label: 'Driver', value: (t) => ctx.driver(t.driverId), className: 'whitespace-nowrap' },
          { key: 'customer', label: 'Customer', value: (t) => ctx.customer(t.customerId), className: 'max-w-[190px] truncate' },
          { key: 'status', label: 'Status', value: (t) => statusText(t), render: (t) => <StageBadge trip={t} /> },
          { key: 'day', label: 'Trip day', align: 'right', value: (t) => Math.max(1, Math.ceil(tripDays(t))), render: (t) => <span>{Math.max(1, Math.ceil(tripDays(t)))}<span className="text-faint">/{t.plannedDays}</span></span> },
          { key: 'pace', label: 'Pace', value: (t) => { const p = paceOf(t); return p ? PACE_LABEL[p] : '' }, render: (t) => <PaceBadge t={t} /> },
          { key: 'instage', label: 'In stage', align: 'right', value: (t) => round1(daysInStage(t)), render: (t) => durationDays(daysInStage(t)) },
          { key: 'gps', label: 'Last GPS', value: (t) => livePlate.get(normalizePlate(ctx.plate(t.truckId)))?.lastSeen?.slice(0, 16), render: (t) => { const p = livePlate.get(normalizePlate(ctx.plate(t.truckId))); return <span className="text-muted whitespace-nowrap">{p ? ago(p.lastSeen) : '—'}</span> } },
        ],
      },
    })
  },
}

const borders: ReportDef = {
  key: 'borders',
  group: 'Operations',
  title: 'Border times',
  sub: 'Hours from arriving at a border to the next status update',
  usesPeriod: true,
  build(ctx) {
    type Row = { ticket: string; truck: string; border: string; arrived: string; cleared?: string; hours: number }
    const rows: Row[] = []
    for (const t of ctx.data.trips) {
      t.history.forEach((h, i) => {
        if (h.stage !== 'border' || !ctx.inPeriod(h.at)) return
        const next = t.history[i + 1]?.at
        if (!next && ['completed', 'cancelled'].includes(t.stage)) return
        const border = h.place?.includes('Kasumbalesa') ? 'Kasumbalesa' : h.place?.includes('Tunduma') || h.place?.includes('Nakonde') ? 'Tunduma / Nakonde' : h.place ?? 'Border'
        rows.push({ ticket: t.ticketNo, truck: ctx.plate(t.truckId), border, arrived: h.at, cleared: next, hours: daysBetween(h.at, next ?? new Date()) * 24 })
      })
    }
    rows.sort((a, b) => b.hours - a.hours)
    const names = [...new Set(rows.map((r) => r.border))].sort()
    const avgFor = (b: string) => avg(rows.filter((r) => r.border === b).map((r) => r.hours))
    const months = monthsOf(ctx)
    const chart =
      months.length >= 3
        ? <Bars data={months.map((m) => Object.fromEntries([['label', m.label], ...names.map((b) => [b, round1(avg(rows.filter((r) => r.border === b && monthKey(r.arrived) === m.key).map((r) => r.hours)))])]))} series={names.map((b) => ({ key: b, name: b }))} unit="h" />
        : <RankBars data={names.map((b) => ({ label: b, value: round1(avgFor(b)) }))} unit="h" name="Average wait" />
    return report({
      kpis: [
        { label: 'Crossings', value: rows.length },
        { label: 'Average at Tunduma', value: rows.some((r) => r.border.startsWith('Tunduma')) ? `${fmtNum(avgFor('Tunduma / Nakonde'), 1)} h` : '—' },
        { label: 'Average at Kasumbalesa', value: rows.some((r) => r.border === 'Kasumbalesa') ? `${fmtNum(avgFor('Kasumbalesa'), 1)} h` : '—' },
        { label: 'Over 48 hours', value: rows.filter((r) => r.hours > 48).length, tone: rows.some((r) => r.hours > 48) ? 'red' : undefined },
        { label: 'Waiting now', value: rows.filter((r) => !r.cleared).length, tone: rows.some((r) => !r.cleared) ? 'amber' : undefined },
      ],
      chart: { title: months.length >= 3 ? 'Average wait by month' : 'Average wait by border', node: chart },
      table: {
        empty: 'No border crossings in this period.',
        rows,
        columns: [
          { key: 'ticket', label: 'Ticket', value: (r) => r.ticket, className: 'font-semibold' },
          { key: 'truck', label: 'Truck', value: (r) => r.truck, render: (r) => <Plate>{r.truck}</Plate> },
          { key: 'border', label: 'Border', value: (r) => r.border },
          { key: 'arrived', label: 'Arrived', value: (r) => r.arrived.slice(0, 16).replace('T', ' '), render: (r) => <span className="whitespace-nowrap">{fmtDate(r.arrived)} {new Date(r.arrived).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span> },
          { key: 'cleared', label: 'Cleared', value: (r) => r.cleared?.slice(0, 16).replace('T', ' ') ?? 'Waiting', render: (r) => (r.cleared ? <span className="whitespace-nowrap">{fmtDate(r.cleared)} {new Date(r.cleared).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span> : <Badge tone="amber">Waiting</Badge>) },
          { key: 'hours', label: 'Hours', align: 'right', value: (r) => round1(r.hours), render: (r) => <span className={r.hours > 48 ? 'text-red font-semibold' : ''}>{fmtNum(r.hours, 1)}</span> },
        ],
      },
    })
  },
}

const roundTrips: ReportDef = {
  key: 'roundtrips',
  group: 'Operations',
  title: 'Round trips',
  sub: 'Days from dispatch to the trip being closed, by destination',
  usesPeriod: true,
  build(ctx) {
    const trips = closedIn(ctx)
    const dests = [...new Set(trips.map((t) => t.destination))]
    const rows = dests.map((d) => {
      const ts = trips.filter((t) => t.destination === d)
      const days = ts.map(tripDays)
      return { dest: d, trips: ts.length, avg: avg(days), min: Math.min(...days), max: Math.max(...days), planned: avg(ts.map((t) => t.plannedDays)), onTime: pct(ts.filter((t) => tripDays(t) <= t.plannedDays).length, ts.length) }
    }).sort((a, b) => b.trips - a.trips)
    const all = trips.map(tripDays)
    return report({
      kpis: [
        { label: 'Round trips closed', value: trips.length },
        { label: 'Average', value: trips.length ? `${fmtNum(avg(all), 1)} d` : '—' },
        { label: 'Fastest', value: trips.length ? `${fmtNum(Math.min(...all), 1)} d` : '—' },
        { label: 'Slowest', value: trips.length ? `${fmtNum(Math.max(...all), 1)} d` : '—' },
        { label: 'Within planned days', value: trips.length ? `${pct(trips.filter((t) => tripDays(t) <= t.plannedDays).length, trips.length)}%` : '—', tone: 'teal' },
      ],
      chart: { title: 'Average round trip by destination', node: <RankBars data={rows.map((r) => ({ label: r.dest, value: round1(r.avg) }))} unit="d" name="Average days" /> },
      table: {
        empty: 'No trips were closed in this period.',
        rows,
        columns: [
          { key: 'dest', label: 'Destination', value: (r) => r.dest, className: 'font-semibold' },
          { key: 'trips', label: 'Trips', align: 'right', value: (r) => r.trips },
          { key: 'avg', label: 'Average', align: 'right', value: (r) => round1(r.avg), render: (r) => `${fmtNum(r.avg, 1)} d` },
          { key: 'min', label: 'Fastest', align: 'right', value: (r) => round1(r.min), render: (r) => `${fmtNum(r.min, 1)} d` },
          { key: 'max', label: 'Slowest', align: 'right', value: (r) => round1(r.max), render: (r) => `${fmtNum(r.max, 1)} d` },
          { key: 'planned', label: 'Planned', align: 'right', value: (r) => round1(r.planned), render: (r) => `${fmtNum(r.planned)} d` },
          { key: 'ontime', label: 'Within plan', align: 'right', value: (r) => r.onTime, render: (r) => <span className={r.onTime < 70 ? 'text-red font-semibold' : ''}>{r.onTime}%</span> },
        ],
      },
    })
  },
}

const utilisation: ReportDef = {
  key: 'utilisation',
  group: 'Operations',
  title: 'Fleet utilisation',
  sub: 'Days each truck spent on trips, in the workshop and standing',
  usesPeriod: true,
  build(ctx) {
    const span = Math.max(0.01, overlapDays(ctx, ctx.period.from, ctx.period.to))
    const trucks = ctx.data.vehicles.filter((v) => v.kind === 'truck' && v.status !== 'retired')
    const rows = trucks.map((v) => {
      const trips = ctx.data.trips.filter((t) => t.truckId === v.id && !['planned', 'cancelled'].includes(t.stage))
      const onTrip = mergedOverlap(ctx, trips.map((t) => [new Date(t.history.find((h) => h.stage === 'loading')?.at ?? t.dispatchedAt ?? t.createdAt), new Date(t.closedAt ?? Date.now())]))
      const jobs = ctx.data.jobs.filter((j) => j.vehicleId === v.id && j.type !== 'inspection')
      const shop = Math.min(mergedOverlap(ctx, jobs.map((j) => [new Date(j.openedAt), new Date(j.closedAt ?? Date.now())])), span - onTrip)
      const idle = Math.max(0, span - onTrip - shop)
      return { plate: v.plate, onTrip, shop: Math.max(0, shop), idle, util: (onTrip / span) * 100 }
    }).sort((a, b) => b.util - a.util)
    const sum = (k: 'onTrip' | 'shop' | 'idle') => rows.reduce((s, r) => s + r[k], 0)
    return report({
      kpis: [
        { label: 'Fleet utilisation', value: `${fmtNum(avg(rows.map((r) => r.util)))}%`, tone: 'teal', note: 'share of days on a trip' },
        { label: 'Truck-days on trips', value: fmtNum(sum('onTrip')) },
        { label: 'Truck-days standing', value: fmtNum(sum('idle')), tone: sum('idle') > span * rows.length * 0.25 ? 'amber' : undefined },
        { label: 'Truck-days in workshop', value: fmtNum(sum('shop')) },
      ],
      chart: {
        title: 'Days per truck',
        node: <Bars data={rows.map((r) => ({ label: r.plate, onTrip: round1(r.onTrip), shop: round1(r.shop), idle: round1(r.idle) }))} series={[{ key: 'onTrip', name: 'On trips' }, { key: 'shop', name: 'Workshop' }, { key: 'idle', name: 'Standing' }]} unit="d" stacked height={300} />,
      },
      table: {
        empty: 'No trucks in the fleet.',
        rows,
        columns: [
          { key: 'plate', label: 'Truck', value: (r) => r.plate, render: (r) => <Plate>{r.plate}</Plate> },
          { key: 'onTrip', label: 'On trips', align: 'right', value: (r) => round1(r.onTrip), render: (r) => `${fmtNum(r.onTrip, 1)} d` },
          { key: 'shop', label: 'Workshop', align: 'right', value: (r) => round1(r.shop), render: (r) => `${fmtNum(r.shop, 1)} d` },
          { key: 'idle', label: 'Standing', align: 'right', value: (r) => round1(r.idle), render: (r) => `${fmtNum(r.idle, 1)} d` },
          {
            key: 'util', label: 'Utilisation', value: (r) => Math.round(r.util),
            render: (r) => (
              <div className="flex items-center gap-2 min-w-[140px]">
                <div className="flex-1 h-2 rounded-full bg-line-soft"><div className="h-2 rounded-full" style={{ width: `${Math.min(100, r.util)}%`, background: '#257de0' }} /></div>
                <span className="num w-10 text-right font-semibold">{Math.round(r.util)}%</span>
              </div>
            ),
          },
        ],
      },
    })
  },
}

// ── Finance ────────────────────────────────────────────────────

const profitability: ReportDef = {
  key: 'profitability',
  group: 'Finance',
  title: 'Trip profitability',
  sub: 'Revenue, costs and margin of every trip closed in the period',
  usesPeriod: true,
  build(ctx) {
    const rows = closedIn(ctx).map((t) => { const cost = ctx.tripCost(t); return { t, cost, margin: t.rateUsd - cost, days: tripDays(t) } }).sort((a, b) => b.t.closedAt!.localeCompare(a.t.closedAt!))
    const rev = rows.reduce((s, r) => s + r.t.rateUsd, 0)
    const cost = rows.reduce((s, r) => s + r.cost, 0)
    const dests = [...new Set(rows.map((r) => r.t.destination))]
    return report({
      kpis: [
        { label: 'Trips closed', value: rows.length },
        { label: 'Revenue', value: fmtUsd(rev) },
        { label: 'Costs', value: fmtUsd(cost), note: 'fuel and trip expenses' },
        { label: 'Margin', value: fmtUsd(rev - cost), tone: rev - cost < 0 ? 'red' : 'teal', note: rev ? `${pct(rev - cost, rev)}% of revenue` : undefined },
        { label: 'Average margin per trip', value: rows.length ? fmtUsd((rev - cost) / rows.length) : '—' },
      ],
      chart: { title: 'Average margin per trip by destination', node: <RankBars data={dests.map((d) => ({ label: d, value: Math.round(avg(rows.filter((r) => r.t.destination === d).map((r) => r.margin))) })).sort((a, b) => b.value - a.value)} unit="usd" name="Average margin" /> },
      table: {
        empty: 'No trips were closed in this period.',
        rows,
        total: { ticket: 'Total', rate: fmtUsd(rev), cost: fmtUsd(cost), margin: fmtUsd(rev - cost) },
        columns: [
          { key: 'ticket', label: 'Ticket', value: (r) => r.t.ticketNo, className: 'font-semibold whitespace-nowrap' },
          { key: 'closed', label: 'Closed', value: (r) => r.t.closedAt?.slice(0, 10), render: (r) => <span className="text-muted whitespace-nowrap">{fmtDate(r.t.closedAt)}</span> },
          { key: 'truck', label: 'Truck', value: (r) => ctx.plate(r.t.truckId), render: (r) => <Plate>{ctx.plate(r.t.truckId)}</Plate> },
          { key: 'customer', label: 'Customer', value: (r) => ctx.customer(r.t.customerId), className: 'max-w-[200px] truncate' },
          { key: 'dest', label: 'Destination', value: (r) => r.t.destination },
          { key: 'days', label: 'Days', align: 'right', value: (r) => round1(r.days), render: (r) => <span className={r.days > r.t.plannedDays ? 'text-red font-semibold' : ''}>{fmtNum(r.days, 1)}</span> },
          { key: 'rate', label: 'Revenue', align: 'right', value: (r) => r.t.rateUsd, render: (r) => fmtUsd(r.t.rateUsd) },
          { key: 'cost', label: 'Costs', align: 'right', value: (r) => Math.round(r.cost), render: (r) => fmtUsd(r.cost) },
          { key: 'margin', label: 'Margin', align: 'right', value: (r) => Math.round(r.margin), render: (r) => <span className={`font-semibold ${r.margin < 0 ? 'text-red' : ''}`}>{fmtUsd(r.margin)}</span> },
          { key: 'invoice', label: 'Invoice', value: (r) => r.t.invoiceNo ?? '', render: (r) => r.t.invoiceNo ?? <Badge tone="amber">Not invoiced</Badge> },
        ],
      },
    })
  },
}

const customers: ReportDef = {
  key: 'customers',
  group: 'Finance',
  title: 'Revenue by customer',
  sub: 'Trips closed in the period, grouped by customer',
  usesPeriod: true,
  build(ctx) {
    const trips = closedIn(ctx)
    const total = trips.reduce((s, t) => s + t.rateUsd, 0)
    const rows = ctx.data.customers.map((c) => {
      const ts = trips.filter((t) => t.customerId === c.id)
      const revenue = ts.reduce((s, t) => s + t.rateUsd, 0)
      const cost = ts.reduce((s, t) => s + ctx.tripCost(t), 0)
      return { name: c.name, trips: ts.length, revenue, margin: revenue - cost, avgRate: ts.length ? revenue / ts.length : 0, share: pct(revenue, total), onRoad: ctx.data.trips.filter((t) => t.customerId === c.id && ACTIVE_STAGES.includes(t.stage)).length }
    }).filter((r) => r.trips || r.onRoad).sort((a, b) => b.revenue - a.revenue)
    const top = rows[0]
    return report({
      kpis: [
        { label: 'Customers served', value: rows.filter((r) => r.trips).length },
        { label: 'Revenue', value: fmtUsd(total) },
        { label: 'Top customer', value: top?.trips ? `${top.share}%` : '—', note: top?.trips ? top.name : undefined },
        { label: 'Average rate per trip', value: trips.length ? fmtUsd(total / trips.length) : '—' },
      ],
      chart: { title: 'Revenue by customer', node: <RankBars data={rows.filter((r) => r.revenue).map((r) => ({ label: r.name, value: r.revenue }))} unit="usd" name="Revenue" /> },
      table: {
        empty: 'No trips were closed in this period.',
        rows,
        total: { name: 'Total', trips: trips.length, revenue: fmtUsd(total) },
        columns: [
          { key: 'name', label: 'Customer', value: (r) => r.name, className: 'font-semibold' },
          { key: 'trips', label: 'Trips', align: 'right', value: (r) => r.trips },
          { key: 'revenue', label: 'Revenue', align: 'right', value: (r) => r.revenue, render: (r) => fmtUsd(r.revenue) },
          { key: 'margin', label: 'Margin', align: 'right', value: (r) => Math.round(r.margin), render: (r) => fmtUsd(r.margin) },
          { key: 'avgRate', label: 'Avg rate', align: 'right', value: (r) => Math.round(r.avgRate), render: (r) => (r.trips ? fmtUsd(r.avgRate) : '—') },
          { key: 'share', label: 'Share', align: 'right', value: (r) => r.share, render: (r) => `${r.share}%` },
          { key: 'onRoad', label: 'On the road now', align: 'right', value: (r) => r.onRoad },
        ],
      },
    })
  },
}

const COST_CATS: { key: string; name: string; from: ExpenseCategory[] }[] = [
  { key: 'fuel', name: 'Fuel', from: ['fuel'] },
  { key: 'border', name: 'Border & clearing', from: ['border'] },
  { key: 'driver', name: 'Driver allowances', from: ['driver'] },
  { key: 'tolls', name: 'Tolls & weighbridge', from: ['tolls'] },
  { key: 'repairs', name: 'Repairs & workshop', from: ['repairs'] },
  { key: 'fines', name: 'Fines', from: ['fines'] },
  { key: 'other', name: 'Other', from: ['other'] },
]

const costs: ReportDef = {
  key: 'costs',
  group: 'Finance',
  title: 'Cost breakdown',
  sub: 'Fuel, trip expenses and workshop costs dated in the period',
  usesPeriod: true,
  build(ctx) {
    type Entry = { cat: string; usd: number; at: string }
    const entries: Entry[] = []
    for (const t of ctx.data.trips) for (const e of t.expenses) if (ctx.inPeriod(e.date)) entries.push({ cat: COST_CATS.find((c) => c.from.includes(e.category))!.key, usd: ctx.usd(e.amount, e.currency), at: e.date })
    for (const f of ctx.data.fuel) if (ctx.inPeriod(f.date)) entries.push({ cat: 'fuel', usd: ctx.usd(f.litres * f.pricePerLitre, f.currency), at: f.date })
    for (const j of ctx.data.jobs) if (j.costUsd && ctx.inPeriod(j.openedAt)) entries.push({ cat: 'repairs', usd: j.costUsd, at: j.openedAt })
    const total = entries.reduce((s, e) => s + e.usd, 0)
    const rows = COST_CATS.map((c) => { const es = entries.filter((e) => e.cat === c.key); const usd = es.reduce((s, e) => s + e.usd, 0); return { name: c.name, key: c.key, usd, share: pct(usd, total), count: es.length } })
    const top = [...rows].sort((a, b) => b.usd - a.usd)[0]
    const trips = closedIn(ctx).length
    const months = monthsOf(ctx)
    const used = COST_CATS.filter((c) => rows.find((r) => r.key === c.key)!.usd > 0)
    return report({
      kpis: [
        { label: 'Total costs', value: fmtUsd(total) },
        { label: 'Cost per closed trip', value: trips ? fmtUsd(total / trips) : '—' },
        { label: 'Most spent on', value: top?.usd ? top.name : '—', note: top?.usd ? `${top.share}% of costs` : undefined },
        { label: 'Fines', value: fmtUsd(rows.find((r) => r.key === 'fines')!.usd), tone: rows.find((r) => r.key === 'fines')!.usd ? 'red' : undefined },
      ],
      chart: {
        title: months.length >= 2 ? 'Costs by month' : 'Costs by type',
        node: months.length >= 2
          ? <Bars data={months.map((m) => Object.fromEntries([['label', m.label], ...used.map((c) => [c.key, Math.round(entries.filter((e) => e.cat === c.key && monthKey(e.at) === m.key).reduce((s, e) => s + e.usd, 0))])]))} series={used.map((c) => ({ key: c.key, name: c.name }))} unit="usd" stacked height={300} />
          : <RankBars data={rows.filter((r) => r.usd).sort((a, b) => b.usd - a.usd).map((r) => ({ label: r.name, value: Math.round(r.usd) }))} unit="usd" name="Cost" />,
      },
      table: {
        empty: 'No costs recorded in this period.',
        rows: rows.filter((r) => r.count),
        defaultSort: { key: 'usd', dir: 'desc' },
        total: { name: 'Total', usd: fmtUsd(total), share: '100%' },
        columns: [
          { key: 'name', label: 'Cost type', value: (r) => r.name, className: 'font-semibold' },
          { key: 'count', label: 'Entries', align: 'right', value: (r) => r.count },
          { key: 'usd', label: 'Amount (USD)', align: 'right', value: (r) => Math.round(r.usd), render: (r) => fmtUsd(r.usd) },
          { key: 'share', label: 'Share', align: 'right', value: (r) => r.share, render: (r) => `${r.share}%` },
          { key: 'pertrip', label: 'Per closed trip', align: 'right', value: (r) => (trips ? Math.round(r.usd / trips) : 0), render: (r) => (trips ? fmtUsd(r.usd / trips) : '—') },
        ],
      },
    })
  },
}

const monthly: ReportDef = {
  key: 'monthly',
  group: 'Finance',
  title: 'Monthly results',
  sub: 'Revenue, costs and margin for the last 12 months',
  usesPeriod: false,
  build(ctx) {
    const all = monthlyRevenue(ctx.data, 12).map((m) => ({ ...m, margin: m.revenue - m.cost }))
    // Start at the first month with activity (but always show at least 6 months)
    const first = all.findIndex((m) => m.revenue || m.cost || m.trips)
    const rows = first < 0 ? all.slice(-6) : all.slice(Math.min(first, all.length - 6))
    const rev = rows.reduce((s, r) => s + r.revenue, 0)
    const cost = rows.reduce((s, r) => s + r.cost, 0)
    const best = [...rows].sort((a, b) => b.margin - a.margin)[0]
    return report({
      kpis: [
        { label: 'Revenue, 12 months', value: fmtUsd(rev) },
        { label: 'Costs', value: fmtUsd(cost) },
        { label: 'Margin', value: fmtUsd(rev - cost), tone: 'teal', note: rev ? `${pct(rev - cost, rev)}% of revenue` : undefined },
        { label: 'Best month', value: best?.revenue ? best.label : '—', note: best?.revenue ? fmtUsd(best.margin) + ' margin' : undefined },
      ],
      chart: { title: 'Revenue and costs by month', node: <Bars data={rows} series={[{ key: 'revenue', name: 'Revenue' }, { key: 'cost', name: 'Costs' }]} unit="usd" height={300} /> },
      table: {
        empty: 'No results yet.',
        rows,
        total: { label: 'Total', trips: rows.reduce((s, r) => s + r.trips, 0), revenue: fmtUsd(rev), cost: fmtUsd(cost), margin: fmtUsd(rev - cost) },
        columns: [
          { key: 'label', label: 'Month', value: (r) => r.label, className: 'font-semibold' },
          { key: 'trips', label: 'Trips closed', align: 'right', value: (r) => r.trips },
          { key: 'revenue', label: 'Revenue', align: 'right', value: (r) => r.revenue, render: (r) => fmtUsd(r.revenue) },
          { key: 'cost', label: 'Costs', align: 'right', value: (r) => r.cost, render: (r) => fmtUsd(r.cost) },
          { key: 'margin', label: 'Margin', align: 'right', value: (r) => r.margin, render: (r) => <span className={`font-semibold ${r.margin < 0 ? 'text-red' : ''}`}>{fmtUsd(r.margin)}</span> },
          { key: 'pct', label: 'Margin %', align: 'right', value: (r) => pct(r.margin, r.revenue), render: (r) => (r.revenue ? `${pct(r.margin, r.revenue)}%` : '—') },
        ],
      },
    })
  },
}

const invoicing: ReportDef = {
  key: 'invoicing',
  group: 'Finance',
  title: 'Not yet invoiced',
  sub: 'Delivered trips without an invoice number, oldest first',
  usesPeriod: false,
  build(ctx) {
    const rows = ctx.data.trips
      .filter((t) => ['pod', 'returning', 'completed'].includes(t.stage) && !t.invoiceNo)
      .map((t) => ({ t, delivered: t.deliveredAt ?? t.closedAt ?? t.createdAt }))
      .sort((a, b) => a.delivered.localeCompare(b.delivered))
    const value = rows.reduce((s, r) => s + r.t.rateUsd, 0)
    const oldest = rows[0] ? Math.floor(daysBetween(rows[0].delivered)) : 0
    return report({
      kpis: [
        { label: 'Trips not invoiced', value: rows.length, tone: rows.length ? 'amber' : undefined },
        { label: 'Value', value: fmtUsd(value) },
        { label: 'Missing POD', value: rows.filter((r) => !r.t.podReceived).length, tone: rows.some((r) => !r.t.podReceived) ? 'red' : undefined },
        { label: 'Oldest', value: rows.length ? `${oldest} d` : '—', note: 'since delivery' },
      ],
      table: {
        empty: 'Every delivered trip has been invoiced.',
        rows,
        total: { ticket: 'Total', rate: fmtUsd(value) },
        columns: [
          { key: 'ticket', label: 'Ticket', value: (r) => r.t.ticketNo, className: 'font-semibold' },
          { key: 'customer', label: 'Customer', value: (r) => ctx.customer(r.t.customerId) },
          { key: 'route', label: 'Destination', value: (r) => r.t.destination },
          { key: 'delivered', label: 'Delivered', value: (r) => r.delivered.slice(0, 10), render: (r) => <span className="whitespace-nowrap">{fmtDate(r.delivered)}</span> },
          { key: 'age', label: 'Days since', align: 'right', value: (r) => Math.floor(daysBetween(r.delivered)), render: (r) => { const d = Math.floor(daysBetween(r.delivered)); return <span className={d > 14 ? 'text-red font-semibold' : ''}>{d}</span> } },
          { key: 'pod', label: 'POD', value: (r) => (r.t.podReceived ? 'Received' : 'Missing'), render: (r) => <Badge tone={r.t.podReceived ? 'green' : 'red'}>{r.t.podReceived ? 'Received' : 'Missing'}</Badge> },
          { key: 'rate', label: 'Rate', align: 'right', value: (r) => r.t.rateUsd, render: (r) => fmtUsd(r.t.rateUsd) },
        ],
      },
    })
  },
}

// ── Fleet ──────────────────────────────────────────────────────

const trucks: ReportDef = {
  key: 'trucks',
  group: 'Fleet',
  title: 'Truck performance',
  sub: 'Trips, revenue, costs and fuel per truck',
  usesPeriod: true,
  build(ctx) {
    const closed = closedIn(ctx)
    const rows = ctx.data.vehicles.filter((v) => v.kind === 'truck').map((v) => {
      const ts = closed.filter((t) => t.truckId === v.id)
      const revenue = ts.reduce((s, t) => s + t.rateUsd, 0)
      const cost = ts.reduce((s, t) => s + ctx.tripCost(t), 0) + ctx.data.jobs.filter((j) => j.vehicleId === v.id && ctx.inPeriod(j.openedAt)).reduce((s, j) => s + (j.costUsd ?? 0), 0)
      const litres = ctx.data.fuel.filter((f) => f.truckId === v.id && ctx.inPeriod(f.date)).reduce((s, f) => s + f.litres, 0)
      return { plate: v.plate, make: v.make, trips: ts.length, avgDays: avg(ts.map(tripDays)), revenue, cost, margin: revenue - cost, litres }
    }).sort((a, b) => b.margin - a.margin)
    const best = rows[0]
    return report({
      kpis: [
        { label: 'Trucks with closed trips', value: rows.filter((r) => r.trips).length, note: `of ${rows.length}` },
        { label: 'Best margin', value: best?.trips ? best.plate : '—', note: best?.trips ? fmtUsd(best.margin) : undefined },
        { label: 'Trucks with no closed trip', value: rows.filter((r) => !r.trips).length, tone: rows.some((r) => !r.trips) ? 'amber' : undefined },
        { label: 'Revenue per truck', value: rows.length ? fmtUsd(rows.reduce((s, r) => s + r.revenue, 0) / rows.length) : '—' },
      ],
      chart: { title: 'Revenue and costs per truck', node: <Bars data={rows.map((r) => ({ label: r.plate, revenue: r.revenue, cost: Math.round(r.cost) }))} series={[{ key: 'revenue', name: 'Revenue' }, { key: 'cost', name: 'Costs' }]} unit="usd" height={300} /> },
      table: {
        empty: 'No trucks in the fleet.',
        rows,
        columns: [
          { key: 'plate', label: 'Truck', value: (r) => r.plate, render: (r) => <span className="inline-flex items-center gap-2"><Plate>{r.plate}</Plate><span className="text-muted text-[12.5px]">{r.make}</span></span> },
          { key: 'trips', label: 'Trips', align: 'right', value: (r) => r.trips },
          { key: 'avgDays', label: 'Avg round trip', align: 'right', value: (r) => round1(r.avgDays), render: (r) => (r.trips ? `${fmtNum(r.avgDays, 1)} d` : '—') },
          { key: 'revenue', label: 'Revenue', align: 'right', value: (r) => r.revenue, render: (r) => fmtUsd(r.revenue) },
          { key: 'cost', label: 'Costs', align: 'right', value: (r) => Math.round(r.cost), render: (r) => fmtUsd(r.cost) },
          { key: 'margin', label: 'Margin', align: 'right', value: (r) => Math.round(r.margin), render: (r) => <span className={`font-semibold ${r.margin < 0 ? 'text-red' : ''}`}>{fmtUsd(r.margin)}</span> },
          { key: 'litres', label: 'Fuel', align: 'right', value: (r) => r.litres, render: (r) => `${fmtNum(r.litres)} L` },
        ],
      },
    })
  },
}

const drivers: ReportDef = {
  key: 'drivers',
  group: 'Fleet',
  title: 'Driver performance',
  sub: 'Trips closed per driver, time against plan and fines',
  usesPeriod: true,
  build(ctx) {
    const closed = closedIn(ctx)
    const rows = ctx.data.drivers.filter((d) => d.status !== 'inactive').map((d) => {
      const ts = closed.filter((t) => t.driverId === d.id)
      const fines = ctx.data.trips.filter((t) => t.driverId === d.id).flatMap((t) => t.expenses).filter((e) => e.category === 'fines' && ctx.inPeriod(e.date)).reduce((s, e) => s + ctx.usd(e.amount, e.currency), 0)
      return { name: d.name, trips: ts.length, avgDays: avg(ts.map(tripDays)), onTime: ts.length ? pct(ts.filter((t) => tripDays(t) <= t.plannedDays).length, ts.length) : undefined, fines, revenue: ts.reduce((s, t) => s + t.rateUsd, 0), now: ctx.data.trips.find((t) => t.driverId === d.id && ACTIVE_STAGES.includes(t.stage)) }
    }).sort((a, b) => b.trips - a.trips || b.revenue - a.revenue)
    return report({
      kpis: [
        { label: 'Drivers with closed trips', value: rows.filter((r) => r.trips).length, note: `of ${rows.length}` },
        { label: 'Trips per driver', value: fmtNum(avg(rows.map((r) => r.trips)), 1) },
        { label: 'Within planned days', value: closed.length ? `${pct(closed.filter((t) => tripDays(t) <= t.plannedDays).length, closed.length)}%` : '—', tone: 'teal' },
        { label: 'Fines', value: fmtUsd(rows.reduce((s, r) => s + r.fines, 0)), tone: rows.some((r) => r.fines) ? 'red' : undefined },
      ],
      chart: { title: 'Trips closed per driver', node: <RankBars data={rows.filter((r) => r.trips).map((r) => ({ label: r.name, value: r.trips }))} unit="n" name="Trips" /> },
      table: {
        empty: 'No drivers.',
        rows,
        columns: [
          { key: 'name', label: 'Driver', value: (r) => r.name, className: 'font-semibold whitespace-nowrap' },
          { key: 'trips', label: 'Trips', align: 'right', value: (r) => r.trips },
          { key: 'avgDays', label: 'Avg round trip', align: 'right', value: (r) => round1(r.avgDays), render: (r) => (r.trips ? `${fmtNum(r.avgDays, 1)} d` : '—') },
          { key: 'onTime', label: 'Within plan', align: 'right', value: (r) => r.onTime ?? '', render: (r) => (r.onTime === undefined ? '—' : <span className={r.onTime < 70 ? 'text-red font-semibold' : ''}>{r.onTime}%</span>) },
          { key: 'fines', label: 'Fines', align: 'right', value: (r) => Math.round(r.fines), render: (r) => (r.fines ? <span className="text-red font-semibold">{fmtUsd(r.fines)}</span> : '—') },
          { key: 'revenue', label: 'Revenue', align: 'right', value: (r) => r.revenue, render: (r) => fmtUsd(r.revenue) },
          { key: 'now', label: 'Now', value: (r) => (r.now ? statusText(r.now) : 'Available'), render: (r) => (r.now ? <StageBadge trip={r.now} /> : <span className="text-muted">Available</span>) },
        ],
      },
    })
  },
}

const fuel: ReportDef = {
  key: 'fuel',
  group: 'Fleet',
  title: 'Fuel',
  sub: 'Litres, cost and consumption per truck',
  usesPeriod: true,
  build(ctx) {
    const fills = ctx.data.fuel.filter((f) => ctx.inPeriod(f.date))
    const cost = fills.reduce((s, f) => s + ctx.usd(f.litres * f.pricePerLitre, f.currency), 0)
    const litres = fills.reduce((s, f) => s + f.litres, 0)
    const rows = ctx.data.vehicles.filter((v) => v.kind === 'truck').map((v) => {
      const fs = fills.filter((f) => f.truckId === v.id).sort((a, b) => a.date.localeCompare(b.date))
      const withOdo = fs.filter((f) => f.odometerKm)
      const km = withOdo.length > 1 ? withOdo[withOdo.length - 1].odometerKm! - withOdo[0].odometerKm! : 0
      // litres burnt over that distance: all fills after the first odometer reading
      const burnt = withOdo.slice(1).reduce((s, f) => s + f.litres, 0)
      return { plate: v.plate, fills: fs.length, litres: fs.reduce((s, f) => s + f.litres, 0), cost: fs.reduce((s, f) => s + ctx.usd(f.litres * f.pricePerLitre, f.currency), 0), km, per100: km > 300 ? (burnt / km) * 100 : undefined }
    }).filter((r) => r.fills).sort((a, b) => b.litres - a.litres)
    const rated = rows.filter((r) => r.per100 !== undefined)
    const fleet100 = rated.length ? avg(rated.map((r) => r.per100!)) : undefined
    const weekly = ctx.period.days <= 120
    const buckets: { label: string; value: number }[] = []
    if (weekly) {
      for (let t = ctx.period.from.getTime(); t < ctx.period.to.getTime(); t += 7 * DAY) {
        buckets.push({ label: new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), value: Math.round(fills.filter((f) => { const x = new Date(f.date).getTime(); return x >= t && x < t + 7 * DAY }).reduce((s, f) => s + f.litres, 0)) })
      }
    } else {
      for (const m of monthsOf(ctx)) buckets.push({ label: m.label, value: Math.round(fills.filter((f) => monthKey(f.date) === m.key).reduce((s, f) => s + f.litres, 0)) })
    }
    return report({
      kpis: [
        { label: 'Litres', value: fmtNum(litres) },
        { label: 'Cost', value: fmtUsd(cost) },
        { label: 'Average price', value: litres ? `${fmtUsd(cost / litres, 2)}/L` : '—' },
        { label: 'L/100 km, fleet average', value: fleet100 ? fmtNum(fleet100, 1) : '—', note: 'from odometer at each fill' },
      ],
      chart: { title: weekly ? 'Litres per week' : 'Litres per month', node: <Bars data={buckets} series={[{ key: 'value', name: 'Litres' }]} unit="L" labels={buckets.length <= 14} /> },
      table: {
        empty: 'No fuel recorded in this period.',
        rows,
        total: { plate: 'Total', fills: fills.length, litres: `${fmtNum(litres)} L`, cost: fmtUsd(cost) },
        columns: [
          { key: 'plate', label: 'Truck', value: (r) => r.plate, render: (r) => <Plate>{r.plate}</Plate> },
          { key: 'fills', label: 'Fills', align: 'right', value: (r) => r.fills },
          { key: 'litres', label: 'Litres', align: 'right', value: (r) => r.litres, render: (r) => `${fmtNum(r.litres)} L` },
          { key: 'cost', label: 'Cost', align: 'right', value: (r) => Math.round(r.cost), render: (r) => fmtUsd(r.cost) },
          { key: 'km', label: 'Distance', align: 'right', value: (r) => r.km, render: (r) => (r.km ? `${fmtNum(r.km)} km` : '—') },
          { key: 'per100', label: 'L/100 km', align: 'right', value: (r) => (r.per100 ? round1(r.per100) : ''), render: (r) => (r.per100 ? <span className={fleet100 && r.per100 > fleet100 * 1.15 ? 'text-red font-semibold' : ''}>{fmtNum(r.per100, 1)}</span> : '—') },
        ],
      },
    })
  },
}

const JOB_LABEL: Record<JobType, string> = { service: 'Service', repair: 'Repair', tyres: 'Tyres', breakdown: 'Breakdown', inspection: 'Inspection' }

const workshop: ReportDef = {
  key: 'workshop',
  group: 'Fleet',
  title: 'Workshop & breakdowns',
  sub: 'Job cards opened in the period, with cost and days off the road',
  usesPeriod: true,
  build(ctx) {
    const rows = ctx.data.jobs.filter((j) => ctx.inPeriod(j.openedAt)).map((j) => ({ j, days: daysBetween(j.openedAt, j.closedAt ?? new Date()) })).sort((a, b) => b.j.openedAt.localeCompare(a.j.openedAt))
    const cost = rows.reduce((s, r) => s + (r.j.costUsd ?? 0), 0)
    const types = Object.keys(JOB_LABEL) as JobType[]
    return report({
      kpis: [
        { label: 'Job cards', value: rows.length },
        { label: 'Breakdowns', value: rows.filter((r) => r.j.type === 'breakdown').length, tone: rows.some((r) => r.j.type === 'breakdown') ? 'red' : undefined },
        { label: 'Cost', value: fmtUsd(cost) },
        { label: 'Days off the road', value: fmtNum(rows.reduce((s, r) => s + r.days, 0), 1) },
        { label: 'Still open', value: rows.filter((r) => r.j.status !== 'done').length, tone: rows.some((r) => r.j.status !== 'done') ? 'amber' : undefined },
      ],
      chart: { title: 'Cost by job type', node: <RankBars data={types.map((t) => ({ label: JOB_LABEL[t], value: rows.filter((r) => r.j.type === t).reduce((s, r) => s + (r.j.costUsd ?? 0), 0) })).filter((x) => x.value)} unit="usd" name="Cost" /> },
      table: {
        empty: 'No job cards in this period.',
        rows,
        total: { job: 'Total', cost: fmtUsd(cost) },
        columns: [
          { key: 'job', label: 'Job', value: (r) => r.j.jobNo, className: 'font-semibold' },
          { key: 'unit', label: 'Unit', value: (r) => ctx.plate(r.j.vehicleId), render: (r) => <Plate>{ctx.plate(r.j.vehicleId)}</Plate> },
          { key: 'type', label: 'Type', value: (r) => JOB_LABEL[r.j.type] },
          { key: 'issue', label: 'Work', value: (r) => r.j.issue, className: 'max-w-[280px]' },
          { key: 'opened', label: 'Opened', value: (r) => r.j.openedAt.slice(0, 10), render: (r) => <span className="whitespace-nowrap">{fmtDate(r.j.openedAt)}</span> },
          { key: 'days', label: 'Days', align: 'right', value: (r) => round1(r.days), render: (r) => fmtNum(r.days, 1) },
          { key: 'status', label: 'Status', value: (r) => (r.j.status === 'done' ? 'Done' : 'Open'), render: (r) => <Badge tone={r.j.status === 'done' ? 'green' : 'amber'}>{r.j.status === 'done' ? 'Done' : 'Open'}</Badge> },
          { key: 'cost', label: 'Cost', align: 'right', value: (r) => r.j.costUsd ?? 0, render: (r) => fmtUsd(r.j.costUsd) },
        ],
      },
    })
  },
}

const documents: ReportDef = {
  key: 'documents',
  group: 'Fleet',
  title: 'Document expiry',
  sub: 'Expired documents and everything due in the next 60 days',
  usesPeriod: false,
  build(ctx) {
    type Row = { owner: string; kind: string; doc: string; date: string; left: number; isPlate: boolean }
    const rows: Row[] = []
    const add = (owner: string, kind: string, doc: string, date: string | undefined, isPlate: boolean) => {
      const left = daysUntil(date)
      if (left !== undefined && left <= 60) rows.push({ owner, kind, doc, date: date!, left, isPlate })
    }
    for (const v of ctx.data.vehicles.filter((x) => x.status !== 'retired')) {
      const k = v.kind === 'truck' ? 'Truck' : 'Trailer'
      add(v.plate, k, 'Insurance', v.insuranceExpiry, true)
      add(v.plate, k, 'Road licence', v.roadLicenceExpiry, true)
      add(v.plate, k, 'Inspection', v.inspectionExpiry, true)
      add(v.plate, k, 'COMESA yellow card', v.comesaExpiry, true)
    }
    for (const d of ctx.data.drivers.filter((x) => x.status !== 'inactive')) {
      add(d.name, 'Driver', 'Driving licence', d.licenceExpiry, false)
      add(d.name, 'Driver', 'Passport', d.passportExpiry, false)
      add(d.name, 'Driver', 'Medical certificate', d.medicalExpiry, false)
    }
    rows.sort((a, b) => a.left - b.left)
    return report({
      kpis: [
        { label: 'Expired', value: rows.filter((r) => r.left < 0).length, tone: rows.some((r) => r.left < 0) ? 'red' : undefined },
        { label: 'Due within 30 days', value: rows.filter((r) => r.left >= 0 && r.left <= 30).length, tone: 'amber' },
        { label: 'Due in 31 to 60 days', value: rows.filter((r) => r.left > 30).length },
      ],
      table: {
        empty: 'Nothing expires in the next 60 days.',
        rows,
        columns: [
          { key: 'owner', label: 'Vehicle / driver', value: (r) => r.owner, render: (r) => (r.isPlate ? <Plate trailer={r.kind === 'Trailer'}>{r.owner}</Plate> : <span className="font-semibold">{r.owner}</span>) },
          { key: 'kind', label: 'Type', value: (r) => r.kind },
          { key: 'doc', label: 'Document', value: (r) => r.doc },
          { key: 'date', label: 'Expires', value: (r) => r.date.slice(0, 10), render: (r) => <span className="whitespace-nowrap">{fmtDate(r.date)}</span> },
          { key: 'left', label: 'Days left', align: 'right', value: (r) => r.left, render: (r) => <span className={r.left < 0 ? 'text-red font-semibold' : r.left <= 30 ? 'text-amber-deep font-semibold' : ''}>{r.left < 0 ? `${-r.left} overdue` : r.left}</span> },
          { key: 'status', label: 'Status', value: (r) => (r.left < 0 ? 'Expired' : r.left <= 30 ? 'Renew now' : 'Due soon'), render: (r) => <Badge tone={r.left < 0 ? 'red' : r.left <= 30 ? 'amber' : 'neutral'}>{r.left < 0 ? 'Expired' : r.left <= 30 ? 'Renew now' : 'Due soon'}</Badge> },
        ],
      },
    })
  },
}

export const REPORTS: ReportDef[] = [transit, borders, roundTrips, utilisation, profitability, customers, costs, monthly, invoicing, trucks, drivers, fuel, workshop, documents]

export type { ReportOutput }
