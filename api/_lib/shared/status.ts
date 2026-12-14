import type { Trip } from './types.js'
import { STAGE } from './stages.js'
import { daysBetween } from './util.js'

const DRC = /Lubumbashi|Kolwezi|Likasi/

export const shortPlace = (p: string) => (p === 'Dar es Salaam' ? 'Dar' : p.replace(' / Nakonde', ''))

/** Borders the trip passes on its way out, in order. */
export function bordersFor(t: Trip): string[] {
  const out = t.origin === 'Dar es Salaam' || !DRC.test(t.origin)
  if (!out) return DRC.test(t.origin) ? ['Kasumbalesa', 'Tunduma'] : ['Tunduma']
  return DRC.test(t.destination) ? ['Tunduma', 'Kasumbalesa'] : ['Tunduma']
}

export function bordersCrossed(t: Trip): string[] {
  const seen: string[] = []
  for (const h of t.history) {
    if (h.stage !== 'border' || !h.place) continue
    const b = h.place.includes('Kasumbalesa') ? 'Kasumbalesa' : h.place.includes('Tunduma') || h.place.includes('Nakonde') ? 'Tunduma' : h.place
    if (!seen.includes(b)) seen.push(b)
  }
  return seen
}

/** Operational status in the words the ops desk uses, e.g. "Tunduma → Kasumbalesa". */
export function statusText(t: Trip): string {
  const o = shortPlace(t.origin)
  const d = t.destination
  switch (t.stage) {
    case 'planned': return 'Planned'
    case 'loading': return `Loading at ${o}`
    case 'documents': return 'Loaded, waiting for documents'
    case 'transit': {
      const route = bordersFor(t)
      const crossed = bordersCrossed(t)
      const next = route.find((b) => !crossed.includes(b))
      const from = crossed.length ? crossed[crossed.length - 1] : o
      return `${from} → ${next ?? d}`
    }
    case 'border': return `At ${shortPlace(t.currentPlace ?? 'border')} border`
    case 'offloading': return `Offloading at ${d}`
    case 'pod': return 'Offloaded, waiting for POD'
    case 'returning': return `Returning to ${o}`
    default: return STAGE[t.stage].label
  }
}

export function lastEventAt(t: Trip): string {
  return t.history.length ? t.history[t.history.length - 1].at : t.createdAt
}

/** Days since the trip entered its current stage. */
export const daysInStage = (t: Trip) => daysBetween(lastEventAt(t))

export type Pace = 'on_track' | 'watch' | 'overdue'

/** Where the trip sits against its planned days. */
export function paceOf(t: Trip, now = new Date()): Pace | undefined {
  if (['planned', 'completed', 'cancelled'].includes(t.stage)) return undefined
  const day = daysBetween(t.dispatchedAt ?? t.createdAt, now)
  if (day > t.plannedDays) return 'overdue'
  if (day > t.plannedDays * 0.85) return 'watch'
  return 'on_track'
}

export const PACE_LABEL: Record<Pace, string> = { on_track: 'On track', watch: 'Watch', overdue: 'Overdue' }
