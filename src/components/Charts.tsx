import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, Legend, LabelList } from 'recharts'
import { fmtUsd, fmtNum } from '../lib/format'

/**
 * Categorical palette, validated for colour-blind separation on a white surface.
 * Slots are assigned in this fixed order and never cycled.
 */
export const PALETTE = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2']
export const SERIES = { revenue: PALETTE[0], cost: PALETTE[1] }

export type Unit = 'usd' | 'L' | 'h' | 'd' | 'n' | '%'

const axis = { fontSize: 12, fill: '#5b6674', fontFamily: 'Barlow Semi Condensed' }

export function fmtUnit(v: number, unit: Unit) {
  if (unit === 'usd') return fmtUsd(v)
  if (unit === '%') return `${fmtNum(v)}%`
  if (unit === 'n') return fmtNum(v)
  if (unit === 'h') return `${fmtNum(v, 1)} h`
  if (unit === 'd') return `${fmtNum(v, 1)} d`
  return `${fmtNum(v)} ${unit}`
}

function tick(v: number, unit: Unit) {
  const k = Math.abs(v) >= 1000 ? `${Math.round(v / 100) / 10}k` : String(Math.round(v * 10) / 10)
  return unit === 'usd' ? `$${k}` : unit === '%' ? `${k}%` : k
}

function TipBox({ active, payload, label, unit }: any) {
  if (!active || !payload?.length) return null
  const total = payload.length > 2 ? payload.reduce((s: number, p: any) => s + (Number(p.value) || 0), 0) : undefined
  return (
    <div className="bg-white border border-line rounded-md shadow-md px-3 py-2 text-[12.5px] min-w-[160px]">
      <div className="font-semibold mb-1">{label}</div>
      {payload.map((p: any) => (
        <div key={p.dataKey} className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: p.color }} />
          <span className="text-muted">{p.name}</span>
          <span className="num font-semibold ml-auto pl-3">{fmtUnit(Number(p.value) || 0, unit)}</span>
        </div>
      ))}
      {total !== undefined && (
        <div className="flex border-t border-line-soft mt-1 pt-1"><span className="text-muted">Total</span><span className="num font-semibold ml-auto">{fmtUnit(total, unit)}</span></div>
      )}
    </div>
  )
}

export interface SeriesDef { key: string; name: string }

/**
 * Vertical bars over a category axis (months, weeks, trucks).
 * One series has no legend; two or more get a legend and fixed palette slots.
 */
export function Bars({ data, x = 'label', series, unit, stacked, height = 260, labels }: {
  data: Record<string, any>[]
  x?: string
  series: SeriesDef[]
  unit: Unit
  stacked?: boolean
  height?: number
  /** Print the value above each bar (single series only) */
  labels?: boolean
}) {
  const many = series.length > 1
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} barGap={2} barCategoryGap={many && !stacked ? '24%' : '30%'} margin={{ top: labels ? 18 : 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="#eaeef2" />
        <XAxis dataKey={x} tick={axis} axisLine={false} tickLine={false} interval={0} angle={data.length > 10 ? -30 : 0} textAnchor={data.length > 10 ? 'end' : 'middle'} height={data.length > 10 ? 48 : 24} />
        <YAxis tick={axis} axisLine={false} tickLine={false} width={50} allowDecimals={unit !== 'n'} tickFormatter={(v) => tick(v, unit)} />
        <Tooltip cursor={{ fill: 'rgb(20 32 46 / 0.04)' }} content={<TipBox unit={unit} />} />
        {many && <Legend iconType="square" iconSize={10} itemSorter={null as any} formatter={(v) => <span style={{ color: '#5b6674' }}>{v}</span>} wrapperStyle={{ fontSize: 12.5, paddingTop: 6 }} />}
        {series.map((s, i) => (
          <Bar
            key={s.key}
            dataKey={s.key}
            name={s.name}
            fill={PALETTE[i]}
            stackId={stacked ? 'a' : undefined}
            stroke={stacked ? '#fff' : undefined}
            strokeWidth={stacked ? 1 : 0}
            radius={!stacked || i === series.length - 1 ? [4, 4, 0, 0] : 0}
            maxBarSize={stacked ? 42 : 30}
            isAnimationActive={false}
          >
            {labels && !many && <LabelList dataKey={s.key} position="top" formatter={(v: any) => tick(Number(v), unit)} style={{ fontSize: 11.5, fill: '#14202e', fontFamily: 'Barlow Semi Condensed', fontWeight: 600 }} />}
          </Bar>
        ))}
      </BarChart>
    </ResponsiveContainer>
  )
}

/** Horizontal ranked bars, for comparing named items (customers, borders, destinations). */
export function RankBars({ data, unit, name, height }: { data: { label: string; value: number }[]; unit: Unit; name: string; height?: number }) {
  const h = height ?? Math.max(120, data.length * 34 + 20)
  return (
    <ResponsiveContainer width="100%" height={h}>
      <BarChart data={data} layout="vertical" barCategoryGap="22%" margin={{ top: 0, right: 64, left: 0, bottom: 0 }}>
        <CartesianGrid horizontal={false} stroke="#eaeef2" />
        <XAxis type="number" tick={axis} axisLine={false} tickLine={false} allowDecimals={unit !== 'n'} tickFormatter={(v) => tick(v, unit)} />
        <YAxis type="category" dataKey="label" tick={{ ...axis, fill: '#14202e' }} axisLine={false} tickLine={false} width={190} />
        <Tooltip cursor={{ fill: 'rgb(20 32 46 / 0.04)' }} content={<TipBox unit={unit} />} />
        <Bar dataKey="value" name={name} fill={PALETTE[0]} radius={[0, 4, 4, 0]} maxBarSize={22} isAnimationActive={false}>
          <LabelList dataKey="value" position="right" formatter={(v: any) => fmtUnit(Number(v), unit)} style={{ fontSize: 12, fill: '#14202e', fontFamily: 'Barlow Semi Condensed', fontWeight: 600 }} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  )
}

export function RevenueCostChart({ data, height = 240 }: { data: { label: string; revenue: number; cost: number }[]; height?: number }) {
  return <Bars data={data} series={[{ key: 'revenue', name: 'Revenue' }, { key: 'cost', name: 'Costs' }]} unit="usd" height={height} />
}

export function SingleBarChart({ data, unit, name, height = 220 }: { data: { label: string; value: number }[]; unit: string; name: string; height?: number }) {
  return <Bars data={data} series={[{ key: 'value', name }]} unit={(unit === 'usd' ? 'usd' : 'L') as Unit} height={height} />
}
