import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { MapContainer, TileLayer, Marker, Popup, Polyline, LayersControl, useMap } from 'react-leaflet'
import L from 'leaflet'
import clsx from 'clsx'
import { RefreshCw, Plus } from 'lucide-react'
import { useFleetLive, type Motion, type TruckLive } from '../lib/live'
import { useStore } from '../lib/store'
import { CORRIDOR_LINE } from '../lib/geo'
import { STAGE } from '@shared/stages'
import { uid } from '@shared/util'
import { ago, fmtNum } from '../lib/format'
import { Button, Plate, Segmented, StageBadge } from '../components/ui'

const COLORS: Record<Motion, string> = { moving: '#0f7c8c', stopped: '#5b6674', offline: '#c8372d', unknown: '#8a94a1' }
const LABEL: Record<Motion, string> = { moving: 'Moving', stopped: 'Stopped', offline: 'No signal 24 h+', unknown: 'No position' }

function icon(plate: string, motion: Motion, selected: boolean) {
  return L.divIcon({
    className: '',
    iconSize: [0, 0],
    html: `<div class="truck-pin" style="${selected ? 'z-index:1000' : ''}"><span class="dot" style="background:${COLORS[motion]};${selected ? 'width:16px;height:16px;margin-left:-2px;' : ''}"></span><span class="tag" style="${selected ? 'background:#e8a317' : ''}">${plate.replace(/</g, '')}</span></div>`,
  })
}

function FlyTo({ target }: { target?: [number, number] }) {
  const map = useMap()
  useEffect(() => { if (target) map.flyTo(target, Math.max(map.getZoom(), 9), { duration: 0.6 }) }, [target?.[0], target?.[1]])
  return null
}

function hasPos(r: TruckLive) {
  return !!r.pos && Number.isFinite(r.pos.lat) && Number.isFinite(r.pos.lng)
}

export default function Tracking() {
  const live = useFleetLive()
  const upsert = useStore((s) => s.upsert)
  const notify = useStore((s) => s.notify)
  const [params, setParams] = useSearchParams()
  const [filter, setFilter] = useState<'all' | Motion>('all')
  const [q, setQ] = useState('')
  const selectedId = params.get('truck')

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase()
    return live.rows
      .filter((r) => filter === 'all' || r.motion === filter)
      .filter((r) => !term || `${r.truck.plate} ${r.trip?.ticketNo ?? ''} ${r.trip?.destination ?? ''} ${r.pos?.driverName ?? ''}`.toLowerCase().includes(term))
      .sort((a, b) => ['moving', 'stopped', 'offline', 'unknown'].indexOf(a.motion) - ['moving', 'stopped', 'offline', 'unknown'].indexOf(b.motion) || a.truck.plate.localeCompare(b.truck.plate))
  }, [live.rows, filter, q])

  const count = (m: Motion) => live.rows.filter((r) => r.motion === m).length
  const selected = live.rows.find((r) => r.truck.id === selectedId)
  const select = (id: string) => setParams({ truck: id }, { replace: true })

  function addToFleet(p: (typeof live.unmatched)[number]) {
    upsert('vehicles', { id: uid('trk'), kind: 'truck', plate: p.plate, make: '', model: '', status: 'active', frotcomId: p.frotcomId, odometerKm: p.odometerKm })
    notify(`Added ${p.plate} to the fleet`)
  }

  return (
    <div className="h-full flex flex-col md:flex-row">
      <div className="md:w-[340px] shrink-0 bg-white border-r border-line flex flex-col min-h-0 max-h-[45vh] md:max-h-none">
        <div className="p-4 border-b border-line-soft space-y-3">
          <div className="flex items-center justify-between">
            <h1 className="font-cond font-bold text-[22px] leading-none">Live map</h1>
            <Button size="sm" variant="ghost" onClick={() => live.refresh()} icon={<RefreshCw size={14} className={live.loading ? 'animate-spin' : ''} />}>Refresh</Button>
          </div>
          <p className="text-[12.5px] text-muted">
            {live.source === 'frotcom' ? <>Frotcom, updated {ago(live.fetchedAt)}</> : <>Simulated positions</>}
            {live.error && <span className="block text-red font-semibold mt-1">{live.error}</span>}
          </p>
          <Segmented<'all' | Motion>
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: 'All', count: live.rows.length },
              { value: 'moving', label: 'Moving', count: count('moving') },
              { value: 'stopped', label: 'Stopped', count: count('stopped') },
              { value: 'offline', label: 'No signal', count: count('offline') },
            ]}
          />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Plate, ticket or destination" className="field-input !h-9" aria-label="Filter trucks" />
        </div>
        <ul className="flex-1 overflow-y-auto divide-y divide-line-soft">
          {rows.map((r) => (
            <li key={r.truck.id}>
              <button onClick={() => select(r.truck.id)} className={clsx('w-full text-left px-4 py-3 hover:bg-paper', selectedId === r.truck.id && 'bg-amber-soft hover:bg-amber-soft')}>
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: COLORS[r.motion] }} />
                  <Plate>{r.truck.plate}</Plate>
                  <span className="text-[12.5px] text-muted ml-auto">{r.pos ? ago(r.pos.lastSeen) : '—'}</span>
                </div>
                <div className="text-[13px] mt-1.5 flex items-center gap-2">
                  <span className="font-semibold" style={{ color: COLORS[r.motion] }}>{r.motion === 'moving' ? `${Math.round(r.pos!.speedKmh)} km/h` : LABEL[r.motion]}</span>
                  {r.trip && <span className="text-muted truncate">{r.trip.ticketNo} to {r.trip.destination}</span>}
                  {!r.trip && <span className="text-faint">No active trip</span>}
                </div>
                {r.pos?.address && <div className="text-[12px] text-muted truncate mt-0.5">{r.pos.address}</div>}
              </button>
            </li>
          ))}
          {rows.length === 0 && <li className="p-6 text-muted text-[13px]">No trucks match.</li>}
          {live.unmatched.length > 0 && (
            <li className="p-4 bg-paper">
              <div className="text-[12.5px] font-semibold mb-1">In Frotcom but not in your fleet list</div>
              <p className="text-[12px] text-muted mb-2">Add them so trips and reports can use their GPS.</p>
              {live.unmatched.map((p) => (
                <div key={p.frotcomId} className="flex items-center gap-2 py-1">
                  <Plate>{p.plate}</Plate>
                  <span className="flex-1" />
                  <Button size="sm" onClick={() => addToFleet(p)} icon={<Plus size={14} />}>Add</Button>
                </div>
              ))}
            </li>
          )}
        </ul>
      </div>

      <div className="flex-1 min-h-[55vh] md:min-h-0 relative">
        <MapContainer center={[-9.6, 31.5]} zoom={6} className="absolute inset-0" preferCanvas>
          <LayersControl position="topright">
            <LayersControl.BaseLayer checked name="Map">
              <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" />
            </LayersControl.BaseLayer>
            <LayersControl.BaseLayer name="Satellite">
              <TileLayer attribution="Imagery &copy; Esri" url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}" />
            </LayersControl.BaseLayer>
          </LayersControl>
          <Polyline positions={CORRIDOR_LINE} pathOptions={{ color: '#14202e', weight: 3, opacity: 0.35, dashArray: '6 6' }} />
          {live.rows.filter(hasPos).map((r) => (
            <Marker key={r.truck.id} position={[r.pos!.lat, r.pos!.lng]} icon={icon(r.truck.plate, r.motion, r.truck.id === selectedId)} eventHandlers={{ click: () => select(r.truck.id) }} zIndexOffset={r.truck.id === selectedId ? 1000 : 0}>
              <Popup>
                <div className="min-w-[220px] font-sans">
                  <div className="flex items-center gap-2 mb-1"><Plate>{r.truck.plate}</Plate><span className="font-semibold" style={{ color: COLORS[r.motion] }}>{r.motion === 'moving' ? `${Math.round(r.pos!.speedKmh)} km/h` : LABEL[r.motion]}</span></div>
                  <div className="text-[12px] text-muted">Last report {ago(r.pos!.lastSeen)}{r.pos!.ignition !== undefined ? `, ignition ${r.pos!.ignition ? 'on' : 'off'}` : ''}</div>
                  {r.pos!.address && <div className="text-[12.5px] mt-1">{r.pos!.address}</div>}
                  {r.pos!.fuelLevelPct !== undefined && <div className="text-[12.5px]">Fuel level {fmtNum(r.pos!.fuelLevelPct)}%</div>}
                  {r.trip ? (
                    <div className="mt-2 pt-2 border-t border-line-soft">
                      <div className="flex items-center gap-2"><b>{r.trip.ticketNo}</b><StageBadge trip={r.trip} /></div>
                      <div className="text-[12.5px] mt-1">{r.trip.origin} to {r.trip.destination}, {r.trip.cargo}</div>
                      <Link to={`/trips?open=${r.trip.id}`} className="text-teal font-semibold text-[12.5px]">Open trip ticket</Link>
                    </div>
                  ) : <div className="text-[12.5px] text-muted mt-2">No active trip. {STAGE.planned.label} trips can be assigned from Trip tickets.</div>}
                </div>
              </Popup>
            </Marker>
          ))}
          <FlyTo target={selected && hasPos(selected) ? [selected.pos!.lat, selected.pos!.lng] : undefined} />
        </MapContainer>
        <div className="absolute left-3 bottom-6 z-[500] bg-white/95 border border-line rounded-md px-3 py-2 text-[12px] space-y-1 shadow-sm">
          {(['moving', 'stopped', 'offline'] as Motion[]).map((m) => (
            <div key={m} className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full" style={{ background: COLORS[m] }} />{LABEL[m]}</div>
          ))}
        </div>
      </div>
    </div>
  )
}
