import { q, type Req, type Res } from '../_lib/http.js'
import { requireUser } from '../_lib/auth.js'
import { fetchAlerts, fetchDriving, fetchFuel, fetchHistory, fetchZones, frotcomConfigured } from '../_lib/frotcom.js'
import type { TelemetryKind, TelemetryResponse } from '../_lib/shared/types.js'

/** Frotcom expects UTC date-times without a zone suffix, e.g. 2026-12-14T00:00:00 */
function utc(v: string | undefined, fallback: Date): string {
  const d = v ? new Date(v) : fallback
  return (isNaN(d.getTime()) ? fallback : d).toISOString().slice(0, 19)
}

const DAY = 86_400_000

/**
 * One endpoint for all Frotcom telemetry, so the app stays within Vercel's function limit.
 *   ?kind=alerts&from&to            alarm occurrences
 *   ?kind=history&vehicle&from&to   GPS track of one vehicle
 *   ?kind=zones                     places (geofences)
 *   ?kind=driving&from&to&by        eco-driving scores, by driver or vehicle
 *   ?kind=fuel&vehicle&from&to      tank level samples of one vehicle
 */
export default async function handler(req: Req, res: Res) {
  if (!(await requireUser(req, res))) return
  res.setHeader('cache-control', 'no-store')
  const kind = q(req, 'kind') as TelemetryKind | undefined
  const now = new Date()
  const reply = (r: Omit<TelemetryResponse<unknown>, 'fetchedAt'>) => res.status(200).json({ ...r, fetchedAt: now.toISOString() })

  if (!frotcomConfigured()) return reply({ ok: false, configured: false, data: [] })

  const vehicle = q(req, 'vehicle')
  try {
    switch (kind) {
      case 'alerts': {
        const to = utc(q(req, 'to'), now)
        const from = utc(q(req, 'from'), new Date(new Date(to + 'Z').getTime() - DAY))
        return reply({ ok: true, configured: true, data: await fetchAlerts(from, to) })
      }
      case 'history': {
        if (!vehicle) return res.status(400).json({ error: 'vehicle is required' })
        const to = utc(q(req, 'to'), now)
        const from = utc(q(req, 'from'), new Date(new Date(to + 'Z').getTime() - DAY))
        return reply({ ok: true, configured: true, data: await fetchHistory(vehicle, from, to) })
      }
      case 'zones':
        return reply({ ok: true, configured: true, data: await fetchZones() })
      case 'driving': {
        const to = utc(q(req, 'to'), now)
        // Frotcom allows at most 31 days per eco-driving request
        const earliest = new Date(new Date(to + 'Z').getTime() - 31 * DAY)
        const askedFrom = new Date(utc(q(req, 'from'), new Date(now.getTime() - 7 * DAY)) + 'Z')
        const from = utc(undefined, askedFrom < earliest ? earliest : askedFrom)
        const by = q(req, 'by') === 'vehicle' ? 'vehicle' : 'driver'
        return reply({ ok: true, configured: true, data: await fetchDriving(from, to, by) })
      }
      case 'fuel': {
        if (!vehicle) return res.status(400).json({ error: 'vehicle is required' })
        const to = utc(q(req, 'to'), now)
        const from = utc(q(req, 'from'), new Date(new Date(to + 'Z').getTime() - DAY))
        return reply({ ok: true, configured: true, data: await fetchFuel(vehicle, from, to) })
      }
      default:
        return res.status(400).json({ error: 'kind must be alerts, history, zones, driving or fuel' })
    }
  } catch (e: any) {
    return reply({ ok: false, configured: true, data: [], error: e?.message ?? String(e) })
  }
}
