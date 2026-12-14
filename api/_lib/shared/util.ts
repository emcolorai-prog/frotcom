export function normalizePlate(p: string | undefined | null): string {
  return (p ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
}

export function daysBetween(a: string | Date, b: string | Date = new Date()): number {
  return (new Date(b).getTime() - new Date(a).getTime()) / 86_400_000
}

export function uid(prefix = ''): string {
  const r = Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4)
  return prefix ? `${prefix}_${r}` : r
}

/** Days until an ISO date; negative means it has passed. */
export function daysUntil(iso?: string): number | undefined {
  if (!iso) return undefined
  return Math.floor((new Date(iso).getTime() - Date.now()) / 86_400_000)
}
