import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Plus, Download } from 'lucide-react'
import type { Trip, TripStage } from '@shared/types'
import { ACTIVE_STAGES, STAGE, STAGES } from '@shared/stages'
import { daysBetween } from '@shared/util'
import { lastEventAt } from '@shared/status'
import { useStore } from '../lib/store'
import { Badge, Button, Empty, PageHeader, Panel, Plate, SearchBox, Segmented, Select, StageBadge } from '../components/ui'
import { ago, fmtDate, fmtUsd } from '../lib/format'
import { downloadCsv } from '../lib/csv'
import { TripForm } from './TripForm'
import { TripDetail } from './TripDetail'

type View = 'active' | 'planned' | 'completed' | 'cancelled' | 'all'

export default function Trips() {
  const { trips, vehicles, drivers, customers } = useStore()
  const [params, setParams] = useSearchParams()
  const [view, setView] = useState<View>(params.get('stage') === 'completed' ? 'completed' : 'active')
  const [stage, setStageFilter] = useState<TripStage | ''>((params.get('stage') as TripStage) || '')
  const [q, setQ] = useState(params.get('q') ?? '')
  const [creating, setCreating] = useState(false)
  const openId = params.get('open')
  const open = trips.find((t) => t.id === openId)

  const plate = (id?: string) => vehicles.find((v) => v.id === id)?.plate ?? '—'
  const driverName = (id: string) => drivers.find((d) => d.id === id)?.name ?? '—'
  const customerName = (id: string) => customers.find((c) => c.id === id)?.name ?? '—'

  const inView = (t: Trip, v: View) =>
    v === 'all' ? true : v === 'active' ? ACTIVE_STAGES.includes(t.stage) : v === 'planned' ? t.stage === 'planned' : t.stage === v

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase()
    return trips
      .filter((t) => inView(t, view))
      .filter((t) => !stage || t.stage === stage)
      .filter((t) => !term || [t.ticketNo, plate(t.truckId), plate(t.trailerId), driverName(t.driverId), customerName(t.customerId), t.destination, t.cargo, t.invoiceNo].join(' ').toLowerCase().includes(term))
      .sort((a, b) => (view === 'active' ? daysBetween(b.dispatchedAt ?? b.createdAt) - daysBetween(a.dispatchedAt ?? a.createdAt) : b.createdAt.localeCompare(a.createdAt)))
  }, [trips, view, stage, q, vehicles, drivers, customers])

  const counts = (v: View) => trips.filter((t) => inView(t, v)).length

  function openTrip(id: string | null) {
    const p = new URLSearchParams(params)
    if (id) p.set('open', id)
    else p.delete('open')
    setParams(p, { replace: true })
  }

  function exportCsv() {
    downloadCsv(`trips-${view}-${new Date().toISOString().slice(0, 10)}.csv`, [
      ['Ticket', 'Status', 'Border/place', 'Truck', 'Trailer', 'Driver', 'Customer', 'From', 'To', 'Cargo', 'Weight (t)', 'Rate (USD)', 'Created', 'Dispatched', 'Delivered', 'Closed', 'Days', 'Planned days', 'POD', 'Invoice'],
      ...rows.map((t) => [t.ticketNo, STAGE[t.stage].label, t.currentPlace, plate(t.truckId), plate(t.trailerId), driverName(t.driverId), customerName(t.customerId), t.origin, t.destination, t.cargo, t.weightT, t.rateUsd, t.createdAt.slice(0, 10), t.dispatchedAt?.slice(0, 10), t.deliveredAt?.slice(0, 10), t.closedAt?.slice(0, 10), Math.ceil(daysBetween(t.dispatchedAt ?? t.createdAt, t.closedAt ?? new Date())), t.plannedDays, t.podReceived ? 'Yes' : 'No', t.invoiceNo]),
    ])
  }

  return (
    <div>
      <PageHeader
        title="Trip tickets"
        actions={<>
          <Button onClick={exportCsv} icon={<Download size={15} />}>Export CSV</Button>
          <Button variant="accent" onClick={() => setCreating(true)} icon={<Plus size={16} />}>New trip ticket</Button>
        </>}
      />

      <div className="flex flex-wrap items-center gap-3 mb-4">
        <Segmented<View>
          value={view}
          onChange={(v) => { setView(v); setStageFilter('') }}
          options={[
            { value: 'active', label: 'On the road', count: counts('active') },
            { value: 'planned', label: 'Planned', count: counts('planned') },
            { value: 'completed', label: 'Completed', count: counts('completed') },
            { value: 'cancelled', label: 'Cancelled', count: counts('cancelled') },
            { value: 'all', label: 'All', count: trips.length },
          ]}
        />
        {view === 'active' && (
          <Select value={stage} onChange={(e) => setStageFilter(e.target.value as TripStage)} className="!w-52 !h-9" aria-label="Filter by stage">
            <option value="">Every stage</option>
            {STAGES.filter((s) => ACTIVE_STAGES.includes(s.key)).map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </Select>
        )}
        <div className="flex-1" />
        <SearchBox value={q} onChange={setQ} placeholder="Ticket, plate, driver, customer…" />
      </div>

      <Panel flush>
        {rows.length === 0 ? (
          <Empty title={q || stage ? 'No trips match these filters' : 'No trips here yet'} action={!q && !stage ? <Button variant="accent" onClick={() => setCreating(true)} icon={<Plus size={16} />}>New trip ticket</Button> : <Button onClick={() => { setQ(''); setStageFilter('') }}>Clear filters</Button>}>
            {q || stage ? 'Try a different search or stage.' : 'Create a trip ticket when a load is confirmed. It appears here and on the corridor.'}
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="dtable">
              <thead>
                <tr>
                  <th>Ticket</th><th>Truck</th><th>Driver</th><th>Customer</th><th>Route</th><th>Status</th><th className="text-right">Day</th><th>Last update</th><th className="text-right">Rate</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((t) => {
                  const days = daysBetween(t.dispatchedAt ?? t.createdAt, t.closedAt ?? new Date())
                  const late = ACTIVE_STAGES.includes(t.stage) && days > t.plannedDays
                  return (
                    <tr key={t.id} className="clickable" onClick={() => openTrip(t.id)}>
                      <td className="font-semibold whitespace-nowrap">{t.ticketNo}</td>
                      <td><div className="flex gap-1.5"><Plate>{plate(t.truckId)}</Plate></div></td>
                      <td className="whitespace-nowrap">{driverName(t.driverId)}</td>
                      <td className="max-w-[200px] truncate" title={customerName(t.customerId)}>{customerName(t.customerId)}</td>
                      <td className="whitespace-nowrap">{t.origin === 'Dar es Salaam' ? 'Dar' : t.origin} to {t.destination}</td>
                      <td><StageBadge trip={t} /></td>
                      <td className="num text-right whitespace-nowrap">
                        {t.stage === 'planned' ? <span className="text-faint">—</span> : <span className={late ? 'text-red font-bold' : ''}>{Math.max(1, Math.ceil(days))}<span className="text-faint font-normal">/{t.plannedDays}</span></span>}
                        {late && <Badge tone="red" className="ml-1.5">Late</Badge>}
                      </td>
                      <td className="text-muted whitespace-nowrap">{['completed', 'cancelled'].includes(t.stage) ? fmtDate(t.closedAt) : ago(lastEventAt(t))}</td>
                      <td className="num text-right">{fmtUsd(t.rateUsd)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {creating && <TripForm onClose={() => setCreating(false)} onSaved={(id) => openTrip(id)} />}
      {open && <TripDetail trip={open} onClose={() => openTrip(null)} />}
    </div>
  )
}
