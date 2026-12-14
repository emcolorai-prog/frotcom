/**
 * Simulated telemetry used until Frotcom is connected. It follows each trip's stage history,
 * so the live map, route history, alerts, driver scores and fuel levels all tell the same story.
 * The shapes match the normalised Frotcom data, so pages need no changes when real data arrives.
 */
import type { DrivingScore, Driver, FleetAlert, FuelSample, TrackPoint, Trip, Vehicle, AlertKind, AlertSeverity } from '@shared/types'
import { PLACES, fractionOf, pointAlong, routeLengthKm, tripRoute } from './geo'

const MIN = 60_000
const H = 3_600_000
const DAY = 86_400_000
const EAT = 3 * H // East Africa Time, UTC+3

export function hash(s: string) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

export function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// ── Driving hours ─────────────────────────────────────────────
// Trucks drive in daylight with a fuel stop and a lunch break; nights are spent parked.
const WINDOWS: [number, number][] = [[5.5, 9.6], [10.0, 12.5], [13.25, 19.5]]

/** Start of the East Africa day containing t (as a UTC timestamp). */
export const eatDayStart = (t: number) => Math.floor((t + EAT) / DAY) * DAY - EAT

export function isDrivingTime(t: number) {
  const h = ((t + EAT) % DAY) / H
  return WINDOWS.some(([a, b]) => h >= a && h < b)
}

/** Milliseconds of driving time between a and b. */
function drivingMs(a: number, b: number) {
  if (b <= a) return 0
  let total = 0
  for (let day = eatDayStart(a); day < b; day += DAY) {
    for (const [s, e] of WINDOWS) {
      const lo = Math.max(a, day + s * H)
      const hi = Math.min(b, day + e * H)
      if (hi > lo) total += hi - lo
    }
  }
  return total
}

// ── Where a truck is at a given moment ───────────────────────
const routePlace = (place?: string) => (!place ? undefined : /tunduma|nakonde/i.test(place) ? 'Tunduma' : /kasumbalesa/i.test(place) ? 'Kasumbalesa' : place)
const BORDER_POINTS = ['Tunduma', 'Kasumbalesa']
const OPEN_SPEED_KMH = 58

interface Span { start: number; end: number; f0: number; f1: number; moving: boolean; open: boolean; returning: boolean }
interface Plan { route: string[]; lengthKm: number; spans: Span[]; start: number; end: number }

const planCache = new Map<string, Plan>()

function planOf(t: Trip, now: number): Plan {
  const key = `${t.id}|${t.history.length}|${t.stage}|${Math.floor(now / (10 * MIN))}`
  const hit = planCache.get(key)
  if (hit) return hit
  const route = tripRoute(t.origin, t.destination)
  const lengthKm = routeLengthKm(route)
  const fr = (p?: string) => {
    const name = routePlace(p)
    return name && route.includes(name) ? fractionOf(route, name) : undefined
  }
  const spans: Span[] = []
  const ev = t.history.length ? t.history : [{ stage: t.stage, at: t.createdAt }]
  let f = 0
  for (let i = 0; i < ev.length; i++) {
    const e = ev[i] as Trip['history'][number]
    const a = new Date(e.at).getTime()
    const next = ev[i + 1] as Trip['history'][number] | undefined
    const b = next ? new Date(next.at).getTime() : Infinity
    switch (e.stage) {
      case 'transit': {
        let target = 1
        if (next?.stage === 'border') target = fr(next.place) ?? 0.5
        else if (!next) target = BORDER_POINTS.map((p) => (route.includes(p) ? fractionOf(route, p) : 2)).filter((x) => x > f + 0.01).sort((x, y) => x - y)[0] ?? 1
        target = Math.min(target, 1)
        spans.push({ start: a, end: b, f0: f, f1: target, moving: true, open: !next, returning: false })
        f = target
        break
      }
      case 'border':
        f = fr(e.place) ?? f
        spans.push({ start: a, end: b, f0: f, f1: f, moving: false, open: false, returning: false })
        break
      case 'offloading':
      case 'pod':
        f = 1
        spans.push({ start: a, end: b, f0: 1, f1: 1, moving: false, open: false, returning: false })
        break
      case 'returning':
        spans.push({ start: a, end: b, f0: 1, f1: 0, moving: true, open: !next, returning: true })
        f = 0
        break
      default:
        f = e.stage === 'completed' || e.stage === 'cancelled' ? 0 : f
        spans.push({ start: a, end: b, f0: f, f1: f, moving: false, open: false, returning: false })
    }
  }
  const plan = { route, lengthKm, spans, start: spans[0]?.start ?? now, end: t.closedAt ? new Date(t.closedAt).getTime() : Infinity }
  if (planCache.size > 2000) planCache.clear()
  planCache.set(key, plan)
  return plan
}

export interface SimPosition { lat: number; lng: number; heading: number; speedKmh: number; moving: boolean; f: number; trip?: Trip }

function fractionAt(plan: Plan, t: number): { f: number; moving: boolean; returning: boolean } {
  const s = plan.spans.find((x) => t >= x.start && t < x.end) ?? plan.spans[plan.spans.length - 1]
  if (!s) return { f: 0, moving: false, returning: false }
  if (!s.moving) return { f: s.f1, moving: false, returning: false }
  const dir = s.f1 >= s.f0 ? 1 : -1
  if (s.open) {
    // The trip is still marked on the road: pace it so the truck is still approaching
    // its next stop now, instead of arriving early and waiting there.
    const legKm = Math.abs(s.f1 - s.f0) * plan.lengthKm
    const hoursSoFar = drivingMs(s.start, Date.now()) / H
    const kmh = Math.min(OPEN_SPEED_KMH, legKm / (hoursSoFar * 1.08 + 3))
    const travelled = (drivingMs(s.start, t) / H) * kmh / plan.lengthKm
    const cap = Math.abs(s.f1 - s.f0) - 0.004
    // reached the queue before the next border: wait there
    if (travelled >= cap) return { f: s.f0 + dir * Math.max(cap, 0), moving: false, returning: s.returning }
    return { f: s.f0 + dir * travelled, moving: isDrivingTime(t), returning: s.returning }
  }
  const total = drivingMs(s.start, s.end)
  const done = total ? drivingMs(s.start, t) / total : 1
  return { f: s.f0 + (s.f1 - s.f0) * done, moving: isDrivingTime(t) && total > 0, returning: s.returning }
}

function yard(truck: Vehicle): SimPosition {
  const h = hash(truck.id)
  const [lat, lng] = PLACES['Dar es Salaam']
  return { lat: lat - 0.035 + (h % 100) / 9000, lng: lng - 0.03 + ((h >> 8) % 100) / 9000, heading: 0, speedKmh: 0, moving: false, f: 0 }
}

/** The trip a truck was running at time t, if any. */
export function tripAt(truck: Vehicle, trips: Trip[], t: number): Trip | undefined {
  let best: Trip | undefined
  for (const x of trips) {
    if (x.truckId !== truck.id || x.stage === 'planned' || x.stage === 'cancelled') continue
    const start = new Date(x.history[0]?.at ?? x.createdAt).getTime()
    const end = x.closedAt ? new Date(x.closedAt).getTime() : Infinity
    if (start <= t && t < end && (!best || start > new Date(best.history[0]?.at ?? best.createdAt).getTime())) best = x
  }
  return best
}

export function positionAt(truck: Vehicle, trips: Trip[], t: number): SimPosition {
  const trip = tripAt(truck, trips, t)
  if (!trip) return yard(truck)
  const plan = planOf(trip, Date.now())
  const { f, moving, returning } = fractionAt(plan, t)
  if (f <= 0.0005 && !moving) return { ...yard(truck), trip }
  const p = pointAlong(plan.route, f)
  const h = hash(truck.id)
  const jitter = ((h % 100) - 50) / 9000
  const cruise = 56 + (h % 17)
  const speed = moving ? Math.max(18, Math.round(cruise + 9 * Math.sin(t / (17 * MIN) + h) + 4 * Math.sin(t / (3 * MIN) + h / 7))) : 0
  return { lat: p.at[0] + jitter, lng: p.at[1] + jitter, heading: returning ? (p.heading + 180) % 360 : p.heading, speedKmh: speed, moving, f, trip }
}

// ── Route history ─────────────────────────────────────────────

export function simHistory(truck: Vehicle, trips: Trip[], from: number, to: number): TrackPoint[] {
  const end = Math.min(to, Date.now())
  const out: TrackPoint[] = []
  let lastStill = -Infinity
  let wasMoving = false
  for (let t = from; t <= end; t += 2 * MIN) {
    const p = positionAt(truck, trips, t)
    if (p.moving || wasMoving || t - lastStill >= 30 * MIN) {
      out.push({ at: new Date(t).toISOString(), lat: p.lat, lng: p.lng, speedKmh: p.speedKmh, ignition: p.moving })
      if (!p.moving) lastStill = t
    }
    wasMoving = p.moving
  }
  return out
}

// ── Alerts ────────────────────────────────────────────────────

function driverFactor(driverId?: string) {
  return 0.35 + (hash(driverId ?? 'none') % 125) / 100 // 0.35 .. 1.6
}

function randomDrivingTime(r: () => number, day: number) {
  const [a, b] = WINDOWS[Math.floor(r() * WINDOWS.length)]
  return day + (a + r() * (b - a)) * H
}

const fmtMin = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${Math.round(m % 60)} min` : `${Math.round(m)} min`)

export function simAlerts(trucks: Vehicle[], trips: Trip[], drivers: Driver[], from: number, to: number, offline: { truck: Vehicle; lastSeen: string }[] = []): FleetAlert[] {
  const now = Date.now()
  const end = Math.min(to, now)
  const start = Math.max(from, end - 31 * DAY)
  const name = (id?: string) => drivers.find((d) => d.id === id)?.name
  const out: FleetAlert[] = []
  const push = (truck: Vehicle, t: number, kind: AlertKind, label: string, severity: AlertSeverity, details: FleetAlert['details'], durMin = 0, p = positionAt(truck, trips, t)) => {
    if (t < start || t > end) return
    out.push({
      id: `sim-${truck.id}-${Math.round(t / 1000)}-${kind}`,
      kind,
      name: label,
      severity,
      frotcomVehicleId: `demo-${truck.id}`,
      plate: truck.plate,
      driverName: name(p.trip?.driverId ?? truck.driverId),
      startedAt: new Date(t).toISOString(),
      endedAt: durMin ? new Date(Math.min(t + durMin * MIN, now)).toISOString() : undefined,
      lat: p.lat,
      lng: p.lng,
      details,
    })
  }

  for (const truck of trucks) {
    for (let day = eatDayStart(start); day <= end; day += DAY) {
      const r = rng(hash(truck.id) ^ Math.floor(day / DAY))
      const trip = tripAt(truck, trips, day + 12 * H)
      if (!trip) continue
      const k = driverFactor(trip.driverId)
      const moving = (t: number) => positionAt(truck, trips, t).moving

      const speeding = Math.floor(r() * 3.4 * k)
      for (let i = 0; i < speeding; i++) {
        const t = randomDrivingTime(r, day)
        if (!moving(t)) continue
        const v = 82 + Math.floor(r() * (14 + 10 * k))
        push(truck, t, 'speeding', 'Speeding over 80 km/h', v >= 95 ? 'high' : 'medium', [
          { label: 'Top speed', value: `${v} km/h` },
          { label: 'Limit', value: '80 km/h' },
          { label: 'Duration', value: fmtMin(1 + r() * 6) },
        ], 2)
      }
      const braking = Math.floor(r() * 2 * k)
      for (let i = 0; i < braking; i++) {
        const t = randomDrivingTime(r, day)
        if (!moving(t)) continue
        push(truck, t, 'harsh', 'Harsh braking', 'medium', [
          { label: 'Deceleration', value: `${(0.36 + r() * 0.2).toFixed(2)} g` },
          { label: 'Speed before', value: `${55 + Math.floor(r() * 25)} km/h` },
        ])
      }
      const accel = Math.floor(r() * 1.3 * k)
      for (let i = 0; i < accel; i++) {
        const t = randomDrivingTime(r, day)
        if (!moving(t)) continue
        push(truck, t, 'harsh', 'Harsh acceleration', 'low', [{ label: 'Acceleration', value: `${(0.3 + r() * 0.15).toFixed(2)} g` }])
      }
      if (r() < 0.45 * k) {
        const t = day + (12.5 + r() * 0.4) * H
        const m = 22 + r() * 55
        if (moving(t - 10 * MIN)) push(truck, t, 'idling', 'Engine idling', m > 45 ? 'medium' : 'low', [{ label: 'Idling time', value: fmtMin(m) }, { label: 'Fuel used', value: `${(m * 0.05).toFixed(1)} L` }], m)
      }
      if (r() < 0.07 * k) {
        const t = day + (16 + r() * 3) * H
        if (moving(t)) push(truck, t, 'fatigue', 'Continuous driving over 4 h 30 min', 'high', [{ label: 'Driving without break', value: fmtMin(275 + r() * 70) }])
      }
      if (r() < 0.06 * k) {
        const t = day + (20.5 + r() * 2) * H
        const p = positionAt(truck, trips, t)
        if (p.trip && p.f > 0.03 && p.f < 0.97) {
          const m = 120 + r() * 300
          push(truck, t, 'stop', 'Stop outside an authorised place', 'medium', [{ label: 'Stopped for', value: fmtMin(m) }], m, p)
        }
      }
      for (const drop of fuelDropsOn(truck, day)) {
        push(truck, drop.at, 'fuel', 'Sudden fuel level drop', 'high', [{ label: 'Fuel lost', value: `${drop.litres} L` }, { label: 'Engine', value: 'Off' }])
      }
    }

    // Zone entries and exits, from the trip stage history
    for (const trip of trips.filter((x) => x.truckId === truck.id)) {
      trip.history.forEach((e, i) => {
        const at = new Date(e.at).getTime()
        const next = trip.history[i + 1]
        if (e.stage === 'border' && e.place) {
          const zone = routePlace(e.place)
          push(truck, at, 'geofence', `Entered ${zone} border`, 'low', [{ label: 'Zone', value: `${zone} border` }])
          if (next) push(truck, new Date(next.at).getTime(), 'geofence', `Left ${zone} border`, 'low', [{ label: 'Zone', value: `${zone} border` }, { label: 'Time inside', value: fmtMin((new Date(next.at).getTime() - at) / MIN) }])
        }
        if (e.stage === 'transit' && i > 0 && trip.history[i - 1].stage === 'documents') push(truck, at, 'geofence', `Left ${trip.origin} yard`, 'low', [{ label: 'Zone', value: `${trip.origin} yard` }])
        if (e.stage === 'completed') push(truck, at, 'geofence', `Arrived at ${trip.origin} yard`, 'low', [{ label: 'Zone', value: `${trip.origin} yard` }])
      })
    }
  }

  for (const o of offline) {
    const t = new Date(o.lastSeen).getTime() + 15 * MIN
    if (t >= start && t <= end) push(o.truck, t, 'device', 'GPS communication lost', 'high', [{ label: 'Last report', value: new Date(o.lastSeen).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) }])
  }

  return out.sort((a, b) => b.startedAt.localeCompare(a.startedAt))
}

// ── Fuel ──────────────────────────────────────────────────────

export const TANK_LITRES = 600
const L_PER_KM = 0.36

/** Suspicious fuel drops (theft) on a given day; shared by the fuel and alert simulations. */
function fuelDropsOn(truck: Vehicle, day: number): { at: number; litres: number }[] {
  const r = rng(hash(truck.id + 'fuel') ^ Math.floor(day / DAY))
  if (r() > 0.02) return []
  return [{ at: day + (22 + r() * 4) * H, litres: 60 + Math.floor(r() * 110) }]
}

export function simFuel(truck: Vehicle, trips: Trip[], from: number, to: number): FuelSample[] {
  const end = Math.min(to, Date.now())
  const warm = from - 4 * DAY
  const h = hash(truck.id)
  let level = 260 + (h % 280)
  let prev = positionAt(truck, trips, warm)
  const out: FuelSample[] = []
  const drops = new Map<number, number>()
  for (let day = eatDayStart(warm); day <= end; day += DAY) for (const d of fuelDropsOn(truck, day)) drops.set(Math.floor(d.at / H), d.litres)
  for (let t = warm; t <= end; t += H) {
    const p = positionAt(truck, trips, t)
    // at most one hour of highway driving per step, so compressed demo timelines do not look like theft
    const km = Math.min(85, Math.abs(p.f - prev.f) * (p.trip ? planOf(p.trip, Date.now()).lengthKm : 0))
    level -= km * L_PER_KM
    // refuel at the next stop once the tank runs low, or before leaving the yard
    if ((level < 170 && !p.moving) || (level < 380 && p.f === 0 && p.trip && p.trip.stage !== 'completed' && !prev.moving)) level = TANK_LITRES * (0.9 + (h % 9) / 100)
    const drop = drops.get(Math.floor(t / H))
    if (drop && !p.moving) level -= drop
    level = Math.max(25, Math.min(TANK_LITRES, level))
    if (t >= from) out.push({ at: new Date(t).toISOString(), litres: Math.round(level), pct: Math.round((level / TANK_LITRES) * 100) })
    prev = p
  }
  return out
}

// ── Driver behaviour ──────────────────────────────────────────

export function simDriving(trucks: Vehicle[], trips: Trip[], drivers: Driver[], from: number, to: number, by: 'driver' | 'vehicle'): DrivingScore[] {
  const end = Math.min(to, Date.now())
  const alerts = simAlerts(trucks, trips, drivers, from, end)
  const rows = new Map<string, DrivingScore & { _factor: number[] }>()
  const row = (key: string, init: Partial<DrivingScore>) => {
    let r = rows.get(key)
    if (!r) {
      r = { key, score: 0, mileageKm: 0, drivingHours: 0, speeding: 0, harshBraking: 0, harshAccel: 0, harshCornering: 0, idling: 0, highRpm: 0, maxSpeed: 0, _factor: [], ...init }
      rows.set(key, r)
    }
    return r
  }
  const driverName = (id?: string) => drivers.find((d) => d.id === id)?.name

  for (const truck of trucks) {
    let prev = positionAt(truck, trips, from)
    for (let t = from + H; t <= end; t += H) {
      const p = positionAt(truck, trips, t)
      if (p.trip) {
        const km = Math.abs(p.f - prev.f) * planOf(p.trip, Date.now()).lengthKm
        if (km > 0 || p.moving) {
          const key = by === 'driver' ? p.trip.driverId : truck.id
          const r = row(key, by === 'driver' ? { driverName: driverName(p.trip.driverId) } : { plate: truck.plate })
          r.mileageKm += km
          if (p.moving) r.drivingHours += 1
          r._factor.push(driverFactor(p.trip.driverId))
          if (by === 'driver' && !r.plate) r.plate = truck.plate
          if (by === 'vehicle' && !r.driverName) r.driverName = driverName(p.trip.driverId)
        }
      }
      prev = p
    }
  }

  for (const a of alerts) {
    const truck = trucks.find((x) => `demo-${x.id}` === a.frotcomVehicleId)
    if (!truck) continue
    const trip = tripAt(truck, trips, new Date(a.startedAt).getTime())
    const key = by === 'driver' ? trip?.driverId : truck.id
    const r = key ? rows.get(key) : undefined
    if (!r) continue
    if (a.kind === 'speeding') {
      r.speeding++
      r.maxSpeed = Math.max(r.maxSpeed ?? 0, parseInt(a.details[0]?.value ?? '0'))
    } else if (a.name === 'Harsh braking') r.harshBraking++
    else if (a.name === 'Harsh acceleration') r.harshAccel++
    else if (a.kind === 'idling') r.idling++
  }

  return [...rows.values()]
    .filter((r) => r.mileageKm > 50)
    .map(({ _factor, ...r }) => {
      const k = _factor.reduce((s, x) => s + x, 0) / Math.max(1, _factor.length)
      const per100 = (r.speeding * 1 + r.harshBraking * 1.5 + r.harshAccel * 1 + r.idling * 0.5) / (r.mileageKm / 100)
      return {
        ...r,
        mileageKm: Math.round(r.mileageKm),
        score: Math.round(Math.max(35, Math.min(99, 100 - per100 * 48))),
        avgConsumption: Math.round((32.5 + k * 4.5) * 10) / 10,
        idlePct: Math.round((4 + k * 6) * 10) / 10,
        harshCornering: Math.round(r.harshAccel * 0.4),
        highRpm: Math.round(r.harshAccel * 0.6),
        maxSpeed: r.maxSpeed || 78 + Math.round(k * 2),
      }
    })
}
