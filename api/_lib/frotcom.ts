/**
 * Frotcom API v2 client. Credentials come from server env only and never reach the browser.
 *   POST {base}/v2/authorize  { provider: "thirdparty", username, password }  ->  { token }
 *   GET  {base}/v2/<resource>?api_key=<token>
 */
import type { LivePosition, FleetAlert, AlertKind, AlertSeverity, TrackPoint, Zone, ZoneKind, DrivingScore, FuelSample } from './shared/types.js'

const BASE = () => (process.env.FROTCOM_API_URL || 'https://v2api.frotcom.com').replace(/\/$/, '')

export const frotcomConfigured = () => !!(process.env.FROTCOM_USERNAME && process.env.FROTCOM_PASSWORD)

let cached: { token: string; at: number } | null = null
// Frotcom expires tokens after 20 minutes without use
const TOKEN_TTL_MS = 15 * 60 * 1000

export class FrotcomError extends Error {
  constructor(message: string, public status?: number) { super(message) }
}

async function authorize(): Promise<string> {
  const r = await fetch(`${BASE()}/v2/authorize`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ provider: 'thirdparty', username: process.env.FROTCOM_USERNAME?.trim(), password: process.env.FROTCOM_PASSWORD?.trim() }),
  })
  const text = await r.text()
  if (!r.ok) throw new FrotcomError(`Frotcom refused the sign-in (HTTP ${r.status}). Check FROTCOM_USERNAME and FROTCOM_PASSWORD.`, r.status)
  let token = ''
  try {
    const j = JSON.parse(text)
    token = j.token ?? j.access_token ?? j.apiKey ?? j.api_key ?? (typeof j === 'string' ? j : '')
  } catch {
    token = text.replace(/"/g, '').trim()
  }
  if (!token) throw new FrotcomError('Frotcom sign-in returned no token.')
  cached = { token, at: Date.now() }
  return token
}

async function token(force = false) {
  if (!force && cached && Date.now() - cached.at < TOKEN_TTL_MS) return cached.token
  return authorize()
}

/** Call Frotcom, re-authorising once if the token has expired. */
async function frotcomRequest<T>(httpMethod: 'GET' | 'POST', path: string, params: Record<string, string> = {}, payload?: unknown): Promise<T> {
  if (!frotcomConfigured()) throw new FrotcomError('Frotcom credentials are not set.')
  for (let attempt = 0; attempt < 2; attempt++) {
    const t = await token(attempt > 0)
    const url = new URL(`${BASE()}${path.startsWith('/') ? path : '/' + path}`)
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
    url.searchParams.set('api_key', t)
    const r = await fetch(url, {
      method: httpMethod,
      headers: { accept: 'application/json', ...(payload !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: payload !== undefined ? JSON.stringify(payload) : undefined,
    })
    if ((r.status === 401 || r.status === 403) && attempt === 0) { cached = null; continue }
    if (!r.ok) throw new FrotcomError(`Frotcom ${path} answered HTTP ${r.status}`, r.status)
    const text = await r.text()
    return (text ? JSON.parse(text) : null) as T
  }
  throw new FrotcomError('Frotcom authorisation failed twice.')
}

/** GET a Frotcom resource. */
export const frotcomGet = <T = any>(path: string, params: Record<string, string> = {}) => frotcomRequest<T>('GET', path, params)

/** POST a read-only Frotcom query (alarm occurrences, eco-driving). Never used to change data. */
export const frotcomQuery = <T = any>(path: string, payload: unknown, params: Record<string, string> = {}) => frotcomRequest<T>('POST', path, params, payload)

// ── Normalising ────────────────────────────────────────────────
// Field names are matched against several candidates so the app keeps working if
// Frotcom's payload differs slightly. /api/frotcom/status shows a raw sample to tune this.

function pick(obj: any, paths: string[]): any {
  for (const p of paths) {
    const v = p.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj)
    if (v !== undefined && v !== null && v !== '') return v
  }
  return undefined
}

/** Frotcom date-times are UTC; some come without a zone suffix */
const iso = (v: any) => (v ? new Date(/Z$|[+-]\d\d:?\d\d$/.test(String(v)) ? v : `${v}Z`).toISOString() : undefined)

const num = (v: any) => (v === undefined || v === null || v === '' || isNaN(Number(v)) ? undefined : Number(v))

export function normalizeVehicle(raw: any): LivePosition | null {
  const lat = num(pick(raw, ['latitude', 'lat', 'lastPosition.latitude', 'lastPosition.lat', 'position.latitude', 'position.lat', 'location.latitude', 'location.lat', 'lastLocation.latitude', 'coordinates.latitude', 'gps.latitude']))
  const lng = num(pick(raw, ['longitude', 'lng', 'lon', 'lastPosition.longitude', 'lastPosition.lng', 'position.longitude', 'position.lng', 'location.longitude', 'location.lng', 'lastLocation.longitude', 'coordinates.longitude', 'gps.longitude']))
  const id = pick(raw, ['id', 'vehicleId', 'vehicle.id', 'objectId'])
  const plate = pick(raw, ['licensePlate', 'licencePlate', 'plate', 'registration', 'vehicle.licensePlate', 'name', 'description'])
  if (id === undefined && !plate) return null
  const ign = pick(raw, ['ignition', 'ignitionOn', 'isIgnitionOn', 'lastPosition.ignition', 'status.ignition', 'engineOn'])
  const driver = pick(raw, ['driver.name', 'driverName', 'currentDriver.name', 'driver'])
  const seen = pick(raw, ['lastCommunication', 'lastCommunicationDate', 'lastReport', 'lastPosition.date', 'lastPosition.timestamp', 'gpsDate', 'positionDate', 'timestamp', 'date', 'lastUpdate'])
  return {
    frotcomId: String(id ?? plate),
    plate: String(plate ?? id),
    lat: lat ?? NaN,
    lng: lng ?? NaN,
    speedKmh: num(pick(raw, ['speed', 'lastPosition.speed', 'position.speed', 'gpsSpeed', 'velocity'])) ?? 0,
    heading: num(pick(raw, ['heading', 'course', 'direction', 'lastPosition.heading', 'lastPosition.course'])),
    ignition: ign === undefined ? undefined : ign === true || ign === 1 || ign === '1' || String(ign).toLowerCase() === 'on' || String(ign).toLowerCase() === 'true',
    lastSeen: (seen && iso(seen)) || new Date(0).toISOString(),
    address: pick(raw, ['placeName', 'address', 'location.address', 'lastPosition.address', 'locationName', 'place', 'formattedAddress']),
    driverName: typeof driver === 'string' ? driver : undefined,
    odometerKm: num(pick(raw, ['odometerCanbus', 'odometerGps', 'odometer', 'mileage', 'totalDistance', 'lastPosition.odometer', 'canOdometer'])) || undefined,
    fuelLevelPct: num(pick(raw, ['fuelLevelPerc', 'fuelLevelPercentage', 'lastPosition.fuelLevel'])),
    stopMinutes: raw?.isStopped ? num(raw?.stopDuration) : undefined,
    placeName: pick(raw, ['placeName']),
  }
}

function asList(data: any): any[] {
  if (Array.isArray(data)) return data
  for (const k of ['vehicles', 'items', 'data', 'results', 'result']) if (Array.isArray(data?.[k])) return data[k]
  return []
}

/** Vehicles with last known position. Set FROTCOM_POSITIONS_PATH if positions live on another endpoint. */
export async function fetchLivePositions(): Promise<{ positions: LivePosition[]; raw: any[] }> {
  const raw = asList(await frotcomGet(process.env.FROTCOM_POSITIONS_PATH || '/v2/vehicles'))
  const positions = raw.map(normalizeVehicle).filter((p): p is LivePosition => !!p)
  return { positions, raw }
}

// ── Telemetry ──────────────────────────────────────────────────
// Endpoints follow the Frotcom v2 reference (v2api.frotcom.com/swagger/docs/v2).


export function alertKindOf(name: string): AlertKind {
  const n = name.toLowerCase()
  if (/fatigue|distraction|driving ?time|rest duration|working ?day|hos violation/.test(n)) return 'fatigue'
  if (/panic|accident|seat ?belt|collision|lane departure|incident/.test(n)) return 'safety'
  if (/engine ?overspeed|rpm/.test(n)) return 'harsh'
  if (/speed/.test(n)) return 'speeding'
  if (/harsh|abrupt|brak|accelerat|corner|behavio/.test(n)) return 'harsh'
  if (/idl/.test(n)) return 'idling'
  if (/area|zone|place|corridor|geofenc|route ?leg|country/.test(n)) return 'geofence'
  if (/fuel|adblue/.test(n)) return 'fuel'
  if (/stop|inactiv|mandatory|permitted period/.test(n)) return 'stop'
  if (/communicat|power|gps|tachograph|failure|battery|diagnostic|tire|tyre|temperature|oil/.test(n)) return 'device'
  return 'other'
}

function severityOf(name: any, kind: AlertKind): AlertSeverity {
  const n = String(name ?? '').toLowerCase()
  if (/crit|high|sever/.test(n)) return 'high'
  if (/med/.test(n)) return 'medium'
  if (/low|info/.test(n)) return 'low'
  if (['safety', 'fatigue', 'fuel'].includes(kind)) return 'high'
  if (['speeding', 'harsh', 'device'].includes(kind)) return 'medium'
  return 'low'
}

let alarmNames: { at: number; map: Map<number, string> } | null = null
async function alarmTypeNames(): Promise<Map<number, string>> {
  if (alarmNames && Date.now() - alarmNames.at < 6 * 3600_000) return alarmNames.map
  const map = new Map<number, string>()
  try {
    const list = asList(await frotcomGet('/v2/localization/alarms/en'))
    for (const x of list) if (x?.id !== undefined && x?.name) map.set(Number(x.id), String(x.name))
  } catch { /* names fall back to the alarm definition name */ }
  alarmNames = { at: Date.now(), map }
  return map
}

export async function fetchAlerts(from: string, to: string): Promise<FleetAlert[]> {
  const names = await alarmTypeNames()
  const res = await frotcomQuery<any>('/v2/alarms/occurrencesextended', { from, to }).catch(() => frotcomQuery<any>('/v2/alarms/occurrences', { from, to }))
  const list: any[] = Array.isArray(res?.occurrences) ? res.occurrences : asList(res)
  return list.map((o): FleetAlert => {
    const typeName = names.get(Number(o.typeId)) ?? ''
    const name = String(o.definitionName || o.tagName || typeName || 'Alarm')
    const kind = alertKindOf(`${typeName} ${name}`)
    const details = (Array.isArray(o.details) ? o.details : [])
      .sort((a: any, b: any) => (a.order ?? 0) - (b.order ?? 0))
      .map((d: any) => ({ label: String(d.name ?? ''), value: String(d.shortValue ?? d.value ?? '') }))
      .filter((d: any) => d.label && d.value)
    for (const info of Array.isArray(o.information) ? o.information : []) if (info) details.push({ label: '', value: String(info) })
    return {
      id: String(o.id),
      kind,
      name,
      severity: severityOf(o.severityName, kind),
      frotcomVehicleId: o.vehicleId !== undefined ? String(o.vehicleId) : undefined,
      plate: String(o.licensePlate ?? ''),
      driverName: o.driverName || undefined,
      startedAt: iso(o.started) ?? new Date().toISOString(),
      endedAt: iso(o.ended),
      lat: num(o.startLatitude),
      lng: num(o.startLongitude),
      place: o.placeNameStart || o.addressNameStart || undefined,
      details,
    }
  })
}

export async function fetchHistory(vehicleId: string, from: string, to: string): Promise<TrackPoint[]> {
  const list = asList(await frotcomGet(`/v2/vehicles/${encodeURIComponent(vehicleId)}/locations`, { df: from, dt: to, allPositions: 'true' }))
  return list
    .filter((p) => p?.isValidGps !== false && Number.isFinite(Number(p?.latitude)) && Number.isFinite(Number(p?.longitude)))
    .map((p): TrackPoint => ({
      at: iso(p.timeStamp ?? p.timestamp) ?? '',
      lat: Number(p.latitude),
      lng: Number(p.longitude),
      speedKmh: num(p.speed) ?? 0,
      ignition: p.isIgnitionOn ?? p.ignition,
      odometerKm: num(p.odometerCanbus) || num(p.odometerGps),
      refuelling: !!p.isRefueling,
    }))
    .sort((a, b) => a.at.localeCompare(b.at))
}

function zoneKindOf(text: string): ZoneKind {
  const n = text.toLowerCase()
  if (/border|fronti|tunduma|nakonde|kasumbalesa|chirundu|kazungula|namanga|rusumo|mutukula|customs/.test(n)) return 'border'
  if (/yard|depot|base|parking|office|garage|workshop|hq/.test(n)) return 'yard'
  if (/fuel|petrol|filling|station|diesel/.test(n)) return 'fuel'
  if (/client|customer|mine|warehouse|plant|site|port|factory|loading|offload/.test(n)) return 'customer'
  return 'other'
}

export async function fetchZones(): Promise<Zone[]> {
  const list = asList(await frotcomGet('/v2/areas/places', { geometry: 'true' }))
  return list
    .filter((a) => !a?.isDeleted && Number.isFinite(Number(a?.latitude)) && Number.isFinite(Number(a?.longitude)))
    .map((a): Zone => {
      const ring = a?.geometryGeoJSON?.geometry?.coordinates?.[0]
      const polygon = Array.isArray(ring) && a.geometryType === 'polygon' ? ring.map((c: number[]) => [c[1], c[0]] as [number, number]) : undefined
      return {
        id: `fc-${a.id}`,
        name: String(a.name ?? `Place ${a.id}`),
        kind: zoneKindOf(`${a.typeName ?? ''} ${a.name ?? ''}`),
        lat: Number(a.latitude),
        lng: Number(a.longitude),
        radiusM: num(a.radius) || 500,
        polygon,
        source: 'frotcom',
      }
    })
}

export async function fetchDriving(from: string, to: string, groupBy: 'driver' | 'vehicle'): Promise<DrivingScore[]> {
  const list = asList(await frotcomQuery('/v2/ecodriving/calculate', { from, to, groupBy }, { includeBrakeStrokesIdlingConsumption: 'true' }))
  const raw = list.map((x) => num(x.scoreCustomized) ?? num(x.score) ?? 0)
  const scale = raw.length && Math.max(...raw) <= 10 ? 10 : 1
  const n = (v: any) => num(v) ?? 0
  return list.map((x, i): DrivingScore => {
    const km = num(x.mileageCanbus) || num(x.mileageGps) || n(x.mileage)
    // drivingTime units are not documented: pick the reading that gives a believable average speed
    const t = n(x.drivingTime)
    const hours = [t / 3600, t / 60, t].find((h) => h > 0 && km / h > 4 && km / h < 120) ?? t / 3600
    return {
      key: String(groupBy === 'driver' ? x.driverId ?? x.driverName ?? i : x.vehicleId ?? x.licensePlate ?? i),
      driverName: x.driverName || (Array.isArray(x.drivers) ? x.drivers.join(', ') : undefined),
      plate: x.licensePlate || (Array.isArray(x.vehicles) ? x.vehicles.join(', ') : undefined),
      score: Math.round(raw[i] * scale),
      mileageKm: Math.round(km),
      drivingHours: Math.round(hours * 10) / 10,
      avgConsumption: num(x.averageConsumption),
      idlePct: num(x.idleTimePerc),
      maxSpeed: num(x.maxSpeed),
      speeding: Math.round(n(x.speedingOccurrences)),
      harshBraking: Math.round(n(x.lowSpeedBrakingOccurrencesAbsolute) + n(x.highSpeedBrakingOccurrencesAbsolute)),
      harshAccel: Math.round(n(x.lowSpeedAccelerationOccurrencesAbsolute) + n(x.highSpeedAccelerationOccurrencesAbsolute)),
      harshCornering: Math.round(n(x.harshCorneringOccurrencesAbsolute)),
      idling: Math.round(n(x.idlingOccurrencesAbsolute)),
      highRpm: Math.round(n(x.highRPMOccurrencesAbsolute)),
    }
  })
}

export async function fetchFuel(vehicleId: string, from: string, to: string): Promise<FuelSample[]> {
  const list = asList(await frotcomGet(`/v2/vehicles/${encodeURIComponent(vehicleId)}/fuel`, { df: from, dt: to }))
  return list
    .map((f): FuelSample => ({ at: iso(f.timeStamp ?? f.timestamp) ?? '', litres: num(f.level), pct: num(f.levelPerc) }))
    .filter((f) => f.at)
    .sort((a, b) => a.at.localeCompare(b.at))
}
