import type { Req, Res } from '../_lib/http.js'
import { requireUser } from '../_lib/auth.js'
import { fetchAlerts, fetchDriving, fetchFuel, fetchHistory, fetchLivePositions, fetchZones, frotcomConfigured } from '../_lib/frotcom.js'

const utc = (d: Date) => d.toISOString().slice(0, 19)

/** Try each telemetry feed once so Settings can show which ones this Frotcom account provides. */
async function probeFeeds(firstVehicleId?: string) {
  const now = new Date()
  const ago = (h: number) => utc(new Date(now.getTime() - h * 3_600_000))
  const probes: [string, () => Promise<unknown[]>][] = [
    ['alerts', () => fetchAlerts(ago(24), utc(now))],
    ['zones', () => fetchZones()],
    ['driving', () => fetchDriving(ago(24 * 7), utc(now), 'driver')],
    ['history', () => (firstVehicleId ? fetchHistory(firstVehicleId, ago(2), utc(now)) : Promise.resolve([]))],
    ['fuel', () => (firstVehicleId ? fetchFuel(firstVehicleId, ago(24), utc(now)) : Promise.resolve([]))],
  ]
  const results = await Promise.allSettled(probes.map(([, run]) => run()))
  return probes.map(([feed], i) => {
    const r = results[i]
    return r.status === 'fulfilled' ? { feed, ok: true, count: r.value.length } : { feed, ok: false, error: String((r.reason as Error)?.message ?? r.reason) }
  })
}

/** Connection check for Settings: signs in to Frotcom and shows one raw vehicle so field mapping can be verified. */
export default async function handler(req: Req, res: Res) {
  if (!(await requireUser(req, res))) return
  res.setHeader('cache-control', 'no-store')
  if (!frotcomConfigured()) return res.status(200).json({ configured: false, ok: false })
  const started = Date.now()
  try {
    const { positions, raw } = await fetchLivePositions()
    res.status(200).json({
      configured: true,
      ok: true,
      ms: Date.now() - started,
      vehicles: raw.length,
      withPosition: positions.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng)).length,
      sampleRaw: raw[0] ?? null,
      sampleNormalized: positions[0] ?? null,
      feeds: await probeFeeds(positions[0]?.frotcomId),
    })
  } catch (e: any) {
    res.status(200).json({ configured: true, ok: false, ms: Date.now() - started, error: e?.message ?? String(e) })
  }
}
