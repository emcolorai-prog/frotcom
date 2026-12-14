import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Plus, Download } from 'lucide-react'
import type { Vehicle } from '@shared/types'
import { uid, daysUntil } from '@shared/util'
import { useStore } from '../lib/store'
import { useFleetLive } from '../lib/live'
import { Badge, Button, Empty, ExpiryCell, PageHeader, Panel, Plate, SearchBox, Segmented, StageBadge, type Tone } from '../components/ui'
import { EntityForm, type FieldDef } from '../components/EntityForm'
import { ago, fmtNum } from '../lib/format'
import { downloadCsv } from '../lib/csv'

const STATUS: Record<Vehicle['status'], { label: string; tone: Tone }> = {
  active: { label: 'Active', tone: 'teal' },
  workshop: { label: 'In workshop', tone: 'amber' },
  parked: { label: 'Parked', tone: 'neutral' },
  retired: { label: 'Retired', tone: 'neutral' },
}

export default function Fleet() {
  const { vehicles, drivers, trips, upsert, remove, notify } = useStore()
  const live = useFleetLive()
  const [params, setParams] = useSearchParams()
  const [kind, setKind] = useState<'truck' | 'trailer'>(vehicles.find((v) => v.id === params.get('open'))?.kind ?? 'truck')
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<Partial<Vehicle> | null>(() => vehicles.find((v) => v.id === params.get('open')) ?? null)

  const trailers = vehicles.filter((v) => v.kind === 'trailer')
  const activeTrip = useMemo(() => new Map(trips.filter((t) => !['completed', 'cancelled'].includes(t.stage)).map((t) => [t.truckId, t])), [trips])
  const liveBy = useMemo(() => new Map(live.rows.map((r) => [r.truck.id, r])), [live.rows])

  const rows = vehicles
    .filter((v) => v.kind === kind)
    .filter((v) => !q || `${v.plate} ${v.make} ${v.model}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => (a.status === 'retired' ? 1 : 0) - (b.status === 'retired' ? 1 : 0) || a.plate.localeCompare(b.plate))

  const docsDue = (v: Vehicle) => [v.insuranceExpiry, v.roadLicenceExpiry, v.inspectionExpiry, v.comesaExpiry].filter((d) => (daysUntil(d) ?? 999) <= 30).length

  const fields: FieldDef[] = [
    { key: 'plate', label: 'Registration plate', required: true, placeholder: 'T 123 ABC' },
    { key: 'status', label: 'Status', type: 'select', required: true, options: Object.entries(STATUS).map(([value, s]) => ({ value, label: s.label })) },
    { key: 'make', label: 'Make', placeholder: kind === 'truck' ? 'Scania' : 'Afrit' },
    { key: 'model', label: 'Model / body', placeholder: kind === 'truck' ? 'R 460' : 'Tri-axle flatdeck' },
    { key: 'year', label: 'Year', type: 'number' },
    { key: 'vin', label: 'Chassis / VIN' },
    ...(kind === 'truck'
      ? ([
          { key: 'trailerId', label: 'Coupled trailer', type: 'select', options: trailers.map((t) => ({ value: t.id, label: t.plate })) },
          { key: 'driverId', label: 'Regular driver', type: 'select', options: drivers.map((d) => ({ value: d.id, label: d.name })) },
          { key: 'odometerKm', label: 'Odometer (km)', type: 'number' },
          { key: 'frotcomId', label: 'Frotcom vehicle ID', hint: 'Leave empty to match by plate' },
        ] as FieldDef[])
      : []),
    { key: 'insuranceExpiry', label: 'Insurance expiry', type: 'date', section: 'Documents' },
    { key: 'roadLicenceExpiry', label: 'Road licence expiry', type: 'date' },
    { key: 'inspectionExpiry', label: 'Inspection expiry', type: 'date' },
    { key: 'comesaExpiry', label: 'COMESA yellow card expiry', type: 'date' },
    { key: 'notes', label: 'Notes', type: 'textarea' },
  ]

  function close() {
    setEditing(null)
    if (params.get('open')) setParams({}, { replace: true })
  }

  return (
    <div>
      <PageHeader
        title="Trucks & trailers"
        actions={<>
          <Button icon={<Download size={15} />} onClick={() => downloadCsv(`${kind}s.csv`, [['Plate', 'Make', 'Model', 'Year', 'Status', 'Odometer', 'Insurance', 'Road licence', 'Inspection', 'COMESA'], ...rows.map((v) => [v.plate, v.make, v.model, v.year, STATUS[v.status].label, v.odometerKm, v.insuranceExpiry, v.roadLicenceExpiry, v.inspectionExpiry, v.comesaExpiry])])}>Export CSV</Button>
          <Button variant="accent" icon={<Plus size={16} />} onClick={() => setEditing({ kind, status: 'active' })}>Add {kind}</Button>
        </>}
      />
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <Segmented value={kind} onChange={setKind} options={[{ value: 'truck', label: 'Trucks', count: vehicles.filter((v) => v.kind === 'truck').length }, { value: 'trailer', label: 'Trailers', count: trailers.length }]} />
        <div className="flex-1" />
        <SearchBox value={q} onChange={setQ} placeholder="Plate, make or model" />
      </div>
      <Panel flush>
        {rows.length === 0 ? (
          <Empty title={`No ${kind}s yet`} action={<Button variant="accent" icon={<Plus size={16} />} onClick={() => setEditing({ kind, status: 'active' })}>Add {kind}</Button>}>
            {kind === 'truck' ? 'Add trucks here, or import them from Frotcom in Settings once it is connected.' : 'Add trailers, then couple them to trucks.'}
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="dtable">
              <thead>
                <tr>
                  <th>Plate</th><th>Vehicle</th><th>Status</th>
                  {kind === 'truck' && <><th>Trailer</th><th>Driver</th><th>Current work</th><th>GPS</th><th className="text-right">Odometer</th></>}
                  <th>Insurance</th><th>Road licence</th><th>Inspection</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((v) => {
                  const trip = activeTrip.get(v.id)
                  const lv = liveBy.get(v.id)
                  const due = docsDue(v)
                  return (
                    <tr key={v.id} className="clickable" onClick={() => setEditing(v)}>
                      <td><Plate trailer={v.kind === 'trailer'}>{v.plate}</Plate></td>
                      <td className="whitespace-nowrap">{[v.make, v.model].filter(Boolean).join(' ') || <span className="text-faint">—</span>}{v.year ? <span className="text-muted"> {v.year}</span> : null}</td>
                      <td className="whitespace-nowrap"><Badge tone={STATUS[v.status].tone}>{STATUS[v.status].label}</Badge>{due > 0 && <Badge tone="red" className="ml-1.5">{due} doc{due > 1 ? 's' : ''} due</Badge>}</td>
                      {kind === 'truck' && <>
                        <td>{v.trailerId ? <Plate trailer>{vehicles.find((t) => t.id === v.trailerId)?.plate}</Plate> : <span className="text-faint">—</span>}</td>
                        <td className="whitespace-nowrap">{drivers.find((d) => d.id === v.driverId)?.name ?? <span className="text-faint">—</span>}</td>
                        <td className="whitespace-nowrap">{trip ? <span className="inline-flex items-center gap-2"><StageBadge trip={trip} /><span className="text-muted text-[12.5px]">{trip.ticketNo}</span></span> : <span className="text-faint">Free</span>}</td>
                        <td className="whitespace-nowrap text-[12.5px]">{lv?.pos ? <span className={lv.motion === 'offline' ? 'text-red font-semibold' : 'text-muted'}>{ago(lv.pos.lastSeen)}</span> : <span className="text-faint">Not linked</span>}</td>
                        <td className="num text-right">{v.odometerKm ? `${fmtNum(lv?.pos?.odometerKm ?? v.odometerKm)} km` : '—'}</td>
                      </>}
                      <td className="whitespace-nowrap"><ExpiryCell date={v.insuranceExpiry} /></td>
                      <td className="whitespace-nowrap"><ExpiryCell date={v.roadLicenceExpiry} /></td>
                      <td className="whitespace-nowrap"><ExpiryCell date={v.inspectionExpiry} /></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      {editing && (
        <EntityForm<Vehicle>
          title={editing.id ? `Edit ${editing.plate}` : `Add ${editing.kind ?? kind}`}
          fields={fields}
          initial={editing}
          saveLabel={editing.id ? 'Save changes' : `Add ${editing.kind ?? kind}`}
          onClose={close}
          onDelete={editing.id ? () => { if (confirm(`Delete ${editing.plate}? Past trips keep their records.`)) { remove('vehicles', editing.id!); notify(`Deleted ${editing.plate}`) } } : undefined}
          onSave={(v) => { upsert('vehicles', { ...v, id: editing.id ?? uid(kind === 'truck' ? 'trk' : 'trl'), kind: (editing.kind ?? kind) as Vehicle['kind'] }); notify(`Saved ${v.plate}`) }}
        />
      )}
    </div>
  )
}
