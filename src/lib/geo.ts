// Places on the Dar es Salaam – Copperbelt corridor and route geometry for demo positions and the map.

export type LatLng = [number, number]

export const PLACES: Record<string, LatLng> = {
  'Dar es Salaam': [-6.8235, 39.2695],
  Morogoro: [-6.8278, 37.6591],
  Iringa: [-7.77, 35.69],
  Makambako: [-8.85, 34.83],
  Mbeya: [-8.9094, 33.4608],
  Tunduma: [-9.3, 32.7667],
  Nakonde: [-9.327, 32.756],
  Mpika: [-11.834, 31.453],
  Serenje: [-13.233, 30.233],
  'Kapiri Mposhi': [-13.97, 28.67],
  Lusaka: [-15.4167, 28.2833],
  Ndola: [-12.9587, 28.6366],
  Kitwe: [-12.8024, 28.2132],
  Chingola: [-12.529, 27.853],
  Solwezi: [-12.173, 26.389],
  Kasumbalesa: [-12.195, 27.802],
  Lubumbashi: [-11.6647, 27.4794],
  Likasi: [-10.981, 26.733],
  Kolwezi: [-10.7148, 25.4667],
}

export const DESTINATIONS = ['Lubumbashi', 'Kolwezi', 'Likasi', 'Ndola', 'Kitwe', 'Chingola', 'Solwezi', 'Lusaka', 'Dar es Salaam']
export const ORIGINS = ['Dar es Salaam', 'Kolwezi', 'Lubumbashi', 'Ndola', 'Kitwe', 'Mbeya']

const TRUNK = ['Dar es Salaam', 'Morogoro', 'Iringa', 'Makambako', 'Mbeya', 'Tunduma', 'Mpika', 'Serenje', 'Kapiri Mposhi']
const BRANCH: Record<string, string[]> = {
  Lusaka: ['Lusaka'],
  Ndola: ['Ndola'],
  Kitwe: ['Ndola', 'Kitwe'],
  Chingola: ['Ndola', 'Kitwe', 'Chingola'],
  Solwezi: ['Ndola', 'Kitwe', 'Chingola', 'Solwezi'],
  Lubumbashi: ['Ndola', 'Kasumbalesa', 'Lubumbashi'],
  Likasi: ['Ndola', 'Kasumbalesa', 'Lubumbashi', 'Likasi'],
  Kolwezi: ['Ndola', 'Kasumbalesa', 'Lubumbashi', 'Likasi', 'Kolwezi'],
}

/** Road waypoints from Dar es Salaam to a Copperbelt destination. */
export function routeTo(destination: string): string[] {
  return [...TRUNK, ...(BRANCH[destination] ?? ['Ndola', 'Kasumbalesa', 'Lubumbashi'])]
}

/** Waypoints for a trip in its outbound direction. */
export function tripRoute(origin: string, destination: string): string[] {
  if (origin === 'Dar es Salaam' || !BRANCH[origin]) return routeTo(destination === 'Dar es Salaam' ? 'Lubumbashi' : destination)
  return routeTo(origin).slice().reverse()
}

function haversineKm(a: LatLng, b: LatLng) {
  const R = 6371
  const dLat = ((b[0] - a[0]) * Math.PI) / 180
  const dLng = ((b[1] - a[1]) * Math.PI) / 180
  const s = Math.sin(dLat / 2) ** 2 + Math.cos((a[0] * Math.PI) / 180) * Math.cos((b[0] * Math.PI) / 180) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(s))
}

export function routeLengthKm(names: string[]) {
  let d = 0
  for (let i = 1; i < names.length; i++) d += haversineKm(PLACES[names[i - 1]], PLACES[names[i]])
  return d * 1.18 // roads are longer than straight lines
}

/** Point at fraction f (0..1) along a route. */
export function pointAlong(names: string[], f: number): { at: LatLng; heading: number } {
  const pts = names.map((n) => PLACES[n])
  const seg: number[] = []
  let total = 0
  for (let i = 1; i < pts.length; i++) { const d = haversineKm(pts[i - 1], pts[i]); seg.push(d); total += d }
  let target = Math.min(Math.max(f, 0), 1) * total
  for (let i = 0; i < seg.length; i++) {
    if (target <= seg[i] || i === seg.length - 1) {
      const t = seg[i] ? Math.min(target / seg[i], 1) : 0
      const a = pts[i], b = pts[i + 1]
      const heading = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI
      return { at: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], heading: (heading + 360) % 360 }
    }
    target -= seg[i]
  }
  return { at: pts[pts.length - 1], heading: 0 }
}

/** Fraction along a route where a named place sits. */
export function fractionOf(names: string[], place: string) {
  const i = names.indexOf(place)
  if (i <= 0) return i === 0 ? 0 : 0.5
  return routeLengthKm(names.slice(0, i + 1)) / routeLengthKm(names)
}

export const CORRIDOR_LINE: LatLng[] = routeTo('Kolwezi').map((n) => PLACES[n])

/** Project a GPS point onto a route; returns the fraction along it and the distance off-route in degrees. */
export function projectOnRoute(names: string[], p: LatLng): { f: number; off: number } {
  const pts = names.map((n) => PLACES[n])
  const lens: number[] = []
  let total = 0
  for (let i = 1; i < pts.length; i++) { const d = haversineKm(pts[i - 1], pts[i]); lens.push(d); total += d }
  let best = { f: 0, off: Infinity }
  let acc = 0
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i]
    const dx = b[0] - a[0], dy = b[1] - a[1]
    const L = dx * dx + dy * dy
    const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0
    const off = Math.hypot(p[0] - (a[0] + dx * t), p[1] - (a[1] + dy * t))
    if (off < best.off) best = { f: (acc + lens[i - 1] * t) / total, off }
    acc += lens[i - 1]
  }
  return best
}

function distanceKm(a: LatLng, b: LatLng) {
  const r = Math.PI / 180
  const dLat = (b[0] - a[0]) * r
  const dLng = (b[1] - a[1]) * r
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLng / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(h))
}

/** Human description of a position: "Mbeya" or "45 km from Mbeya". */
export function describePosition(lat: number, lng: number): string {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return 'Unknown position'
  let best = ''
  let km = Infinity
  for (const [name, p] of Object.entries(PLACES)) {
    const d = distanceKm([lat, lng], p)
    if (d < km) { km = d; best = name }
  }
  return km < 15 ? best : `${Math.round(km)} km from ${best}`
}
