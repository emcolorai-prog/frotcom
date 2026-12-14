/**
 * Watches live positions against zones: remembers when each truck entered its current zone and,
 * with real Frotcom data, moves trips to the next status when a truck enters or leaves a zone.
 */
import { useEffect, useRef } from 'react'
import { create } from 'zustand'
import type { Trip, Zone } from '@shared/types'
import { useFleetLive } from './live'
import { useStore, useCompany } from './store'
import { useZones, zoneAt } from './telemetry'

const KEY = 'fl_zone_presence'

export interface Presence { zoneId: string; since: string }

interface PresenceState {
  byTruck: Record<string, Presence>
  set(next: Record<string, Presence>): void
}

function load(): Record<string, Presence> {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') } catch { return {} }
}

export const usePresence = create<PresenceState>((set) => ({
  byTruck: load(),
  set(next) {
    localStorage.setItem(KEY, JSON.stringify(next))
    set({ byTruck: next })
  },
}))

/** Name used on trip tickets for a border zone */
export function borderPlace(z: Zone) {
  if (/tunduma|nakonde/i.test(z.name)) return 'Tunduma / Nakonde'
  if (/kasumbalesa/i.test(z.name)) return 'Kasumbalesa'
  return z.name.replace(/\s*border$/i, '')
}

const isDestination = (z: Zone, t: Trip) => z.kind === 'customer' && z.name.toLowerCase().includes(t.destination.toLowerCase())

export function useZoneWatch() {
  const live = useFleetLive()
  const zones = useZones().data
  const company = useCompany()
  const setStage = useStore((s) => s.setStage)
  const notify = useStore((s) => s.notify)
  const lastFetch = useRef<string | undefined>(undefined)

  useEffect(() => {
    if (!live.fetchedAt || lastFetch.current === live.fetchedAt + live.rows.length) return
    lastFetch.current = live.fetchedAt + live.rows.length
    const prev = usePresence.getState().byTruck
    const next: Record<string, Presence> = {}
    const auto = live.source === 'frotcom' && company.autoStageFromGps !== false

    for (const r of live.rows) {
      if (!r.pos || !Number.isFinite(r.pos.lat)) { if (prev[r.truck.id]) next[r.truck.id] = prev[r.truck.id]; continue }
      const z = zoneAt(r.pos.lat, r.pos.lng, zones)
      const before = prev[r.truck.id]
      const beforeZone = before ? zones.find((x) => x.id === before.zoneId) : undefined
      if (z) next[r.truck.id] = before?.zoneId === z.id ? before : { zoneId: z.id, since: r.pos.lastSeen || new Date().toISOString() }
      if (!auto || !r.trip || before?.zoneId === z?.id) continue

      const t = r.trip
      if (z?.kind === 'border' && t.stage === 'transit') {
        setStage(t.id, 'border', 'Arrived at the border (GPS)', borderPlace(z))
        notify(`${r.truck.plate} arrived at ${borderPlace(z)}. ${t.ticketNo} updated.`)
      } else if (beforeZone?.kind === 'border' && t.stage === 'border' && r.motion === 'moving') {
        setStage(t.id, 'transit', `Left ${borderPlace(beforeZone)} (GPS)`)
        notify(`${r.truck.plate} left ${borderPlace(beforeZone)}. ${t.ticketNo} is back on the road.`)
      } else if (z && isDestination(z, t) && t.stage === 'transit') {
        setStage(t.id, 'offloading', `Arrived at ${t.destination} (GPS)`, t.destination)
        notify(`${r.truck.plate} arrived at ${t.destination}. ${t.ticketNo} set to offloading.`)
      }
    }
    usePresence.getState().set(next)
  }, [live.fetchedAt, live.rows, zones, company.autoStageFromGps])
}
