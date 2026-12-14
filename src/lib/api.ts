import type { SessionUser } from '@shared/types'

export interface AppConfig {
  frotcom: boolean
  database: boolean
  email: boolean
  demoLogin: boolean
  /** Where accounts come from */
  auth?: 'supabase' | 'users' | 'demo' | 'closed'
  companyName: string
}

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message) }
}

export async function api<T = any>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = init
  const r = await fetch(path, {
    credentials: 'same-origin',
    ...rest,
    headers: { ...(json !== undefined ? { 'content-type': 'application/json' } : {}), ...(rest.headers ?? {}) },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  })
  const text = await r.text()
  let data: any = undefined
  try { data = text ? JSON.parse(text) : undefined } catch { data = text }
  if (!r.ok) throw Object.assign(new ApiError(data?.error ?? `Request failed (${r.status})`, r.status), { data })
  return data as T
}

export async function fetchSession(): Promise<{ user: SessionUser | null; config: AppConfig }> {
  try {
    return await api('/api/auth/me')
  } catch (e: any) {
    if (e instanceof ApiError && e.status === 401 && (e as any).data?.config) return { user: null, config: (e as any).data.config }
    // API unreachable (e.g. static preview): fall back to demo mode
    return { user: null, config: { frotcom: false, database: false, email: false, demoLogin: true, auth: 'demo', companyName: '' } }
  }
}
