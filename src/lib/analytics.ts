import type { Collections } from '@shared/types'
import { toUsd } from '@shared/report'

export function monthKey(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export function lastMonths(n: number) {
  const out: { key: string; label: string }[] = []
  const d = new Date()
  d.setDate(1)
  for (let i = n - 1; i >= 0; i--) {
    const m = new Date(d.getFullYear(), d.getMonth() - i, 1)
    out.push({ key: monthKey(m), label: m.toLocaleDateString('en-GB', { month: 'short' }) })
  }
  return out
}

/** Revenue and trip costs of trips closed in each of the last n months (USD). */
export function monthlyRevenue(data: Collections, n = 6) {
  const s = data.settings[0] ?? { usdToTzs: 2520, usdToZmw: 26.8 }
  const months = lastMonths(n)
  const map = new Map(months.map((m) => [m.key, { label: m.label, revenue: 0, cost: 0, trips: 0 }]))
  for (const t of data.trips) {
    if (t.stage !== 'completed' || !t.closedAt) continue
    const row = map.get(monthKey(new Date(t.closedAt)))
    if (!row) continue
    row.revenue += t.rateUsd
    row.cost += t.expenses.reduce((a, e) => a + toUsd(e.amount, e.currency, s), 0)
    row.trips += 1
  }
  for (const f of data.fuel) {
    const row = map.get(monthKey(new Date(f.date)))
    if (row) row.cost += toUsd(f.litres * f.pricePerLitre, f.currency, s)
  }
  return months.map((m) => ({ ...map.get(m.key)!, revenue: Math.round(map.get(m.key)!.revenue), cost: Math.round(map.get(m.key)!.cost) }))
}
