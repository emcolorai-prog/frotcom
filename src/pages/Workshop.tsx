import { useState } from 'react'
import clsx from 'clsx'
import { Plus } from 'lucide-react'
import type { JobCard, JobStatus, JobType } from '@shared/types'
import { uid, daysBetween } from '@shared/util'
import { useStore } from '../lib/store'
import { Badge, Button, Empty, PageHeader, Panel, Plate, Segmented, type Tone } from '../components/ui'
import { EntityForm, type FieldDef } from '../components/EntityForm'
import { fmtDate, fmtNum, fmtUsd } from '../lib/format'
import { useFleetLive } from '../lib/live'
import { useCompany } from '../lib/store'

const DEFAULT_INTERVAL = 15_000

/** Services due by kilometres, from the GPS odometer when Frotcom reports it. */
function ServiceDue() {
  const live = useFleetLive()
  const company = useCompany()
  const { upsert, notify } = useStore()
  const [all, setAll] = useState(false)
  const interval = company.serviceIntervalKm || DEFAULT_INTERVAL
  const rows = live.rows
    .map((r) => {
      const km = r.pos?.odometerKm ?? r.truck.odometerKm
      if (!km) return null
      const last = r.truck.lastServiceKm ?? Math.floor(km / interval) * interval
      const next = last + interval
      return { r, km, last, next, left: next - km }
    })
    .filter((x): x is NonNullable<typeof x> => !!x)
    .sort((a, b) => a.left - b.left)
  const due = rows.filter((x) => x.left < 2000)
  const shown = all ? rows : rows.slice(0, Math.max(5, due.length))
  const color = (left: number) => (left < 0 ? '#c8372d' : left < 2000 ? '#e8a317' : '#0f7c8c')

  return (
    <Panel
      title="Service due by kilometres"
      sub={`Every ${fmtNum(interval)} km, ${live.source === 'frotcom' ? 'odometer from Frotcom' : 'odometer from the truck record'}`}
      actions={<Badge tone={rows.some((x) => x.left < 0) ? 'red' : due.length ? 'amber' : 'green'}>{due.length} due</Badge>}
      flush
      className="mb-5"
    >
      <div className="overflow-x-auto">
        <table className="dtable">
          <thead>
            <tr><th>Truck</th><th className="text-right">Odometer</th><th className="text-right">Last service</th><th className="text-right">Next service</th><th className="min-w-[220px]">Remaining</th><th /></tr>
          </thead>
          <tbody>
            {shown.map(({ r, km, last, next, left }) => (
              <tr key={r.truck.id}>
                <td><Plate>{r.truck.plate}</Plate></td>
                <td className="num text-right">{fmtNum(km)} km</td>
                <td className="num text-right text-muted">{fmtNum(last)} km</td>
                <td className="num text-right">{fmtNum(next)} km</td>
                <td>
                  <div className="flex items-center gap-2.5">
                    <div className="h-2 w-28 rounded-full bg-line-soft overflow-hidden">
                      <div className="h-full rounded-full" style={{ width: `${Math.min(1, Math.max(0, (km - last) / interval)) * 100}%`, background: color(left) }} />
                    </div>
                    <span className={clsx('num font-semibold text-[13px] whitespace-nowrap', left < 0 ? 'text-red' : left < 2000 && 'text-amber-deep')}>
                      {left < 0 ? `${fmtNum(-left)} km overdue` : `${fmtNum(left)} km`}
                    </span>
                  </div>
                </td>
                <td className="text-right">
                  {left < 2000 && (
                    <Button size="sm" onClick={() => { upsert('vehicles', { ...r.truck, lastServiceKm: Math.round(km) }); notify(`${r.truck.plate} serviced at ${fmtNum(km)} km`) }}>Mark serviced</Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > shown.length || all ? (
        <div className="px-4 py-2.5 border-t border-line-soft">
          <button onClick={() => setAll(!all)} className="text-[13px] font-semibold text-teal hover:underline">{all ? 'Show due trucks only' : `Show all ${rows.length} trucks`}</button>
        </div>
      ) : null}
    </Panel>
  )
}

const STATUS: Record<JobStatus, { label: string; tone: Tone }> = {
  open: { label: 'Open', tone: 'neutral' },
  in_progress: { label: 'In progress', tone: 'violet' },
  waiting_parts: { label: 'Waiting for parts', tone: 'amber' },
  done: { label: 'Done', tone: 'green' },
}
const TYPE: Record<JobType, string> = { service: 'Service', repair: 'Repair', tyres: 'Tyres', breakdown: 'Breakdown', inspection: 'Inspection' }

export default function Workshop() {
  const { jobs, vehicles, upsert, remove, notify } = useStore()
  const [view, setView] = useState<'open' | 'done'>('open')
  const [editing, setEditing] = useState<Partial<JobCard> | null>(null)
  const plate = (id: string) => vehicles.find((v) => v.id === id)?.plate ?? '—'

  const rows = jobs.filter((j) => (view === 'open' ? j.status !== 'done' : j.status === 'done')).sort((a, b) => b.openedAt.localeCompare(a.openedAt))

  const fields: FieldDef[] = [
    { key: 'vehicleId', label: 'Truck or trailer', type: 'select', required: true, options: vehicles.filter((v) => v.status !== 'retired').map((v) => ({ value: v.id, label: `${v.plate} (${v.kind})` })) },
    { key: 'type', label: 'Job type', type: 'select', required: true, options: Object.entries(TYPE).map(([value, label]) => ({ value, label })) },
    { key: 'issue', label: 'Problem / work to do', required: true, wide: true },
    { key: 'status', label: 'Status', type: 'select', required: true, options: Object.entries(STATUS).map(([value, s]) => ({ value, label: s.label })) },
    { key: 'location', label: 'Where', placeholder: 'Dar yard, roadside at Makambako…' },
    { key: 'mechanic', label: 'Mechanic / garage' },
    { key: 'costUsd', label: 'Cost (USD)', type: 'number' },
    { key: 'odometerKm', label: 'Odometer (km)', type: 'number' },
  ]

  function save(j: JobCard) {
    const prev = jobs.find((x) => x.id === editing?.id)
    const next: JobCard = {
      ...j,
      id: editing?.id ?? uid('job'),
      jobNo: editing?.jobNo ?? `JC-${String(Math.max(400, ...jobs.map((x) => Number(x.jobNo.split('-')[1]) || 0)) + 1).padStart(4, '0')}`,
      openedAt: editing?.openedAt ?? new Date().toISOString(),
      closedAt: j.status === 'done' ? prev?.closedAt ?? new Date().toISOString() : undefined,
    }
    upsert('jobs', next)
    // keep the truck's status in step with open job cards
    const v = vehicles.find((x) => x.id === next.vehicleId)
    if (v && v.kind === 'truck') {
      const othersOpen = jobs.some((x) => x.id !== next.id && x.vehicleId === v.id && x.status !== 'done')
      const inShop = next.status !== 'done' || othersOpen
      if (inShop && v.status === 'active' && next.type !== 'inspection') upsert('vehicles', { ...v, status: 'workshop' })
      if (!inShop && v.status === 'workshop') upsert('vehicles', { ...v, status: 'active' })
    }
    notify(`${next.jobNo} saved`)
  }

  return (
    <div>
      <PageHeader title="Workshop" actions={<Button variant="accent" icon={<Plus size={16} />} onClick={() => setEditing({ status: 'open', type: 'repair' })}>New job card</Button>} />
      <ServiceDue />
      <div className="mb-4"><Segmented value={view} onChange={setView} options={[{ value: 'open', label: 'Open', count: jobs.filter((j) => j.status !== 'done').length }, { value: 'done', label: 'Done', count: jobs.filter((j) => j.status === 'done').length }]} /></div>
      <Panel flush>
        {rows.length === 0 ? <Empty title={view === 'open' ? 'No open job cards' : 'No finished jobs yet'}></Empty> : (
          <div className="overflow-x-auto">
            <table className="dtable">
              <thead><tr><th>Job</th><th>Unit</th><th>Type</th><th>Problem</th><th>Status</th><th>Where</th><th>Opened</th><th className="text-right">Days</th><th className="text-right">Cost</th></tr></thead>
              <tbody>
                {rows.map((j) => {
                  const d = Math.floor(daysBetween(j.openedAt, j.closedAt ?? new Date()))
                  return (
                    <tr key={j.id} className="clickable" onClick={() => setEditing(j)}>
                      <td className="font-semibold">{j.jobNo}</td>
                      <td><Plate trailer={vehicles.find((v) => v.id === j.vehicleId)?.kind === 'trailer'}>{plate(j.vehicleId)}</Plate></td>
                      <td>{TYPE[j.type]}</td>
                      <td className="max-w-[280px]">{j.issue}</td>
                      <td><Badge tone={STATUS[j.status].tone}>{STATUS[j.status].label}</Badge></td>
                      <td className="text-muted whitespace-nowrap">{j.location ?? '—'}</td>
                      <td className="text-muted whitespace-nowrap">{fmtDate(j.openedAt)}</td>
                      <td className={`num text-right ${d >= 3 && j.status !== 'done' ? 'text-red font-semibold' : ''}`}>{d}</td>
                      <td className="num text-right">{fmtUsd(j.costUsd)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      {editing && (
        <EntityForm<JobCard>
          title={editing.id ? `Edit ${editing.jobNo}` : 'New job card'}
          fields={fields}
          initial={editing}
          saveLabel={editing.id ? 'Save changes' : 'Open job card'}
          onClose={() => setEditing(null)}
          onDelete={editing.id ? () => { remove('jobs', editing.id!); notify(`${editing.jobNo} deleted`) } : undefined}
          onSave={save}
        />
      )}
    </div>
  )
}
