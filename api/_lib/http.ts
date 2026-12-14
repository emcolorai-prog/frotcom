import type { IncomingMessage, ServerResponse } from 'node:http'

/** Minimal shape of Vercel's Node request/response helpers (also provided by the dev server). */
export type Req = IncomingMessage & { query: Record<string, string | string[] | undefined>; body?: any; cookies?: Record<string, string> }
export type Res = ServerResponse & { status(code: number): Res; json(data: unknown): Res; send(data: string): Res }

export function q(req: Req, key: string): string | undefined {
  const v = req.query?.[key]
  return Array.isArray(v) ? v[0] : v
}

export function method(req: Req, res: Res, ...allowed: string[]): boolean {
  if (allowed.includes(req.method ?? 'GET')) return true
  res.setHeader('allow', allowed.join(', '))
  res.status(405).json({ error: `Use ${allowed.join(' or ')}` })
  return false
}

export function body<T = any>(req: Req): T {
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body) } catch { return {} as T }
  }
  return (req.body ?? {}) as T
}

export function parseCookies(req: Req): Record<string, string> {
  const out: Record<string, string> = {}
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=')
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim())
  }
  return out
}

export const isProd = () => process.env.VERCEL_ENV === 'production' || process.env.NODE_ENV === 'production'
