import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import clsx from 'clsx'
import type { TruckLive } from '../lib/live'
import { fractionOf, projectOnRoute, routeTo } from '../lib/geo'
import { STAGE } from '@shared/stages'
import { daysBetween } from '@shared/util'
import { useStore } from '../lib/store'

const ROUTE = routeTo('Kolwezi')
const STOPS: { name: string; label: string; border?: boolean }[] = [
  { name: 'Dar es Salaam', label: 'Dar es Salaam' },
  { name: 'Morogoro', label: 'Morogoro' },
  { name: 'Iringa', label: 'Iringa' },
  { name: 'Mbeya', label: 'Mbeya' },
  { name: 'Tunduma', label: 'Tunduma / Nakonde', border: true },
  { name: 'Mpika', label: 'Mpika' },
  { name: 'Kapiri Mposhi', label: 'Kapiri Mposhi' },
  { name: 'Kasumbalesa', label: 'Kasumbalesa', border: true },
  { name: 'Lubumbashi', label: 'Lubumbashi' },
  { name: 'Kolwezi', label: 'Kolwezi' },
]

interface Pin { id: string; f: number; plate: string; lane: 'out' | 'back'; row: number; color: string; title: string; tripId?: string; late: boolean }

const PIN_W = 0.062 // fraction of width a plate tag needs

/**
 * The corridor at a glance: every truck on an active trip, placed by GPS along
 * Dar es Salaam → Kolwezi, outbound above the road and returning below it.
 */
export function CorridorStrip({ rows }: { rows: TruckLive[] }) {
  const nav = useNavigate()
  const [hover, setHover] = useState<string | null>(null)
  const target = useStore((s) => s.settings[0]?.tripTargetDays ?? 21)

  const stopF = useMemo(() => STOPS.map((s) => ({ ...s, f: fractionOf(ROUTE, s.name) })), [])

  const pins = useMemo(() => {
    const list: Pin[] = []
    for (const r of rows) {
      if (!r.trip || !r.pos || !Number.isFinite(r.pos.lat)) continue
      if (['planned', 'completed', 'cancelled'].includes(r.trip.stage)) continue
      const { f } = projectOnRoute(ROUTE, [r.pos.lat, r.pos.lng])
      const lane = r.trip.stage === 'returning' ? 'back' : 'out'
      const days = daysBetween(r.trip.dispatchedAt ?? r.trip.createdAt)
      const late = days > (r.trip.plannedDays || target)
      const color = r.trip.stage === 'border' || r.trip.stage === 'documents' || r.trip.stage === 'pod' ? '#e8a317' : r.motion === 'moving' ? '#0f7c8c' : r.motion === 'offline' ? '#c8372d' : '#5b6674'
      list.push({ id: r.truck.id, f, plate: r.truck.plate, lane, row: 0, color, tripId: r.trip.id, late, title: `${r.truck.plate}: ${STAGE[r.trip.stage].label}${r.trip.stage === 'border' && r.trip.currentPlace ? ` at ${r.trip.currentPlace}` : ''}, day ${Math.floor(days) + 1} · ${r.trip.ticketNo}` })
    }
    // stack overlapping tags into rows, per lane
    for (const lane of ['out', 'back'] as const) {
      const lanePins = list.filter((p) => p.lane === lane).sort((a, b) => a.f - b.f)
      const rowEnds: number[] = []
      for (const p of lanePins) {
        let row = rowEnds.findIndex((end) => p.f - end > PIN_W)
        if (row === -1) { row = rowEnds.length; rowEnds.push(p.f) } else rowEnds[row] = p.f
        p.row = Math.min(row, 3)
      }
    }
    return list
  }, [rows, target])

  const pct = (f: number) => `calc(${(f * 100).toFixed(2)}% )`
  const outRows = Math.max(1, ...pins.filter((p) => p.lane === 'out').map((p) => p.row + 1))
  const backRows = Math.max(1, ...pins.filter((p) => p.lane === 'back').map((p) => p.row + 1))
  const ROW_H = 26
  const H0 = 20 // room for the lane caption
  const roadTop = H0 + outRows * ROW_H + 10
  const backTop = roadTop + 62

  return (
    <div className="overflow-x-auto">
      <div className="relative min-w-[880px] mx-6" style={{ height: backTop + backRows * ROW_H + 24 }}>
        {/* outbound pins */}
        {pins.filter((p) => p.lane === 'out').map((p) => (
          <PinTag key={p.id} p={p} top={H0 + (outRows - 1 - p.row) * ROW_H} pct={pct} hover={hover} setHover={setHover} onClick={() => nav(`/trips?open=${p.tripId}`)} up />
        ))}
        {/* the road */}
        <div className="absolute left-0 right-0" style={{ top: roadTop }}>
          <div className="h-[10px] rounded-full bg-ink relative">
            <div className="absolute inset-x-2 top-1/2 -translate-y-1/2 border-t-2 border-dashed border-amber/70" />
          </div>
          {stopF.map((s) => (
            <div key={s.name} className="absolute -translate-x-1/2" style={{ left: pct(s.f), top: -4 }}>
              {s.border ? (
                <div className="w-[18px] h-[18px] rotate-45 bg-amber border-2 border-ink mx-auto" title={`${s.label} border`} />
              ) : (
                <div className="w-3 h-3 mt-[3px] rounded-full bg-white border-2 border-ink mx-auto" />
              )}
            </div>
          ))}
          <div className="relative h-0">
            {stopF.map((s, i) => (
              <div
                key={s.name}
                className={clsx('absolute whitespace-nowrap text-[11.5px] font-cond', s.border ? 'font-bold text-amber-deep' : 'text-muted')}
                style={{ left: pct(s.f), top: s.border ? 34 : 18, transform: i === 0 ? 'translateX(-6px)' : i === stopF.length - 1 ? 'translateX(calc(-100% + 6px))' : 'translateX(-50%)' }}
              >
                {s.label}
              </div>
            ))}
          </div>
        </div>
        {/* returning pins */}
        {pins.filter((p) => p.lane === 'back').map((p) => (
          <PinTag key={p.id} p={p} top={backTop + p.row * ROW_H} pct={pct} hover={hover} setHover={setHover} onClick={() => nav(`/trips?open=${p.tripId}`)} />
        ))}
        <div className="absolute left-0 text-[11.5px] text-faint font-semibold" style={{ top: 0 }}>Outbound</div>
        <div className="absolute left-0 text-[11.5px] text-faint font-semibold" style={{ top: backTop + backRows * ROW_H + 2 }}>Returning to Dar</div>
      </div>
    </div>
  )
}

function PinTag({ p, top, pct, hover, setHover, onClick, up }: { p: Pin; top: number; pct: (f: number) => string; hover: string | null; setHover: (s: string | null) => void; onClick: () => void; up?: boolean }) {
  return (
    <button
      onClick={onClick}
      onMouseEnter={() => setHover(p.id)}
      onMouseLeave={() => setHover(null)}
      onFocus={() => setHover(p.id)}
      onBlur={() => setHover(null)}
      title={p.title}
      className={clsx('absolute flex items-center gap-1 group', hover && hover !== p.id && 'opacity-40')}
      style={{ left: pct(p.f), top, zIndex: hover === p.id ? 5 : 1, transform: p.f < 0.04 ? 'translateX(-8px)' : p.f > 0.96 ? 'translateX(calc(-100% + 8px))' : 'translateX(-50%)' }}
      aria-label={p.title}
    >
      <span className={clsx('plate !h-[20px] !text-[11.5px] !px-1.5', p.late && '!border-red !text-red')} style={{ boxShadow: `inset 3px 0 0 ${p.color}` }}>
        {p.plate}
      </span>
      <span className={clsx('absolute left-1/2 w-px bg-ink/25', up ? 'top-full' : 'bottom-full')} style={{ height: 6 }} />
    </button>
  )
}
