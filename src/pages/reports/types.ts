import type { ReactNode } from 'react'
import type { Collections, CompanySettings, LivePosition, Trip } from '@shared/types'

export interface Period {
  from: Date
  to: Date
  label: string
  days: number
}

export interface ReportCtx {
  data: Collections
  company: CompanySettings
  period: Period
  live: LivePosition[]
  inPeriod: (iso?: string) => boolean
  plate: (vehicleId?: string) => string
  customer: (id: string) => string
  driver: (id: string) => string
  /** Fuel linked to the trip plus its expenses, in USD */
  tripCost: (t: Trip) => number
  usd: (amount: number, currency: string) => number
}

export type Tone = 'red' | 'amber' | 'teal' | undefined

export interface Kpi {
  label: string
  value: string | number
  note?: string
  tone?: Tone
}

export interface Column<R> {
  key: string
  label: string
  align?: 'right'
  /** Cell content; defaults to the CSV value */
  render?: (r: R) => ReactNode
  /** Plain value for CSV export and sorting */
  value: (r: R) => string | number | undefined
  className?: string
}

export interface ReportOutput<R = any> {
  kpis?: Kpi[]
  chart?: { title: string; sub?: string; node: ReactNode; side?: ReactNode }
  table: { title?: string; columns: Column<R>[]; rows: R[]; empty: string; total?: Record<string, ReactNode>; defaultSort?: { key: string; dir: 'asc' | 'desc' } }
}

export interface ReportDef {
  key: string
  group: 'Operations' | 'Finance' | 'Fleet'
  title: string
  /** One line under the title in the report header */
  sub: string
  /** Reports that show the current state ignore the period picker */
  usesPeriod: boolean
  build: (ctx: ReportCtx) => ReportOutput
}
