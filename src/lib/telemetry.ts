/**
 * Telemetry hooks. With Frotcom credentials on the server they read /api/frotcom/telemetry;
 * before that they return the simulation from ./sim, in exactly the same shape.
 */
import { useEffect, useMemo, useState } from 'react'
import type { DrivingScore, FleetAlert, FuelSample, TelemetryKind, TelemetryResponse, TrackPoint, Vehicle, Zone } from '@shared/types'
import { normalizePlate } from '@shared/util'
import { api } from './api'
import { useLiveStore, useFleetLive, type TruckLive } from './live'
import { useStore } from './store'
import { PLACES } from './geo'
import { simAlerts, simDriving, simFuel, simHistory } from './sim'

const cache = new Map<string, { at: number; res: TelemetryResponse<any> }>()

interface Result<T> {
  data: T | undefined
  loading: boolean
  error?: string
  source: 'frotcom' | 'demo'
  fetchedAt?: string
  reload(): void
}

/** Live-feed readiness: true once we know whether Frotcom is configured. */
function useFeedState() {
  const feed = useLiveStore((s) => s.feed)
  useEffect(() => { if (!feed) void useLiveStore.getState().refresh() }, [feed])
  return { ready: !!feed, configured: !!feed?.configured }
}

function useTelemetry<T>(kind: TelemetryKind, params: Record<string, string | undefined>, simulate: () => T, simDeps: unknown[], opts: { ttlMs?: number; pollMs?: number; skip?: boolean } = {}): Result<T> {
  const { ready, configured } = useFeedState()
  const qs = new URLSearchParams(Object.entries({ kind, ...params }).filter(([, v]) => v !== undefined) as [string, string][]).toString()
  const key = qs
  const [state, setState] = useState<{ key: string; res?: TelemetryResponse<T>; loading: boolean }>({ key: '', loading: false })
  const [tick, setTick] = useState(0)
  const ttl = opts.ttlMs ?? 60_000

  useEffect(() => {
    if (!ready || !configured || opts.skip) return
    let cancelled = false
    const load = async (force = false) => {
      const hit = cache.get(key)
      if (hit && !force && Date.now() - hit.at < ttl) { setState({ key, res: hit.res, loading: false }); return }
      setState((s) => ({ key, res: s.key === key ? s.res : undefined, loading: true }))
      try {
        const res = await api<TelemetryResponse<T>>(`/api/frotcom/telemetry?${qs}`)
        cache.set(key, { at: Date.now(), res })
        if (!cancelled) setState({ key, res, loading: false })
      } catch (e: any) {
        if (!cancelled) setState({ key, res: { ok: false, configured: true, data: [] as unknown as T, error: e?.message, fetchedAt: new Date().toISOString() }, loading: false })
      }
    }
    void load(tick > 0)
    const timer = opts.pollMs ? setInterval(() => void load(true), opts.pollMs) : undefined
    return () => { cancelled = true; if (timer) clearInterval(timer) }
  }, [key, ready, configured, opts.skip, tick])

  // Simulated data refreshes once a minute so it moves like a live feed
  const minute = useMinute()
  const simulated = useMemo(() => (ready && !configured && !opts.skip ? simulate() : undefined), [ready, configured, opts.skip, minute, ...simDeps])

  if (!configured) return { data: simulated, loading: !ready, source: 'demo', fetchedAt: new Date(minute * 60_000).toISOString(), reload: () => setTick((x) => x + 1) }
  const res = state.key === key ? state.res : undefined
  return { data: res?.ok ? res.data : undefined, loading: state.loading || !res, error: res?.error, source: 'frotcom', fetchedAt: res?.fetchedAt, reload: () => setTick((x) => x + 1) }
}

function useMinute() {
  const [m, setM] = useState(() => Math.floor(Date.now() / 60_000))
  useEffect(() => {
    const t = setInterval(() => setM(Math.floor(Date.now() / 60_000)), 15_000)
    return () => clearInterval(t)
  }, [])
  return m
}

const activeTrucks = (vehicles: Vehicle[]) => vehicles.filter((v) => v.kind === 'truck' && v.status !== 'retired')

// ── Public hooks ──────────────────────────────────────────────

export function useAlerts(from: number, to?: number, opts: { pollMs?: number } = {}) {
  const vehicles = useStore((s) => s.vehicles)
  const trips = useStore((s) => s.trips)
  const drivers = useStore((s) => s.drivers)
  const live = useFleetLive()
  const offline = live.rows.filter((r) => r.motion === 'offline' && r.pos).map((r) => ({ truck: r.truck, lastSeen: r.pos!.lastSeen }))
  // Round "from" to the minute so cache keys stay stable
  const f = Math.floor(from / 60_000) * 60_000
  return useTelemetry<FleetAlert[]>(
    'alerts',
    { from: new Date(f).toISOString(), to: to ? new Date(to).toISOString() : undefined },
    () => simAlerts(activeTrucks(vehicles), trips, drivers, f, to ?? Date.now(), offline),
    [vehicles, trips, drivers, f, to, offline.length],
    { pollMs: opts.pollMs ?? 60_000 },
  )
}

export function useHistory(truck: TruckLive | undefined, from: number, to: number) {
  const trips = useStore((s) => s.trips)
  const vehicleId = truck?.pos?.frotcomId ?? truck?.truck.frotcomId
  return useTelemetry<TrackPoint[]>(
    'history',
    { vehicle: vehicleId, from: new Date(from).toISOString(), to: new Date(to).toISOString() },
    () => (truck ? simHistory(truck.truck, trips, from, to) : []),
    [truck?.truck.id, trips, from, to],
    { skip: !truck, ttlMs: to < Date.now() - 3_600_000 ? 3_600_000 : 60_000 },
  )
}

export function useDriving(from: number, to: number, by: 'driver' | 'vehicle') {
  const vehicles = useStore((s) => s.vehicles)
  const trips = useStore((s) => s.trips)
  const drivers = useStore((s) => s.drivers)
  return useTelemetry<DrivingScore[]>(
    'driving',
    { from: new Date(from).toISOString(), to: new Date(to).toISOString(), by },
    () => simDriving(activeTrucks(vehicles), trips, drivers, from, to, by),
    [vehicles, trips, drivers, from, to, by],
    { ttlMs: 10 * 60_000 },
  )
}

export function useFuelSamples(truck: TruckLive | undefined, from: number, to: number) {
  const trips = useStore((s) => s.trips)
  const vehicleId = truck?.pos?.frotcomId ?? truck?.truck.frotcomId
  return useTelemetry<FuelSample[]>(
    'fuel',
    { vehicle: vehicleId, from: new Date(from).toISOString(), to: new Date(to).toISOString() },
    () => (truck ? simFuel(truck.truck, trips, from, to) : []),
    [truck?.truck.id, trips, from, to],
    { skip: !truck, ttlMs: 5 * 60_000 },
  )
}

// ── Zones (geofences) ─────────────────────────────────────────

/** Zones every corridor operator needs; Frotcom places are added on top once connected. */
export const BUILTIN_ZONES: Zone[] = [
  { id: 'z-tunduma', name: 'Tunduma / Nakonde border', kind: 'border', lat: -9.312, lng: 32.762, radiusM: 4000, source: 'builtin' },
  { id: 'z-kasumbalesa', name: 'Kasumbalesa border', kind: 'border', lat: PLACES.Kasumbalesa[0], lng: PLACES.Kasumbalesa[1], radiusM: 4000, source: 'builtin' },
  { id: 'z-dar', name: 'Dar es Salaam yard', kind: 'yard', lat: PLACES['Dar es Salaam'][0] - 0.03, lng: PLACES['Dar es Salaam'][1] - 0.025, radiusM: 6000, source: 'builtin' },
  ...['Lubumbashi', 'Kolwezi', 'Likasi', 'Ndola', 'Kitwe', 'Chingola', 'Solwezi', 'Lusaka'].map((n): Zone => ({ id: `z-${n.toLowerCase()}`, name: `${n} offloading`, kind: 'customer', lat: PLACES[n][0], lng: PLACES[n][1], radiusM: 12000, source: 'builtin' })),
  { id: 'z-mbeya-fuel', name: 'Mbeya fuel stop', kind: 'fuel', lat: PLACES.Mbeya[0], lng: PLACES.Mbeya[1], radiusM: 5000, source: 'builtin' },
  { id: 'z-kapiri-fuel', name: 'Kapiri Mposhi fuel stop', kind: 'fuel', lat: PLACES['Kapiri Mposhi'][0], lng: PLACES['Kapiri Mposhi'][1], radiusM: 5000, source: 'builtin' },
]

export function useZones() {
  const res = useTelemetry<Zone[]>('zones', {}, () => [], [], { ttlMs: 30 * 60_000 })
  const zones = useMemo(() => {
    const fromFrotcom = res.data ?? []
    const names = new Set(fromFrotcom.map((z) => z.name.toLowerCase()))
    return [...fromFrotcom, ...BUILTIN_ZONES.filter((z) => !names.has(z.name.toLowerCase()))]
  }, [res.data])
  return { ...res, data: zones }
}

function metres(aLat: number, aLng: number, bLat: number, bLng: number) {
  const r = Math.PI / 180
  const h = Math.sin(((bLat - aLat) * r) / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(((bLng - aLng) * r) / 2) ** 2
  return 12_742_000 * Math.asin(Math.sqrt(h))
}

function inPolygon(lat: number, lng: number, ring: [number, number][]) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [yi, xi] = ring[i]
    const [yj, xj] = ring[j]
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

export function zoneAt(lat: number, lng: number, zones: Zone[]): Zone | undefined {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return undefined
  let best: { z: Zone; d: number } | undefined
  for (const z of zones) {
    const d = metres(lat, lng, z.lat, z.lng)
    const inside = z.polygon && z.polygon.length > 2 ? inPolygon(lat, lng, z.polygon) : d <= z.radiusM
    if (inside && (!best || d < best.d)) best = { z, d }
  }
  return best?.z
}

/** Match a Frotcom alert to a truck in the fleet list. */
export function truckForAlert(rows: TruckLive[], a: FleetAlert): TruckLive | undefined {
  return rows.find((r) => r.pos?.frotcomId === a.frotcomVehicleId || r.truck.frotcomId === a.frotcomVehicleId) ?? rows.find((r) => normalizePlate(r.truck.plate) === normalizePlate(a.plate))
}

/** Tank-level samples for every truck (Frotcom: one request per vehicle, five at a time). */
export function useFleetFuel(rows: TruckLive[], days: number) {
  const { ready, configured } = useFeedState()
  const trips = useStore((s) => s.trips)
  const minute = useMinute()
  const slot = Math.floor(minute / 5)
  const [real, setReal] = useState<{ data: Record<string, FuelSample[]>; error?: string }>({ data: {} })
  const [loading, setLoading] = useState(false)
  const ids = rows.map((r) => `${r.truck.id}:${r.pos?.frotcomId ?? r.truck.frotcomId ?? ''}`).join(',')

  useEffect(() => {
    if (!ready || !configured) return
    let cancelled = false
    const to = new Date().toISOString()
    const from = new Date(Date.now() - days * 86_400_000).toISOString()
    const queue = rows.filter((r) => r.pos?.frotcomId ?? r.truck.frotcomId)
    const out: Record<string, FuelSample[]> = {}
    let error: string | undefined
    setLoading(true)
    void Promise.all(Array.from({ length: 5 }, async () => {
      while (queue.length) {
        const r = queue.shift()!
        try {
          const res = await api<TelemetryResponse<FuelSample[]>>(`/api/frotcom/telemetry?kind=fuel&vehicle=${encodeURIComponent(r.pos?.frotcomId ?? r.truck.frotcomId!)}&from=${from}&to=${to}`)
          if (res.ok) out[r.truck.id] = res.data
          else error = res.error
        } catch (e: any) { error = e?.message }
      }
    })).then(() => { if (!cancelled) { setReal({ data: out, error }); setLoading(false) } })
    return () => { cancelled = true }
  }, [ready, configured, ids, days, slot])

  const simulated = useMemo(() => {
    if (!ready || configured) return {}
    const to = Date.now()
    return Object.fromEntries(rows.map((r) => [r.truck.id, simFuel(r.truck, trips, to - days * 86_400_000, to)]))
  }, [ready, configured, ids, trips, days, minute])

  return configured
    ? { data: real.data, loading: loading && !Object.keys(real.data).length, error: real.error, source: 'frotcom' as const }
    : { data: simulated as Record<string, FuelSample[]>, loading: !ready, error: undefined, source: 'demo' as const }
}
