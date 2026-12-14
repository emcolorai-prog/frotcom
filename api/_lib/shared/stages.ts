import type { TripStage } from './types.js'

export interface StageInfo {
  key: TripStage
  label: string
  short: string
  /** Position along the corridor strip, 0 = origin, 1 = destination */
  progress: number
  tone: 'idle' | 'work' | 'move' | 'hold' | 'done' | 'stop'
  /** One plain sentence explaining the stage */
  hint: string
}

export const STAGES: StageInfo[] = [
  { key: 'planned', label: 'Planned', short: 'Planned', hint: 'Ticket is made. The truck has not started loading.', progress: 0, tone: 'idle' },
  { key: 'loading', label: 'Loading', short: 'Loading', hint: 'The truck is at the loading point being loaded.', progress: 0.02, tone: 'work' },
  { key: 'documents', label: 'Waiting for documents', short: 'Documents', hint: 'Loaded. Waiting for customs and transit papers before leaving.', progress: 0.05, tone: 'hold' },
  { key: 'transit', label: 'On the road', short: 'On the road', hint: 'Driving towards the border or the destination.', progress: 0.3, tone: 'move' },
  { key: 'border', label: 'At border', short: 'Border', hint: 'Waiting at a border post to be cleared.', progress: 0.55, tone: 'hold' },
  { key: 'offloading', label: 'Offloading', short: 'Offloading', hint: 'Arrived at the destination and being offloaded.', progress: 1, tone: 'work' },
  { key: 'pod', label: 'Waiting for POD', short: 'POD', hint: 'Offloaded. Waiting for the signed proof of delivery (POD).', progress: 1, tone: 'hold' },
  { key: 'returning', label: 'Returning', short: 'Returning', hint: 'Heading back, empty or with a backload.', progress: 0.6, tone: 'move' },
  { key: 'completed', label: 'Completed', short: 'Done', hint: 'Truck is back and the trip is closed.', progress: 0, tone: 'done' },
  { key: 'cancelled', label: 'Cancelled', short: 'Cancelled', hint: 'The trip did not go ahead.', progress: 0, tone: 'stop' },
]

export const STAGE: Record<TripStage, StageInfo> = Object.fromEntries(STAGES.map((s) => [s.key, s])) as Record<TripStage, StageInfo>

/** The normal order a trip moves through. */
export const STAGE_FLOW: TripStage[] = ['planned', 'loading', 'documents', 'transit', 'border', 'offloading', 'pod', 'returning', 'completed']

export const ACTIVE_STAGES: TripStage[] = ['loading', 'documents', 'transit', 'border', 'offloading', 'pod', 'returning']

export function nextStage(s: TripStage): TripStage | undefined {
  const i = STAGE_FLOW.indexOf(s)
  return i >= 0 && i < STAGE_FLOW.length - 1 ? STAGE_FLOW[i + 1] : undefined
}

export function isActive(s: TripStage) {
  return ACTIVE_STAGES.includes(s)
}

export const BORDERS = ['Tunduma / Nakonde', 'Kasumbalesa', 'Kazungula', 'Chirundu', 'Namanga', 'Rusumo', 'Mutukula']
