import { Gauge, Activity, Hourglass, MapPin, Fuel, Octagon, Coffee, SatelliteDish, Siren, Bell, type LucideIcon } from 'lucide-react'
import type { AlertKind, AlertSeverity, FleetAlert } from '@shared/types'
import { describePosition } from './geo'

export const ALERT_KINDS: { kind: AlertKind; label: string; icon: LucideIcon }[] = [
  { kind: 'speeding', label: 'Speeding', icon: Gauge },
  { kind: 'harsh', label: 'Harsh driving', icon: Activity },
  { kind: 'idling', label: 'Idling', icon: Hourglass },
  { kind: 'stop', label: 'Unplanned stops', icon: Octagon },
  { kind: 'fuel', label: 'Fuel drops', icon: Fuel },
  { kind: 'fatigue', label: 'Driving time', icon: Coffee },
  { kind: 'geofence', label: 'Zones', icon: MapPin },
  { kind: 'device', label: 'GPS and device', icon: SatelliteDish },
  { kind: 'safety', label: 'Safety', icon: Siren },
  { kind: 'other', label: 'Other', icon: Bell },
]

export const ALERT_META = Object.fromEntries(ALERT_KINDS.map((k) => [k.kind, k])) as Record<AlertKind, (typeof ALERT_KINDS)[number]>

export const SEVERITY: Record<AlertSeverity, { label: string; dot: string; text: string }> = {
  high: { label: 'High', dot: 'bg-red', text: 'text-red' },
  medium: { label: 'Medium', dot: 'bg-amber', text: 'text-amber-deep' },
  low: { label: 'Low', dot: 'bg-faint', text: 'text-muted' },
}

export const alertPlace = (a: FleetAlert) => a.place ?? (a.lat !== undefined && a.lng !== undefined ? describePosition(a.lat, a.lng) : '—')
export const alertDetails = (a: FleetAlert) => a.details.map((d) => (d.label ? `${d.label} ${d.value}` : d.value)).join(', ')

/** yyyy-mm-dd in East Africa Time */
export const eatDate = (iso: string) => new Date(new Date(iso).getTime() + 3 * 3_600_000).toISOString().slice(0, 10)
