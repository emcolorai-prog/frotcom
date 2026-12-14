import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { MapContainer, TileLayer, Circle, Polygon, Marker, Tooltip, LayersControl, useMap } from 'react-leaflet'
import L from 'leaflet'
import clsx from 'clsx'
import type { Zone, ZoneKind } from '@shared/types'
import { daysBetween } from '@shared/util'
import { useFleetLive, type TruckLive } from '../lib/live'
import { useStore, useCompany } from '../lib/store'
import { useZones, zoneAt } from '../lib/telemetry'
import { usePresence, borderPlace } from '../lib/zoneWatch'
import { durationDays, fmtDateTime } from '../lib/format'
import { Badge, PageHeader, Plate, Segmented, StageBadge } from '../components/ui'

const KIND: Record<ZoneKind, { label: string; color: string }> = {
  border: { label: 'Borders', color: '#c8372d' },
  customer: { label: 'Offloading sites', color: '#257de0' },
  yard: { label: 'Yards', color: '#0f7c8c' },
  fuel: { label: 'Fuel stops', color: '#f2a600' },
  other: { label: 'Other places', color: '#6a4ce2' },
}
const ORDER: ZoneKind[] = ['border', 'customer', 'yard', 'fuel', 'other']

interface Inside { row: TruckLive; zone: Zone; since?: string }

function Focus({ zone }: { zone?: Zone }) {
  const map = useMap()
  const id = zone?.id
  useEffect(() => {
    if (zone) map.flyTo([zone.lat, zone.lng], zone.radiusM > 8000 ? 10 : 12, { duration: 0.6 })
  }, [id])
  return null
}

const dot = (color: string, plate: string) =>
  L.divIcon({ className: '', iconSize: [0, 0], html: `<div class="truck-pin"><span class="dot" style="background:${color}"></span><span class="tag">${plate.replace(/</g, '')}</span></div>` })

export default function Geofences() {
  const live = useFleetLive()
  const zonesRes = useZones()
  const zones = zonesRes.data
  const presence = usePresence((s) => s.byTruck)
  const trips = useStore((s) => s.trips)
  const vehicles = useStore((s) => s.vehicles)
  const company = useCompany()
  const [kind, setKind] = useState<'all' | ZoneKind>('all')
  const [selected, setSelected] = useState<string | null>(null)

  const inside: Inside[] = useMemo(() => {
    const out: Inside[] = []
    for (const row of live.rows) {
      if (!row.pos) continue
      const zone = zoneAt(row.pos.lat, row.pos.lng, zones)
      if (!zone) continue
      // Prefer the trip's own border arrival time; otherwise when we first saw the truck inside
      let since = presence[row.truck.id]?.zoneId === zone.id ? presence[row.truck.id].since : undefined
      if (zone.kind === 'border' && row.trip?.stage === 'border') since = row.trip.history[row.trip.history.length - 1]?.at ?? since
      if (zone.kind === 'customer' && ['offloading', 'pod'].includes(row.trip?.stage ?? '')) since = row.trip!.history.find((h) => h.stage === 'offloading')?.at ?? since
      out.push({ row, zone, since })
    }
    return out.sort((a, b) => (a.since ?? '').localeCompare(b.since ?? ''))
  }, [live.rows, zones, presence])

  const countIn = (z: Zone) => inside.filter((i) => i.zone.id === z.id).length
  const shownZones = zones.filter((z) => kind === 'all' || z.kind === kind).sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || countIn(b) - countIn(a) || a.name.localeCompare(b.name))
  const zone = zones.find((z) => z.id === selected)
  const list = inside.filter((i) => (zone ? i.zone.id === zone.id : kind === 'all' || i.zone.kind === kind))

  // Border visits from trip histories, last 30 days
  const visits = useMemo(() => {
    const since = Date.now() - 30 * 86_400_000
    const out: { key: string; plate: string; ticket: string; tripId: string; place: string; arrived: string; left?: string; hours: number }[] = []
    for (const t of trips) {
      t.history.forEach((e, i) => {
        if (e.stage !== 'border' || new Date(e.at).getTime() < since) return
        const left = t.history[i + 1]?.at
        out.push({
          key: t.id + e.at,
          plate: vehicles.find((v) => v.id === t.truckId)?.plate ?? '—',
          ticket: t.ticketNo,
          tripId: t.id,
          place: e.place ?? 'Border',
          arrived: e.at,
          left,
          hours: daysBetween(e.at, left ? new Date(left) : new Date()) * 24,
        })
      })
    }
    return out.sort((a, b) => b.arrived.localeCompare(a.arrived))
  }, [trips, vehicles])

  const atBorders = inside.filter((i) => i.zone.kind === 'border').length
  const atSites = inside.filter((i) => i.zone.kind === 'customer').length
  const atYards = inside.filter((i) => i.zone.kind === 'yard').length
  const avgBorder = visits.filter((v) => v.left).reduce((s, v, _, a) => s + v.hours / a.length, 0)

  return (
    <div>
      <PageHeader
        title="Geofences"
        sub={<>{zones.length} zones{zonesRes.source === 'frotcom' ? ', including places from Frotcom' : ''}{live.source === 'frotcom' && <>. Trip status from GPS: <b className="text-ink">{company.autoStageFromGps === false ? 'off' : 'on'}</b></>}</>}
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
        {[
          ['At a border now', atBorders, 'text-red'],
          ['At offloading sites', atSites, 'text-[#257de0]'],
          ['In the yard', atYards, 'text-teal'],
          ['Average border time, 30 days', avgBorder ? durationDays(avgBorder / 24) : '—', ''],
        ].map(([l, v, c]) => (
          <div key={l as string} className="bg-white border border-line rounded-xl px-5 py-4">
            <div className={clsx('num font-bold text-[28px] leading-none', c)}>{v}</div>
            <div className="text-[13px] font-semibold mt-1.5">{l}</div>
          </div>
        ))}
      </div>

      <div className="grid xl:grid-cols-[1fr_380px] gap-5">
        <section className="bg-white border border-line rounded-xl overflow-hidden min-h-[460px] relative">
          <MapContainer center={[-9.6, 31.5]} zoom={6} className="absolute inset-0">
            <LayersControl position="topright">
              <LayersControl.BaseLayer checked name="Map">
                <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" />
              </LayersControl.BaseLayer>
              <LayersControl.BaseLayer name="Satellite">
                <TileLayer attribution="Imagery &copy; Esri" url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}" />
              </LayersControl.BaseLayer>
            </LayersControl>
            {zones.map((z) => {
              const opts = { color: KIND[z.kind].color, weight: z.id === selected ? 3 : 1.5, fillOpacity: z.id === selected ? 0.25 : 0.12 }
              const tip = <Tooltip>{z.name}, {countIn(z)} inside</Tooltip>
              return z.polygon && z.polygon.length > 2 ? (
                <Polygon key={z.id} positions={z.polygon} pathOptions={opts} eventHandlers={{ click: () => setSelected(z.id) }}>{tip}</Polygon>
              ) : (
                <Circle key={z.id} center={[z.lat, z.lng]} radius={z.radiusM} pathOptions={opts} eventHandlers={{ click: () => setSelected(z.id) }}>{tip}</Circle>
              )
            })}
            {inside.map((i) => (
              <Marker key={i.row.truck.id} position={[i.row.pos!.lat, i.row.pos!.lng]} icon={dot(KIND[i.zone.kind].color, i.row.truck.plate)} />
            ))}
            <Focus zone={zone} />
          </MapContainer>
        </section>

        <section className="bg-white border border-line rounded-xl flex flex-col max-h-[520px]">
          <div className="px-4 pt-4 pb-3 border-b border-line-soft">
            <h2 className="font-cond font-bold text-[18px]">Zones</h2>
            <div className="mt-2">
              <Segmented<'all' | ZoneKind>
                value={kind}
                onChange={(v) => { setKind(v); setSelected(null) }}
                options={[{ value: 'all', label: 'All' }, ...ORDER.filter((k) => zones.some((z) => z.kind === k)).map((k) => ({ value: k, label: KIND[k].label.split(' ')[0] }))]}
              />
            </div>
          </div>
          <ul className="flex-1 overflow-y-auto divide-y divide-line-soft">
            {shownZones.map((z) => (
              <li key={z.id}>
                <button onClick={() => setSelected(selected === z.id ? null : z.id)} className={clsx('w-full text-left px-4 py-2.5 flex items-center gap-3 hover:bg-paper', selected === z.id && 'bg-amber-soft hover:bg-amber-soft')}>
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: KIND[z.kind].color }} />
                  <span className="flex-1 min-w-0">
                    <span className="block text-[13.5px] font-semibold truncate">{z.name}</span>
                    <span className="block text-[12px] text-muted">{KIND[z.kind].label}, {z.polygon ? 'polygon' : `${z.radiusM >= 1000 ? `${z.radiusM / 1000} km` : `${z.radiusM} m`} radius`}{z.source === 'frotcom' ? ', Frotcom' : ''}</span>
                  </span>
                  <span className={clsx('num font-bold text-[15px]', !countIn(z) && 'text-faint')}>{countIn(z)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className="bg-white border border-line rounded-xl mt-5">
        <header className="flex items-center justify-between px-5 pt-4 pb-3">
          <div>
            <h2 className="font-cond font-bold text-[19px]">{zone ? `Inside ${zone.name}` : 'Trucks inside a zone now'}</h2>
            <p className="text-[12.5px] text-muted">{list.length} trucks</p>
          </div>
          {zone && <button onClick={() => setSelected(null)} className="text-[13px] font-semibold text-teal hover:underline">Show all zones</button>}
        </header>
        {list.length === 0 ? (
          <p className="px-5 pb-6 text-muted text-[13.5px]">No trucks inside {zone ? 'this zone' : 'any zone'} right now.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="dtable">
              <thead><tr><th>Truck</th><th>Zone</th><th>Trip</th><th>Status</th><th>Entered</th><th className="text-right">Time inside</th></tr></thead>
              <tbody>
                {list.map((i) => {
                  const hours = i.since ? daysBetween(i.since) * 24 : undefined
                  const long = i.zone.kind === 'border' && hours !== undefined && hours > 48
                  return (
                    <tr key={i.row.truck.id}>
                      <td><Plate>{i.row.truck.plate}</Plate></td>
                      <td><span className="inline-flex items-center gap-2"><span className="w-2 h-2 rounded-full" style={{ background: KIND[i.zone.kind].color }} />{i.zone.kind === 'border' ? borderPlace(i.zone) : i.zone.name}</span></td>
                      <td>{i.row.trip ? <Link to={`/trips?open=${i.row.trip.id}`} className="font-semibold hover:underline">{i.row.trip.ticketNo}</Link> : <span className="text-faint">No trip</span>}</td>
                      <td>{i.row.trip ? <StageBadge trip={i.row.trip} /> : <Badge>{i.row.motion === 'moving' ? 'Moving' : 'Parked'}</Badge>}</td>
                      <td className="whitespace-nowrap text-muted">{i.since ? fmtDateTime(i.since) : '—'}</td>
                      <td className={clsx('num text-right font-semibold', long && 'text-red')}>{hours !== undefined ? durationDays(hours / 24) : '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="bg-white border border-line rounded-xl mt-5">
        <header className="px-5 pt-4 pb-3">
          <h2 className="font-cond font-bold text-[19px]">Border crossings, last 30 days</h2>
          <p className="text-[12.5px] text-muted">{visits.length} crossings</p>
        </header>
        <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
          <table className="dtable">
            <thead><tr><th>Truck</th><th>Ticket</th><th>Border</th><th>Arrived</th><th>Left</th><th className="text-right">Time at border</th></tr></thead>
            <tbody>
              {visits.map((v) => (
                <tr key={v.key}>
                  <td><Plate>{v.plate}</Plate></td>
                  <td><Link to={`/trips?open=${v.tripId}`} className="font-semibold hover:underline">{v.ticket}</Link></td>
                  <td>{v.place}</td>
                  <td className="whitespace-nowrap text-muted">{fmtDateTime(v.arrived)}</td>
                  <td className="whitespace-nowrap text-muted">{v.left ? fmtDateTime(v.left) : <Badge tone="amber">Still there</Badge>}</td>
                  <td className={clsx('num text-right font-semibold', v.hours > 48 && 'text-red')}>{durationDays(v.hours / 24)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
