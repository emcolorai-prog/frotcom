import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Plus, Download } from 'lucide-react'
import type { Driver } from '@shared/types'
import { uid } from '@shared/util'
import { useStore } from '../lib/store'
import { Badge, Button, Empty, ExpiryCell, PageHeader, Panel, Plate, SearchBox, Segmented, type Tone } from '../components/ui'
import { EntityForm, type FieldDef } from '../components/EntityForm'
import { downloadCsv } from '../lib/csv'

const STATUS: Record<Driver['status'], { label: string; tone: Tone }> = {
  available: { label: 'Available', tone: 'teal' },
  on_trip: { label: 'On a trip', tone: 'violet' },
  off_duty: { label: 'Off duty', tone: 'neutral' },
  inactive: { label: 'Left company', tone: 'neutral' },
}

const FIELDS: FieldDef[] = [
  { key: 'name', label: 'Full name', required: true, wide: true },
  { key: 'phone', label: 'Phone / WhatsApp', type: 'tel', required: true, placeholder: '+255 7xx xxx xxx' },
  { key: 'status', label: 'Status', type: 'select', required: true, options: Object.entries(STATUS).map(([value, s]) => ({ value, label: s.label })) },
  { key: 'licenceNo', label: 'Licence number', required: true, section: 'Documents' },
  { key: 'licenceExpiry', label: 'Licence expiry', type: 'date' },
  { key: 'passportNo', label: 'Passport number' },
  { key: 'passportExpiry', label: 'Passport expiry', type: 'date' },
  { key: 'medicalExpiry', label: 'Medical certificate expiry', type: 'date' },
  { key: 'notes', label: 'Notes', type: 'textarea' },
]

export default function Drivers() {
  const { drivers, trips, vehicles, upsert, remove, notify } = useStore()
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState('')
  const [view, setView] = useState<'current' | 'inactive'>('current')
  const [editing, setEditing] = useState<Partial<Driver> | null>(() => drivers.find((d) => d.id === params.get('open')) ?? null)

  const stats = useMemo(() => {
    const since = Date.now() - 90 * 86_400_000
    const m = new Map<string, { trips: number; current?: (typeof trips)[number] }>()
    for (const t of trips) {
      const s = m.get(t.driverId) ?? { trips: 0 }
      if (t.stage === 'completed' && t.closedAt && new Date(t.closedAt).getTime() > since) s.trips++
      if (!['completed', 'cancelled', 'planned'].includes(t.stage)) s.current = t
      m.set(t.driverId, s)
    }
    return m
  }, [trips])

  const rows = drivers
    .filter((d) => (view === 'inactive' ? d.status === 'inactive' : d.status !== 'inactive'))
    .filter((d) => !q || `${d.name} ${d.phone} ${d.licenceNo}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name))

  function close() {
    setEditing(null)
    if (params.get('open')) setParams({}, { replace: true })
  }

  return (
    <div>
      <PageHeader
        title="Drivers"
        actions={<>
          <Button icon={<Download size={15} />} onClick={() => downloadCsv('drivers.csv', [['Name', 'Phone', 'Status', 'Licence', 'Licence expiry', 'Passport', 'Passport expiry', 'Medical expiry'], ...rows.map((d) => [d.name, d.phone, STATUS[d.status].label, d.licenceNo, d.licenceExpiry, d.passportNo, d.passportExpiry, d.medicalExpiry])])}>Export CSV</Button>
          <Button variant="accent" icon={<Plus size={16} />} onClick={() => setEditing({ status: 'available' })}>Add driver</Button>
        </>}
      />
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <Segmented value={view} onChange={setView} options={[{ value: 'current', label: 'Current', count: drivers.filter((d) => d.status !== 'inactive').length }, { value: 'inactive', label: 'Left company', count: drivers.filter((d) => d.status === 'inactive').length }]} />
        <div className="flex-1" />
        <SearchBox value={q} onChange={setQ} placeholder="Name, phone or licence" />
      </div>
      <Panel flush>
        {rows.length === 0 ? (
          <Empty title="No drivers here" action={<Button variant="accent" icon={<Plus size={16} />} onClick={() => setEditing({ status: 'available' })}>Add driver</Button>}>Add drivers to assign them to trip tickets and track their documents.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="dtable">
              <thead><tr><th>Driver</th><th>Phone</th><th>Status</th><th>Current trip</th><th className="text-right">Trips (90 d)</th><th>Licence</th><th>Passport</th><th>Medical</th></tr></thead>
              <tbody>
                {rows.map((d) => {
                  const s = stats.get(d.id)
                  const truck = s?.current ? vehicles.find((v) => v.id === s.current!.truckId) : undefined
                  return (
                    <tr key={d.id} className="clickable" onClick={() => setEditing(d)}>
                      <td className="font-semibold whitespace-nowrap">{d.name}</td>
                      <td className="whitespace-nowrap"><a href={`tel:${d.phone.replace(/\s/g, '')}`} onClick={(e) => e.stopPropagation()} className="hover:underline">{d.phone}</a></td>
                      <td><Badge tone={STATUS[d.status].tone}>{STATUS[d.status].label}</Badge></td>
                      <td className="whitespace-nowrap">{s?.current ? <span className="inline-flex items-center gap-2">{truck && <Plate>{truck.plate}</Plate>}<span className="text-muted text-[12.5px]">to {s.current.destination}</span></span> : <span className="text-faint">—</span>}</td>
                      <td className="num text-right">{s?.trips ?? 0}</td>
                      <td className="whitespace-nowrap"><ExpiryCell date={d.licenceExpiry} /></td>
                      <td className="whitespace-nowrap"><ExpiryCell date={d.passportExpiry} /></td>
                      <td className="whitespace-nowrap"><ExpiryCell date={d.medicalExpiry} /></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      {editing && (
        <EntityForm<Driver>
          title={editing.id ? `Edit ${editing.name}` : 'Add driver'}
          fields={FIELDS}
          initial={editing}
          saveLabel={editing.id ? 'Save changes' : 'Add driver'}
          onClose={close}
          onDelete={editing.id ? () => { if (confirm(`Delete ${editing.name}? To keep their history, set status to "Left company" instead.`)) { remove('drivers', editing.id!); notify(`Deleted ${editing.name}`) } } : undefined}
          onSave={(d) => { upsert('drivers', { ...d, id: editing.id ?? uid('drv') }); notify(`Saved ${d.name}`) }}
        />
      )}
    </div>
  )
}
