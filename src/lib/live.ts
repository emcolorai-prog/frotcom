import { useEffect, useMemo } from 'react'
import { create } from 'zustand'
import type { LiveFeed, LivePosition, Trip, Vehicle } from '@shared/types'
import { normalizePlate, daysBetween } from '@shared/util'
import { api } from './api'
import { useStore } from './store'
import { hash, positionAt, simFuel } from './sim'

const POLL_MS = 60_000

interface LiveState {
  feed: LiveFeed | null
  loading: boolean
  subscribers: number
  refresh(): Promise<void>
}

export const useLiveStore = create<LiveState>((set, get) => ({
  feed: null,
  loading: false,
  subscribers: 0,
  async refresh() {
    if (get().loading) return
    set({ loading: true })
    try {
      set({ feed: await api<LiveFeed>('/api/frotcom/vehicles') })
    } catch (e: any) {
      set({ feed: { source: 'demo', configured: false, fetchedAt: new Date().toISOString(), positions: [], error: e?.message } })
    } finally {
      set({ loading: false })
    }
  },
}))

let timer: ReturnType<typeof setInterval> | undefined

/** Subscribe a screen to live positions; polling runs while any screen is subscribed. */
function useLivePolling() {
  useEffect(() => {
    const s = useLiveStore.getState()
    useLiveStore.setState({ subscribers: s.subscribers + 1 })
    if (!s.feed) void s.refresh()
    if (!timer) timer = setInterval(() => useLiveStore.getState().refresh(), POLL_MS)
    return () => {
      const n = useLiveStore.getState().subscribers - 1
      useLiveStore.setState({ subscribers: n })
      if (n <= 0 && timer) { clearInterval(timer); timer = undefined }
    }
  }, [])
}

export type Motion = 'moving' | 'stopped' | 'offline' | 'unknown'

export interface TruckLive {
  truck: Vehicle
  pos?: LivePosition
  trip?: Trip
  motion: Motion
}

export function motionOf(p?: LivePosition): Motion {
  if (!p || !Number.isFinite(p.lat)) return 'unknown'
  if (daysBetween(p.lastSeen) * 24 > 24) return 'offline'
  return p.speedKmh > 3 ? 'moving' : 'stopped'
}

// ── Simulated positions (until Frotcom is connected) ───────────
function simulate(trucks: Vehicle[], trips: Trip[]): LivePosition[] {
  const now = Date.now()
  return trucks.map((v) => {
    const h = hash(v.id)
    const p = positionAt(v, trips, now)
    let lastSeen = new Date(now - (h % 9) * 60_000).toISOString()
    if (v.status === 'parked' && h % 2 === 0) lastSeen = new Date(now - 52 * 3_600_000).toISOString()
    const fuel = simFuel(v, trips, now - 3_600_000, now)
    return {
      frotcomId: `demo-${v.id}`,
      plate: v.plate,
      lat: p.lat,
      lng: p.lng,
      speedKmh: p.speedKmh,
      heading: p.heading,
      ignition: p.moving,
      lastSeen,
      odometerKm: v.odometerKm,
      fuelLevelPct: fuel[fuel.length - 1]?.pct,
    }
  })
}

/** Every truck joined with its live position and current trip. */
export function useFleetLive() {
  useLivePolling()
  const feed = useLiveStore((s) => s.feed)
  const loading = useLiveStore((s) => s.loading)
  const refresh = useLiveStore((s) => s.refresh)
  const vehicles = useStore((s) => s.vehicles)
  const trips = useStore((s) => s.trips)

  return useMemo(() => {
    const trucks = vehicles.filter((v) => v.kind === 'truck' && v.status !== 'retired')
    const live = feed?.configured ? feed.positions : simulate(trucks, trips)
    const byId = new Map(live.map((p) => [p.frotcomId, p]))
    const byPlate = new Map(live.map((p) => [normalizePlate(p.plate), p]))
    const activeTrip = new Map(trips.filter((t) => !['completed', 'cancelled'].includes(t.stage)).map((t) => [t.truckId, t]))
    const matched = new Set<string>()
    const rows: TruckLive[] = trucks.map((truck) => {
      const pos = (truck.frotcomId && byId.get(truck.frotcomId)) || byPlate.get(normalizePlate(truck.plate)) || (feed?.configured ? undefined : byId.get(`demo-${truck.id}`))
      if (pos) matched.add(pos.frotcomId)
      return { truck, pos, trip: activeTrip.get(truck.id), motion: motionOf(pos) }
    })
    const unmatched = live.filter((p) => !matched.has(p.frotcomId))
    return {
      rows,
      unmatched,
      source: (feed?.configured ? 'frotcom' : 'demo') as 'frotcom' | 'demo',
      error: feed?.error,
      fetchedAt: feed?.fetchedAt,
      loading,
      refresh,
      positions: live,
    }
  }, [feed, loading, refresh, vehicles, trips])
}
