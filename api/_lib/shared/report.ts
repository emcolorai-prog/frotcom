import type { Collections, LivePosition, Trip, TripStage } from './types.js'
import { ACTIVE_STAGES, STAGES } from './stages.js'
import { daysBetween, daysUntil, normalizePlate } from './util.js'
import { lastEventAt, statusText } from './status.js'

export { lastEventAt }

export interface ExpiringDoc {
  owner: string
  kind: 'vehicle' | 'driver'
  document: string
  date: string
  daysLeft: number
}

export interface FleetReport {
  generatedAt: string
  periodDays: number
  company: string
  fleet: { trucks: number; trailers: number; inWorkshop: number; moving: number; stopped: number; offline: number; tracked: number }
  trips: {
    active: number
    byStage: { stage: TripStage; label: string; count: number }[]
    delayed: { ticketNo: string; plate: string; customer: string; days: number; planned: number; stage: string }[]
    atBorder: { ticketNo: string; plate: string; place: string; hours: number }[]
    completed: number
    revenueUsd: number
    costUsd: number
  }
  fuel: { litres: number; costUsd: number; fills: number }
  workshop: { open: number; jobs: { jobNo: string; plate: string; issue: string; days: number }[] }
  expiring: ExpiringDoc[]
  offline: { plate: string; hours: number; lastSeen: string }[]
}

const OFFLINE_HOURS = 24

export function tripAgeDays(t: Trip, now = new Date()): number {
  return daysBetween(t.dispatchedAt ?? t.createdAt, now)
}


export function toUsd(amount: number, currency: string, rates: { usdToTzs: number; usdToZmw: number }) {
  if (currency === 'TZS') return amount / (rates.usdToTzs || 1)
  if (currency === 'ZMW') return amount / (rates.usdToZmw || 1)
  return amount
}

export function buildFleetReport(data: Collections, live: LivePosition[], periodDays = 1, now = new Date()): FleetReport {
  const settings = data.settings[0] ?? { name: 'Fleet', usdToTzs: 2500, usdToZmw: 27, tripTargetDays: 21 }
  const since = new Date(now.getTime() - periodDays * 86_400_000)
  const veh = new Map(data.vehicles.map((v) => [v.id, v]))
  const cust = new Map(data.customers.map((c) => [c.id, c]))
  const drv = new Map(data.drivers.map((d) => [d.id, d]))
  const plateOf = (id?: string) => (id ? veh.get(id)?.plate ?? '—' : '—')

  const trucks = data.vehicles.filter((v) => v.kind === 'truck' && v.status !== 'retired')
  const truckPlates = new Set(trucks.map((t) => normalizePlate(t.plate)))
  const ours = live.filter((p) => truckPlates.size === 0 || truckPlates.has(normalizePlate(p.plate)))
  const offline = ours
    .map((p) => ({ plate: p.plate, lastSeen: p.lastSeen, hours: daysBetween(p.lastSeen, now) * 24 }))
    .filter((p) => p.hours >= OFFLINE_HOURS)
    .sort((a, b) => b.hours - a.hours)
  const online = ours.filter((p) => daysBetween(p.lastSeen, now) * 24 < OFFLINE_HOURS)

  const active = data.trips.filter((t) => ACTIVE_STAGES.includes(t.stage))
  const byStage = STAGES.filter((s) => ACTIVE_STAGES.includes(s.key)).map((s) => ({
    stage: s.key,
    label: s.label,
    count: active.filter((t) => t.stage === s.key).length,
  }))

  const target = settings.tripTargetDays
  const delayed = active
    .map((t) => ({ t, days: tripAgeDays(t, now), planned: t.plannedDays || target }))
    .filter((x) => x.days > x.planned)
    .sort((a, b) => b.days - a.days)
    .map(({ t, days, planned }) => ({
      ticketNo: t.ticketNo,
      plate: plateOf(t.truckId),
      customer: cust.get(t.customerId)?.name ?? '—',
      days: Math.round(days * 10) / 10,
      planned,
      stage: statusText(t),
    }))

  const atBorder = active
    .filter((t) => t.stage === 'border')
    .map((t) => ({
      ticketNo: t.ticketNo,
      plate: plateOf(t.truckId),
      place: t.currentPlace ?? 'Border',
      hours: Math.round(daysBetween(lastEventAt(t), now) * 24),
    }))
    .sort((a, b) => b.hours - a.hours)

  const completedTrips = data.trips.filter((t) => t.stage === 'completed' && t.closedAt && new Date(t.closedAt) >= since)
  const revenueUsd = completedTrips.reduce((s, t) => s + (t.rateUsd || 0), 0)
  const costUsd = completedTrips.reduce(
    (s, t) => s + t.expenses.reduce((a, e) => a + toUsd(e.amount, e.currency, settings), 0),
    0,
  )

  const fuelRows = data.fuel.filter((f) => new Date(f.date) >= since)
  const fuel = {
    litres: fuelRows.reduce((s, f) => s + f.litres, 0),
    costUsd: fuelRows.reduce((s, f) => s + toUsd(f.litres * f.pricePerLitre, f.currency, settings), 0),
    fills: fuelRows.length,
  }

  const openJobs = data.jobs.filter((j) => j.status !== 'done')

  const expiring: ExpiringDoc[] = []
  const check = (owner: string, kind: ExpiringDoc['kind'], document: string, date?: string) => {
    const d = daysUntil(date)
    if (d !== undefined && d <= 30) expiring.push({ owner, kind, document, date: date!, daysLeft: d })
  }
  for (const v of data.vehicles.filter((x) => x.status !== 'retired')) {
    check(v.plate, 'vehicle', 'Insurance', v.insuranceExpiry)
    check(v.plate, 'vehicle', 'Road licence', v.roadLicenceExpiry)
    check(v.plate, 'vehicle', 'Inspection', v.inspectionExpiry)
    check(v.plate, 'vehicle', 'COMESA yellow card', v.comesaExpiry)
  }
  for (const d of data.drivers.filter((x) => x.status !== 'inactive')) {
    check(d.name, 'driver', 'Driving licence', d.licenceExpiry)
    check(d.name, 'driver', 'Passport', d.passportExpiry)
    check(d.name, 'driver', 'Medical certificate', d.medicalExpiry)
  }
  expiring.sort((a, b) => a.daysLeft - b.daysLeft)
  void drv

  return {
    generatedAt: now.toISOString(),
    periodDays,
    company: settings.name,
    fleet: {
      trucks: trucks.length,
      trailers: data.vehicles.filter((v) => v.kind === 'trailer' && v.status !== 'retired').length,
      inWorkshop: trucks.filter((t) => t.status === 'workshop').length,
      moving: online.filter((p) => p.speedKmh > 3).length,
      stopped: online.filter((p) => p.speedKmh <= 3).length,
      offline: offline.length,
      tracked: ours.length,
    },
    trips: { active: active.length, byStage, delayed, atBorder, completed: completedTrips.length, revenueUsd, costUsd },
    fuel,
    workshop: {
      open: openJobs.length,
      jobs: openJobs.map((j) => ({ jobNo: j.jobNo, plate: plateOf(j.vehicleId), issue: j.issue, days: Math.floor(daysBetween(j.openedAt, now)) })),
    },
    expiring,
    offline,
  }
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const usd = (n: number) => '$' + Math.round(n).toLocaleString('en-US')

/** Email-safe HTML version of the report (inline styles only). */
export function renderReportHtml(r: FleetReport): string {
  const date = new Date(r.generatedAt).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Dar_es_Salaam' })
  const th = 'text-align:left;padding:6px 10px;font-size:12px;color:#5b6674;border-bottom:1px solid #dde3ea'
  const td = 'padding:6px 10px;font-size:13px;border-bottom:1px solid #eef1f4'
  const table = (head: string[], rows: (string | number)[][]) =>
    rows.length
      ? `<table cellspacing="0" style="border-collapse:collapse;width:100%;margin:6px 0 18px"><tr>${head.map((h) => `<th style="${th}">${esc(h)}</th>`).join('')}</tr>${rows
          .map((row) => `<tr>${row.map((c) => `<td style="${td}">${esc(c)}</td>`).join('')}</tr>`)
          .join('')}</table>`
      : `<p style="font-size:13px;color:#5b6674;margin:4px 0 18px">Nothing to report.</p>`
  const h2 = (t: string) => `<h2 style="font-size:15px;margin:18px 0 4px;color:#14202e">${esc(t)}</h2>`
  const stat = (label: string, value: string | number) =>
    `<td style="padding:10px 14px;background:#f3f5f7;border-radius:6px"><div style="font-size:22px;font-weight:700;color:#14202e">${esc(value)}</div><div style="font-size:12px;color:#5b6674">${esc(label)}</div></td>`

  return `<!doctype html><html><body style="margin:0;background:#ffffff;font-family:Segoe UI,Arial,sans-serif;color:#14202e">
<div style="max-width:720px;margin:0 auto;padding:24px">
<div style="border-left:4px solid #e8a317;padding-left:12px;margin-bottom:18px">
<div style="font-size:20px;font-weight:700">${esc(r.company)} daily fleet report</div>
<div style="font-size:13px;color:#5b6674">${esc(date)}</div></div>
<table cellspacing="6" style="width:100%"><tr>
${stat('Active trips', r.trips.active)}${stat('Moving now', r.fleet.moving)}${stat('Stopped', r.fleet.stopped)}${stat('Not reporting 24 h', r.fleet.offline)}
</tr><tr>
${stat('Delayed trips', r.trips.delayed.length)}${stat('At a border', r.trips.atBorder.length)}${stat('In workshop', r.fleet.inWorkshop)}${stat(`Revenue, last ${r.periodDays} d`, usd(r.trips.revenueUsd))}
</tr></table>
${h2('Trips by stage')}${table(['Stage', 'Trucks'], r.trips.byStage.map((s) => [s.label, s.count]))}
${h2('Delayed trips')}${table(['Ticket', 'Truck', 'Customer', 'Stage', 'Days', 'Plan'], r.trips.delayed.map((d) => [d.ticketNo, d.plate, d.customer, d.stage, d.days, d.planned]))}
${h2('Waiting at borders')}${table(['Ticket', 'Truck', 'Border', 'Hours'], r.trips.atBorder.map((b) => [b.ticketNo, b.plate, b.place, b.hours]))}
${h2('Trucks not reporting GPS')}${table(['Truck', 'Hours silent'], r.offline.map((o) => [o.plate, Math.round(o.hours)]))}
${h2('Documents expiring in 30 days')}${table(['Owner', 'Document', 'Expires', 'Days left'], r.expiring.map((e) => [e.owner, e.document, e.date.slice(0, 10), e.daysLeft]))}
${h2('Open workshop jobs')}${table(['Job', 'Truck', 'Issue', 'Days open'], r.workshop.jobs.map((j) => [j.jobNo, j.plate, j.issue, j.days]))}
${h2(`Fuel, last ${r.periodDays} day${r.periodDays > 1 ? 's' : ''}`)}<p style="font-size:13px;margin:4px 0">${r.fuel.fills} fills, ${Math.round(r.fuel.litres).toLocaleString("en-US")} litres, ${usd(r.fuel.costUsd)}</p>
<p style="font-size:11px;color:#8a94a1;margin-top:28px">Sent automatically every morning. Live positions from Frotcom.</p>
</div></body></html>`
}
