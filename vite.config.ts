import { defineConfig, loadEnv, type Plugin, type ViteDevServer } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import fs from 'node:fs'
import path from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'

/**
 * Runs the Vercel functions in /api inside the Vite dev server, so `npm run dev`
 * behaves like production (login, Frotcom proxy, database, reports).
 */
function vercelApiDev(): Plugin {
  return {
    name: 'vercel-api-dev',
    configureServer(server: ViteDevServer) {
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost')
        // Only function routes; source modules (e.g. /api/_lib/shared/types.ts) are served by Vite.
        if (!url.pathname.startsWith('/api/') || /\.[a-z]+$/i.test(url.pathname)) return next()
        const rel = url.pathname.replace(/^\/api\//, '').replace(/\/$/, '')
        const file = path.resolve(import.meta.dirname, 'api', `${rel}.ts`)
        if (rel.split('/').some((p) => p.startsWith('_')) || !fs.existsSync(file)) {
          res.statusCode = 404
          res.setHeader('content-type', 'application/json')
          return res.end(JSON.stringify({ error: 'Not found' }))
        }
        try {
          const chunks: Buffer[] = []
          for await (const c of req) chunks.push(c as Buffer)
          const raw = Buffer.concat(chunks).toString('utf8')
          const r = req as any
          r.query = Object.fromEntries(url.searchParams)
          try { r.body = raw ? JSON.parse(raw) : undefined } catch { r.body = raw }
          const s = res as any
          s.status = (code: number) => { res.statusCode = code; return s }
          s.json = (data: unknown) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(data)); return s }
          s.send = (data: string) => { res.end(data); return s }
          const mod = await server.ssrLoadModule(file)
          await mod.default(r, s)
        } catch (err) {
          console.error(err)
          res.statusCode = 500
          res.end(JSON.stringify({ error: String(err) }))
        }
      })
    },
  }
}

export default defineConfig(({ mode }) => {
  // Make server-side env (no VITE_ prefix) visible to the dev API functions.
  Object.assign(process.env, loadEnv(mode, process.cwd(), ''))
  return {
    plugins: [react(), tailwindcss(), vercelApiDev()],
    resolve: { alias: { '@shared': path.resolve(import.meta.dirname, 'api/_lib/shared') } },
    build: {
      chunkSizeWarningLimit: 900,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/recharts') || id.includes('node_modules/d3')) return 'charts'
            if (id.includes('node_modules/leaflet') || id.includes('node_modules/react-leaflet')) return 'map'
          },
        },
      },
    },
  }
})
