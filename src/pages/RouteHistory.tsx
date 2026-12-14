import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { MapContainer, TileLayer, Marker, Polyline, CircleMarker, Tooltip, LayersControl, useMap } from 'react-leaflet'
import L from 'leaflet'
import clsx from 'clsx'
import { Play, Pause, ChevronLeft, ChevronRight } from 'lucide-react'
import type { FleetAlert, TrackPoint } from '@shared/types'
import { useFleetLive } from '../lib/live'
import { useAlerts, useHistory, truckForAlert } from '../lib/telemetry'
import { ALERT_META, alertDetails } from '../lib/alertMeta'
import { describePosition } from '../lib/geo'
import { fmtNum } from '../lib/format'
import { Plate } from '../components/ui'

const DAY = 86_400_000
const STOP_MIN = 10
const SPEED_LIMIT = 80

const todayEat = () => new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10)
const hhmm = (t: string | number) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
const dur = (min: number) => (min >= 60 ? `${Math.floor(min / 60)} h ${String(Math.round(min % 60)).padStart(2, '0')} min` : `${Math.round(min)} min`)

function km(a: TrackPoint, b: TrackPoint) {
  const r = Math.PI / 180
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(h))
}

interface Stop { from: string; to: string; minutes: number; lat: number; lng: number; index: number }

function analyse(points: TrackPoint[]) {
  let distance = 0
  let drivingMin = 0
  let maxSpeed = 0
  const stops: Stop[] = []
  let stopStart: number | null = null
  for (let i = 0; i < points.length; i++) {
    const p = points[i]
    maxSpeed = Math.max(maxSpeed, p.speedKmh)
    if (i > 0) {
      const prev = points[i - 1]
      const d = km(prev, p)
      if (d < 50) distance += d // skip GPS jumps
      const mins = (new Date(p.at).getTime() - new Date(prev.at).getTime()) / 60_000
      if (prev.speedKmh > 3 && mins < 30) drivingMin += mins
    }
    const still = p.speedKmh <= 3
    if (still && stopStart === null) stopStart = i
    if ((!still || i === points.length - 1) && stopStart !== null) {
      const a = points[stopStart]
      const b = still ? p : points[i - 1]
      const end = !still ? p.at : b.at
      const minutes = (new Date(end).getTime() - new Date(a.at).getTime()) / 60_000
      if (minutes >= STOP_MIN) stops.push({ from: a.at, to: end, minutes, lat: a.lat, lng: a.lng, index: stopStart })
      stopStart = null
    }
  }
  const first = points.find((p) => p.odometerKm)?.odometerKm
  const last = [...points].reverse().find((p) => p.odometerKm)?.odometerKm
  if (first && last && last > first) distance = last - first
  return { distance, drivingMin, maxSpeed, stops, avg: drivingMin ? distance / (drivingMin / 60) : 0 }
}

function FitBounds({ points }: { points: TrackPoint[] }) {
  const map = useMap()
  const key = points.length ? `${points[0].at}|${points.length}` : ''
  useEffect(() => {
    if (!points.length) return
    const b = L.latLngBounds(points.map((p) => [p.lat, p.lng] as [number, number]))
    if (b.getNorthEast().distanceTo(b.getSouthWest()) < 500) map.setView(b.getCenter(), 13)
    else map.fitBounds(b, { padding: [40, 40] })
  }, [key])
  return null
}

const truckIcon = (heading: number) =>
  L.divIcon({
    className: '',
    iconSize: [30, 30],
    iconAnchor: [15, 15],
    html: `<div style="width:30px;height:30px;border-radius:50%;background:#14202e;border:3px solid #e8a317;display:grid;place-items:center;box-shadow:0 2px 6px rgba(0,0,0,.35)"><svg width="14" height="14" viewBox="0 0 24 24" style="transform:rotate(${heading}deg)"><path d="M12 2 L20 20 L12 15 L4 20 Z" fill="#fff"/></svg></div>`,
  })

const endIcon = (label: string, bg: string) =>
  L.divIcon({ className: '', iconSize: [22, 22], iconAnchor: [11, 11], html: `<div style="width:22px;height:22px;border-radius:50%;background:${bg};color:#fff;font:700 11px Barlow,sans-serif;display:grid;place-items:center;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.3)">${label}</div>` })

function bearing(a: TrackPoint, b: TrackPoint) {
  return ((Math.atan2(b.lng - a.lng, b.lat - a.lat) * 180) / Math.PI + 360) % 360
}

export default function RouteHistory() {
  const live = useFleetLive()
  const [params, setParams] = useSearchParams()
  // Default to a truck on the road, and to yesterday before mid-morning when today has little to show
  const truckId = params.get('truck') ?? (live.rows.find((r) => r.trip?.stage === 'transit') ?? live.rows.find((r) => r.trip) ?? live.rows[0])?.truck.id
  const eatHour = new Date(Date.now() + 3 * 3_600_000).getUTCHours()
  const date = params.get('date') ?? (eatHour < 9 ? new Date(Date.now() + 3 * 3_600_000 - DAY).toISOString().slice(0, 10) : todayEat())
  const at = params.get('at')
  const row = live.rows.find((r) => r.truck.id === truckId)

  const from = Date.parse(`${date}T00:00:00+03:00`)
  const to = from + DAY
  const history = useHistory(row, from, to)
  const points = history.data ?? []
  const stats = useMemo(() => analyse(points), [points])
  const dayAlerts = useAlerts(from, to, { pollMs: 0 })
  const alerts: FleetAlert[] = useMemo(() => (dayAlerts.data ?? []).filter((a) => row && truckForAlert(live.rows, a)?.truck.id === row.truck.id && a.lat !== undefined).reverse(), [dayAlerts.data, row, live.rows])

  const [idx, setIdx] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(4)
  const timer = useRef<ReturnType<typeof setInterval>>(undefined)

  // jump to the requested moment (from an alert link), otherwise the end of the day
  useEffect(() => {
    if (!points.length) { setIdx(0); return }
    if (at) {
      const t = new Date(at).getTime()
      let best = 0
      points.forEach((p, i) => { if (Math.abs(new Date(p.at).getTime() - t) < Math.abs(new Date(points[best].at).getTime() - t)) best = i })
      setIdx(best)
    } else setIdx(points.length - 1)
    setPlaying(false)
  }, [points.length, points[0]?.at, at])

  useEffect(() => {
    clearInterval(timer.current)
    if (!playing) return
    timer.current = setInterval(() => setIdx((i) => {
      if (i >= points.length - 1) { setPlaying(false); return i }
      return Math.min(points.length - 1, i + speed)
    }), 120)
    return () => clearInterval(timer.current)
  }, [playing, speed, points.length])

  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params)
    next.set(k, v)
    next.delete('at')
    setParams(next, { replace: true })
  }
  const shiftDay = (n: number) => set('date', new Date(from + n * DAY + 3 * 3_600_000).toISOString().slice(0, 10))

  const line = points.map((p) => [p.lat, p.lng] as [number, number])
  const fast: [number, number][][] = []
  points.forEach((p, i) => {
    if (i && p.speedKmh > SPEED_LIMIT) fast.push([[points[i - 1].lat, points[i - 1].lng], [p.lat, p.lng]])
  })
  const cur = points[idx]
  const heading = cur && idx > 0 ? bearing(points[Math.max(0, idx - 1)], cur) : 0
  const isToday = date === todayEat()

  return (
    <div className="h-full flex flex-col md:flex-row">
      <aside className="md:w-[360px] shrink-0 bg-white border-r border-line flex flex-col min-h-0 max-h-[50vh] md:max-h-none">
        <div className="p-4 border-b border-line-soft space-y-3">
          <div>
            <h1 className="font-cond font-bold text-[22px] leading-none">Route history</h1>
            <p className="text-[12.5px] text-muted mt-1">{history.source === 'frotcom' ? 'Frotcom GPS track' : 'Simulated GPS track'}{history.error && <span className="text-red font-semibold"> {history.error}</span>}</p>
          </div>
          <select className="field-input !h-9" value={truckId ?? ''} onChange={(e) => set('truck', e.target.value)} aria-label="Truck">
            {live.rows.map((r) => (
              <option key={r.truck.id} value={r.truck.id}>{r.truck.plate}{r.trip ? `, ${r.trip.ticketNo} to ${r.trip.destination}` : ''}</option>
            ))}
          </select>
          <div className="flex items-center gap-1.5">
            <button className="w-9 h-9 grid place-items-center rounded-md border border-line hover:border-ink/40" onClick={() => shiftDay(-1)} aria-label="Previous day"><ChevronLeft size={16} /></button>
            <input type="date" className="field-input !h-9 flex-1" value={date} max={todayEat()} onChange={(e) => e.target.value && set('date', e.target.value)} aria-label="Date" />
            <button className="w-9 h-9 grid place-items-center rounded-md border border-line hover:border-ink/40 disabled:opacity-40" onClick={() => shiftDay(1)} disabled={isToday} aria-label="Next day"><ChevronRight size={16} /></button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-px bg-line-soft border-b border-line-soft">
          {[
            ['Distance', `${fmtNum(stats.distance)} km`],
            ['Driving time', dur(stats.drivingMin)],
            ['Top speed', `${Math.round(stats.maxSpeed)} km/h`],
            ['Stops over 10 min', String(stats.stops.length)],
          ].map(([l, v]) => (
            <div key={l} className="bg-white px-4 py-3">
              <div className="num font-bold text-[20px] leading-none">{v}</div>
              <div className="text-[12px] text-muted mt-1">{l}</div>
            </div>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto">
          {history.loading && !history.data ? (
            <p className="p-6 text-muted text-[13px]">Loading track…</p>
          ) : points.length === 0 ? (
            <p className="p-6 text-muted text-[13px]">No GPS positions for this day.</p>
          ) : (
            <>
              <h2 className="px-4 pt-4 pb-1 text-[12.5px] font-semibold text-muted">Stops</h2>
              {stats.stops.length === 0 && <p className="px-4 pb-3 text-[13px] text-faint">No stops over {STOP_MIN} minutes.</p>}
              <ul>
                {stats.stops.map((s) => (
                  <li key={s.from}>
                    <button onClick={() => { setIdx(s.index); setPlaying(false) }} className="w-full text-left px-4 py-2 hover:bg-paper flex gap-3">
                      <span className="num text-[12.5px] font-semibold w-[88px] shrink-0">{hhmm(s.from)} to {hhmm(s.to)}</span>
                      <span className="min-w-0">
                        <span className="block text-[13px] truncate">{describePosition(s.lat, s.lng)}</span>
                        <span className="block text-[12px] text-muted">{dur(s.minutes)}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              <h2 className="px-4 pt-4 pb-1 text-[12.5px] font-semibold text-muted">Alerts on this day</h2>
              {alerts.length === 0 && <p className="px-4 pb-4 text-[13px] text-faint">No alerts.</p>}
              <ul className="pb-3">
                {alerts.map((a) => {
                  const M = ALERT_META[a.kind]
                  return (
                    <li key={a.id}>
                      <button
                        onClick={() => {
                          const t = new Date(a.startedAt).getTime()
                          let best = 0
                          points.forEach((p, i) => { if (Math.abs(new Date(p.at).getTime() - t) < Math.abs(new Date(points[best].at).getTime() - t)) best = i })
                          setIdx(best)
                          setPlaying(false)
                        }}
                        className="w-full text-left px-4 py-2 hover:bg-paper flex gap-3"
                      >
                        <span className="num text-[12.5px] font-semibold w-[40px] shrink-0">{hhmm(a.startedAt)}</span>
                        <M.icon size={15} className={clsx('shrink-0 mt-0.5', a.severity === 'high' ? 'text-red' : 'text-amber-deep')} />
                        <span className="min-w-0">
                          <span className="block text-[13px] font-semibold truncate">{a.name}</span>
                          <span className="block text-[12px] text-muted truncate">{alertDetails(a)}</span>
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </>
          )}
        </div>
      </aside>

      <div className="flex-1 min-h-[50vh] md:min-h-0 relative">
        <MapContainer center={[-9.6, 31.5]} zoom={6} className="absolute inset-0">
          <LayersControl position="topright">
            <LayersControl.BaseLayer checked name="Map">
              <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" />
            </LayersControl.BaseLayer>
            <LayersControl.BaseLayer name="Satellite">
              <TileLayer attribution="Imagery &copy; Esri" url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}" />
            </LayersControl.BaseLayer>
          </LayersControl>
          {line.length > 1 && (
            <>
              <Polyline positions={line} pathOptions={{ color: '#ffffff', weight: 8, opacity: 0.9 }} />
              <Polyline positions={line} pathOptions={{ color: '#0f7c8c', weight: 4.5 }} />
              <Polyline positions={line.slice(0, idx + 1)} pathOptions={{ color: '#14202e', weight: 4.5 }} />
              {fast.map((seg, i) => <Polyline key={i} positions={seg} pathOptions={{ color: '#c8372d', weight: 5 }} />)}
            </>
          )}
          {stats.stops.map((s) => (
            <CircleMarker key={s.from} center={[s.lat, s.lng]} radius={7} pathOptions={{ color: '#fff', weight: 2, fillColor: '#e8a317', fillOpacity: 1 }} eventHandlers={{ click: () => setIdx(s.index) }}>
              <Tooltip>{hhmm(s.from)} to {hhmm(s.to)}, stopped {dur(s.minutes)}</Tooltip>
            </CircleMarker>
          ))}
          {alerts.map((a) => (
            <CircleMarker key={a.id} center={[a.lat!, a.lng!]} radius={5} pathOptions={{ color: '#fff', weight: 1.5, fillColor: a.severity === 'high' ? '#c8372d' : '#9a6a05', fillOpacity: 1 }}>
              <Tooltip>{hhmm(a.startedAt)} {a.name}{alertDetails(a) ? `: ${alertDetails(a)}` : ''}</Tooltip>
            </CircleMarker>
          ))}
          {points.length > 0 && <Marker position={[points[0].lat, points[0].lng]} icon={endIcon('A', '#0f7c8c')} />}
          {points.length > 1 && <Marker position={[points[points.length - 1].lat, points[points.length - 1].lng]} icon={endIcon('B', '#14202e')} />}
          {cur && <Marker position={[cur.lat, cur.lng]} icon={truckIcon(heading)} zIndexOffset={1000} />}
          <FitBounds points={points} />
        </MapContainer>

        {points.length > 0 && cur && (
          <div className="absolute left-3 right-3 bottom-4 z-[500] mx-auto max-w-[720px] bg-white/97 border border-line rounded-xl shadow-lg px-4 py-3">
            <div className="flex items-center gap-3">
              <button
                onClick={() => { if (idx >= points.length - 1) setIdx(0); setPlaying((p) => !p) }}
                className="w-10 h-10 rounded-full bg-ink text-white grid place-items-center shrink-0 hover:bg-ink-3"
                aria-label={playing ? 'Pause' : 'Play'}
              >
                {playing ? <Pause size={17} /> : <Play size={17} className="ml-0.5" />}
              </button>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-[13px]">
                  {row && <Plate>{row.truck.plate}</Plate>}
                  <span className="num font-bold">{hhmm(cur.at)}</span>
                  <span className={clsx('num font-semibold', cur.speedKmh > SPEED_LIMIT ? 'text-red' : cur.speedKmh > 3 ? 'text-teal' : 'text-muted')}>
                    {cur.speedKmh > 3 ? `${Math.round(cur.speedKmh)} km/h` : 'Stopped'}
                  </span>
                  <span className="text-muted truncate hidden sm:inline">{describePosition(cur.lat, cur.lng)}</span>
                </div>
                <input type="range" min={0} max={points.length - 1} value={idx} onChange={(e) => { setIdx(Number(e.target.value)); setPlaying(false) }} className="w-full accent-[#e8a317] mt-1" aria-label="Replay position" />
              </div>
              <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))} className="field-input !h-8 !w-[72px] !text-[12.5px]" aria-label="Replay speed">
                <option value={1}>1×</option>
                <option value={4}>4×</option>
                <option value={10}>10×</option>
              </select>
            </div>
          </div>
        )}
        <div className="absolute right-3 top-14 z-[500] bg-white/95 border border-line rounded-md px-3 py-2 text-[12px] space-y-1 shadow-sm">
          <div className="flex items-center gap-2"><span className="w-4 h-1 rounded bg-[#14202e]" />Replayed</div>
          <div className="flex items-center gap-2"><span className="w-4 h-1 rounded bg-teal" />Rest of the day</div>
          <div className="flex items-center gap-2"><span className="w-4 h-1 rounded bg-red" />Over {SPEED_LIMIT} km/h</div>
          <div className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full bg-amber" />Stop</div>
        </div>
      </div>
    </div>
  )
}
