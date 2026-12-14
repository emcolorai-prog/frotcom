import { create } from 'zustand'
import type { CollectionName, Collections, CompanySettings, SessionUser, Trip, TripStage } from '@shared/types'
import { COLLECTIONS } from '@shared/types'
import { api, fetchSession, type AppConfig } from './api'
import { buildDemoData } from './seed'

const LOCAL_KEY = 'fleet-ops-data-v1'

const empty = (): Collections => Object.fromEntries(COLLECTIONS.map((c) => [c, []])) as unknown as Collections

export const DEFAULT_SETTINGS: CompanySettings = { id: 'company', name: 'Your Logistics Co.', usdToTzs: 2520, usdToZmw: 26.8, tripTargetDays: 21 }

type Item<C extends CollectionName> = Collections[C][number]

interface State extends Collections {
  status: 'booting' | 'signed-out' | 'ready'
  /** local = data lives in this browser; database = shared Postgres */
  mode: 'local' | 'database'
  user: SessionUser | null
  config: AppConfig
  syncError?: string
  toast?: { text: string; tone: 'ok' | 'error'; at: number }

  boot(): Promise<void>
  signIn(username: string, password: string, remember: boolean): Promise<void>
  signOut(): Promise<void>
  upsert<C extends CollectionName>(c: C, items: Item<C> | Item<C>[]): void
  remove(c: CollectionName, id: string): void
  setStage(tripId: string, stage: TripStage, note?: string, place?: string): void
  loadDemo(): void
  clearAll(): void
  notify(text: string, tone?: 'ok' | 'error'): void
  company(): CompanySettings
}

function saveLocal(s: Collections) {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(Object.fromEntries(COLLECTIONS.map((c) => [c, s[c]]))))
  } catch { /* storage full or blocked */ }
}

function loadLocal(): Collections | null {
  try {
    const raw = localStorage.getItem(LOCAL_KEY)
    if (!raw) return null
    return { ...empty(), ...JSON.parse(raw) }
  } catch {
    return null
  }
}

export const useStore = create<State>((set, get) => {
  const pick = (): Collections => Object.fromEntries(COLLECTIONS.map((c) => [c, get()[c]])) as unknown as Collections

  const persist = async (c: CollectionName, items: { id: string }[], del?: string) => {
    if (get().mode === 'local') return saveLocal(pick())
    try {
      if (del) await api(`/api/data?collection=${c}&id=${encodeURIComponent(del)}`, { method: 'DELETE' })
      else await api('/api/data', { method: 'POST', json: { collection: c, items } })
      if (get().syncError) set({ syncError: undefined })
    } catch (e: any) {
      set({ syncError: e?.message ?? 'Could not save to the database' })
      get().notify('Not saved to the database. Check your connection and try again.', 'error')
    }
  }

  const loadData = async () => {
    let mode: State['mode'] = 'local'
    let data: Collections | null = null
    try {
      const r = await api<{ database: boolean; collections?: Collections }>('/api/data')
      if (r.database && r.collections) { mode = 'database'; data = { ...empty(), ...r.collections } }
    } catch { /* fall back to local */ }
    if (mode === 'local') {
      data = loadLocal()
      if (!data) { data = buildDemoData(); saveLocal(data) }
    }
    set({ ...data!, mode, status: 'ready' })
  }

  return {
    ...empty(),
    status: 'booting',
    mode: 'local',
    user: null,
    config: { frotcom: false, database: false, email: false, demoLogin: true, auth: 'demo', companyName: '' },

    async boot() {
      const { user, config } = await fetchSession()
      set({ config, user })
      if (!user) return set({ status: 'signed-out' })
      await loadData()
    },

    async signIn(username, password, remember) {
      const { user } = await api<{ user: SessionUser }>('/api/auth/login', { method: 'POST', json: { username, password, remember } })
      set({ user })
      await loadData()
    },

    async signOut() {
      try { await api('/api/auth/logout', { method: 'POST' }) } catch { /* ignore */ }
      set({ ...empty(), user: null, status: 'signed-out' })
    },

    upsert(c, items) {
      const list = (Array.isArray(items) ? items : [items]) as { id: string }[]
      const current = get()[c] as { id: string }[]
      const byId = new Map(current.map((x) => [x.id, x]))
      const next = [...current]
      for (const it of list) {
        if (byId.has(it.id)) next[next.findIndex((x) => x.id === it.id)] = it
        else next.unshift(it)
      }
      set({ [c]: next } as any)
      void persist(c, list)
    },

    remove(c, id) {
      set({ [c]: (get()[c] as { id: string }[]).filter((x) => x.id !== id) } as any)
      void persist(c, [], id)
    },

    setStage(tripId, stage, note, place) {
      const t = get().trips.find((x) => x.id === tripId)
      if (!t) return
      const now = new Date().toISOString()
      const by = get().user?.name
      const next: Trip = {
        ...t,
        stage,
        currentPlace: stage === 'border' ? place ?? t.currentPlace : undefined,
        history: [...t.history, { stage, at: now, note: note || undefined, by, place }],
      }
      if (stage === 'transit' && !t.dispatchedAt) next.dispatchedAt = now
      if ((stage === 'offloading' || stage === 'pod') && !t.deliveredAt) next.deliveredAt = now
      if (stage === 'completed' || stage === 'cancelled') next.closedAt = now
      get().upsert('trips', next)
      // keep driver availability in step with the trip
      const d = get().drivers.find((x) => x.id === t.driverId)
      if (d) {
        const busy = !['planned', 'completed', 'cancelled'].includes(stage)
        const status = busy ? 'on_trip' : 'available'
        if (d.status !== status && d.status !== 'inactive') get().upsert('drivers', { ...d, status })
      }
    },

    loadDemo() {
      const demo = buildDemoData()
      set({ ...demo })
      if (get().mode === 'local') saveLocal(demo)
      else for (const c of COLLECTIONS) void persist(c, demo[c] as { id: string }[])
    },

    clearAll() {
      const blank = { ...empty(), settings: get().settings }
      set(blank)
      if (get().mode === 'local') saveLocal(blank)
    },

    notify(text, tone = 'ok') {
      set({ toast: { text, tone, at: Date.now() } })
    },

    company() {
      return { ...DEFAULT_SETTINGS, ...(get().settings[0] ?? {}) }
    },
  }
})


/** Company settings with defaults filled in. */
export const useCompany = () => useStore((s) => s.settings[0] ?? DEFAULT_SETTINGS)
