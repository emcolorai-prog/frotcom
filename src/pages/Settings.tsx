import { useRef, useState } from 'react'
import { CheckCircle2, CircleDashed, Download, Upload, PlugZap } from 'lucide-react'
import type { CompanySettings, Collections } from '@shared/types'
import { COLLECTIONS } from '@shared/types'
import { normalizePlate, uid } from '@shared/util'
import { useStore, useCompany } from '../lib/store'
import { api } from '../lib/api'
import { useLiveStore } from '../lib/live'
import { Badge, Button, Field, Input, PageHeader, Panel } from '../components/ui'
import { ChangePasswordPanel, UsersPanel } from './settings/Users'

interface FeedProbe { feed: string; ok: boolean; count?: number; error?: string }
interface FrotcomStatus { configured: boolean; ok: boolean; ms?: number; vehicles?: number; withPosition?: number; sampleRaw?: unknown; sampleNormalized?: unknown; error?: string; feeds?: FeedProbe[] }

const FEED_LABEL: Record<string, { label: string; unit: string; page: string }> = {
  alerts: { label: 'Alarms', unit: 'in the last 24 h', page: 'Alerts' },
  zones: { label: 'Places', unit: 'places', page: 'Geofences' },
  driving: { label: 'Eco-driving', unit: 'drivers, last 7 days', page: 'Driver behaviour' },
  history: { label: 'GPS history', unit: 'positions, last 2 h (one truck)', page: 'Route history' },
  fuel: { label: 'Fuel sensor', unit: 'readings, last 24 h (one truck)', page: 'Fuel, tank levels' },
}

function Integration({ done, title, vars, off }: { done: boolean; title: string; vars: string; off: string }) {
  return (
    <tr>
      <td className="w-8">{done ? <CheckCircle2 size={18} className="text-teal" /> : <CircleDashed size={18} className="text-faint" />}</td>
      <td className="font-semibold whitespace-nowrap">{title}</td>
      <td>{done ? <Badge tone="green">Connected</Badge> : <Badge>{off}</Badge>}</td>
      <td className="text-[12px] text-muted font-mono">{vars}</td>
    </tr>
  )
}

export default function SettingsPage() {
  const store = useStore()
  const { config, mode, user, vehicles, upsert, notify, loadDemo, clearAll } = store
  const company = useCompany()
  const [form, setForm] = useState<CompanySettings>(company)
  const [status, setStatus] = useState<FrotcomStatus | null>(null)
  const [testing, setTesting] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  async function test() {
    setTesting(true)
    try { setStatus(await api<FrotcomStatus>('/api/frotcom/status')) } catch (e: any) { setStatus({ configured: config.frotcom, ok: false, error: e?.message }) }
    setTesting(false)
    void useLiveStore.getState().refresh()
  }

  async function importFromFrotcom() {
    const feed = await api<{ positions: { frotcomId: string; plate: string; odometerKm?: number }[] }>('/api/frotcom/vehicles')
    const have = new Set(vehicles.map((v) => normalizePlate(v.plate)))
    const haveIds = new Set(vehicles.map((v) => v.frotcomId).filter(Boolean))
    const fresh = feed.positions.filter((p) => !have.has(normalizePlate(p.plate)) && !haveIds.has(p.frotcomId))
    // link existing trucks by plate
    const links = vehicles.filter((v) => !v.frotcomId).flatMap((v) => {
      const p = feed.positions.find((x) => normalizePlate(x.plate) === normalizePlate(v.plate))
      return p ? [{ ...v, frotcomId: p.frotcomId }] : []
    })
    if (links.length) upsert('vehicles', links)
    if (fresh.length) upsert('vehicles', fresh.map((p) => ({ id: uid('trk'), kind: 'truck' as const, plate: p.plate, make: '', model: '', status: 'active' as const, frotcomId: p.frotcomId, odometerKm: p.odometerKm })))
    notify(`Imported ${fresh.length} new truck${fresh.length === 1 ? '' : 's'}, linked ${links.length} existing`)
  }

  function exportBackup() {
    const s = useStore.getState()
    const data = Object.fromEntries(COLLECTIONS.map((c) => [c, s[c]]))
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), ...data }, null, 2)], { type: 'application/json' }))
    a.download = `fleet-backup-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
  }

  async function importBackup(file: File) {
    try {
      const data = JSON.parse(await file.text()) as Partial<Collections>
      let n = 0
      for (const c of COLLECTIONS) if (Array.isArray(data[c]) && data[c]!.length) { upsert(c, data[c] as any); n += data[c]!.length }
      notify(`Imported ${n} records`)
    } catch {
      notify('That file is not a valid backup. Choose a .json file exported from this page.', 'error')
    }
  }

  const isAdmin = user?.role === 'admin'

  return (
    <div className="max-w-[1100px]">
      <PageHeader title="Settings" />

      <div className="grid lg:grid-cols-2 gap-5">
        {config.auth === 'supabase' && isAdmin && <UsersPanel />}
        <Panel title="Integrations" flush>
          <table className="dtable">
            <tbody>
              <Integration done={config.auth === 'supabase' || config.auth === 'users'} title="User accounts" off="Demo login" vars={config.auth === 'users' ? 'APP_USERS' : 'SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY'} />
              <Integration done={config.frotcom} title="Frotcom GPS" off="Simulated" vars="FROTCOM_USERNAME, FROTCOM_PASSWORD" />
              <Integration done={mode === 'database'} title="Database" off="This browser" vars="POSTGRES_URL (Supabase) or DATABASE_URL" />
              <Integration done={config.email} title="Daily report email" off="Off" vars="RESEND_API_KEY, REPORT_TO, CRON_SECRET" />
            </tbody>
          </table>
        </Panel>

        <Panel
          title="Frotcom"
          actions={<Badge tone={config.frotcom ? 'green' : 'neutral'} dot>{config.frotcom ? 'Credentials set' : 'Not connected'}</Badge>}
        >
          <div className="flex flex-wrap gap-2">
            <Button icon={<PlugZap size={15} />} onClick={test} disabled={testing}>{testing ? 'Testing…' : 'Test connection'}</Button>
            <Button onClick={importFromFrotcom} disabled={!config.frotcom}>Import trucks from Frotcom</Button>
          </div>
          {status && (
            <div className="mt-4 text-[13.5px]">
              {!status.configured && <p className="text-muted">No Frotcom credentials configured.</p>}
              {status.configured && status.ok && (
                <p><b className="text-teal">Connected</b> in {status.ms} ms. Frotcom returned {status.vehicles} vehicles, {status.withPosition} with a GPS position.</p>
              )}
              {status.configured && !status.ok && <p className="text-red font-semibold">{status.error}</p>}
              {status.feeds && (
                <table className="dtable mt-3 border border-line-soft rounded-md">
                  <thead><tr><th>Feed</th><th>Result</th><th>Used by</th></tr></thead>
                  <tbody>
                    {status.feeds.map((f) => (
                      <tr key={f.feed}>
                        <td className="font-semibold whitespace-nowrap">{FEED_LABEL[f.feed]?.label ?? f.feed}</td>
                        <td>{f.ok ? <span><Badge tone={f.count ? 'green' : 'amber'}>{f.count ? 'Working' : 'No data'}</Badge> <span className="text-[12px] text-muted num">{f.count} {FEED_LABEL[f.feed]?.unit}</span></span> : <span><Badge tone="red">Failed</Badge> <span className="text-[12px] text-red">{f.error}</span></span>}</td>
                        <td className="text-[12.5px] text-muted whitespace-nowrap">{FEED_LABEL[f.feed]?.page}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {isAdmin && status.sampleRaw != null && (
                <details className="mt-3">
                  <summary className="cursor-pointer text-[13px] font-semibold">Sample vehicle (raw / mapped)</summary>
                  <pre className="mt-2 text-[11.5px] bg-paper border border-line rounded-md p-3 overflow-auto max-h-72">{JSON.stringify({ raw: status.sampleRaw, readAs: status.sampleNormalized }, null, 2)}</pre>
                </details>
              )}
            </div>
          )}
        </Panel>

        <Panel title="Company">
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Company name" className="sm:col-span-2"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="Address" className="sm:col-span-2"><Input value={form.address ?? ''} onChange={(e) => setForm({ ...form, address: e.target.value })} /></Field>
            <Field label="Phone"><Input value={form.phone ?? ''} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
            <Field label="Email"><Input value={form.email ?? ''} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
            <Field label="TIN"><Input value={form.tin ?? ''} onChange={(e) => setForm({ ...form, tin: e.target.value })} /></Field>
            <Field label="Default trip target (days)"><Input type="number" value={form.tripTargetDays} onChange={(e) => setForm({ ...form, tripTargetDays: Number(e.target.value) })} /></Field>
            <Field label="1 USD in TZS"><Input type="number" value={form.usdToTzs} onChange={(e) => setForm({ ...form, usdToTzs: Number(e.target.value) })} /></Field>
            <Field label="1 USD in ZMW"><Input type="number" step="0.01" value={form.usdToZmw} onChange={(e) => setForm({ ...form, usdToZmw: Number(e.target.value) })} /></Field>
            <Field label="Service interval (km)"><Input type="number" step="500" value={form.serviceIntervalKm ?? 15000} onChange={(e) => setForm({ ...form, serviceIntervalKm: Number(e.target.value) })} /></Field>
            <Field label="Fuel tank size (litres)"><Input type="number" step="10" value={form.tankLitres ?? 600} onChange={(e) => setForm({ ...form, tankLitres: Number(e.target.value) })} /></Field>
            <label className="sm:col-span-2 flex items-center gap-2.5 text-[13.5px] font-semibold cursor-pointer">
              <input type="checkbox" className="w-4 h-4 accent-[#14202e]" checked={form.autoStageFromGps !== false} onChange={(e) => setForm({ ...form, autoStageFromGps: e.target.checked })} />
              Update trip status from GPS when trucks enter or leave borders and offloading sites
            </label>
          </div>
          <div className="mt-4"><Button variant="primary" onClick={() => { upsert('settings', { ...form, id: 'company' }); notify('Company details saved') }}>Save company details</Button></div>
        </Panel>

        <Panel title="Data" actions={<Badge tone={mode === 'database' ? 'green' : 'amber'} dot>{mode === 'database' ? 'Shared database' : 'This browser'}</Badge>}>
          <div className="flex flex-wrap gap-2">
            <Button icon={<Download size={15} />} onClick={exportBackup}>Download backup</Button>
            <Button icon={<Upload size={15} />} onClick={() => fileRef.current?.click()}>Restore from backup</Button>
            <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && importBackup(e.target.files[0])} />
          </div>
          {isAdmin && (
            <div className="mt-5 pt-4 border-t border-line-soft">
              <div className="text-[13px] font-semibold mb-2">Sample data</div>
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => { if (confirm('Load the sample fleet? It is added alongside any existing records.')) { loadDemo(); notify('Sample data loaded') } }}>Load sample data</Button>
                {mode === 'local' && <Button variant="danger" onClick={() => { if (confirm('Delete every truck, driver, trip and record in this browser? Company details are kept.')) { clearAll(); notify('All records cleared') } }}>Clear all records</Button>}
              </div>
            </div>
          )}
        </Panel>
        {config.auth === 'supabase' && <ChangePasswordPanel />}
      </div>
    </div>
  )
}
