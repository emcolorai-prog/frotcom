import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Printer, Pencil, MapPin, Trash2, ChevronRight } from 'lucide-react'
import type { Currency, ExpenseCategory, Trip, TripStage } from '@shared/types'
import { STAGE, STAGES, nextStage, BORDERS } from '@shared/stages'
import { daysBetween, uid } from '@shared/util'
import { toUsd } from '@shared/report'
import { useStore, useCompany } from '../lib/store'
import { useFleetLive } from '../lib/live'
import { Badge, Button, Drawer, Field, Input, Modal, Plate, Select, StageBadge } from '../components/ui'
import { ago, fmtDate, fmtDateTime, fmtMoney, fmtNum, fmtUsd, todayIso } from '../lib/format'
import { TripForm } from './TripForm'

const DRC = /Lubumbashi|Kolwezi|Likasi/

/** The usual next step. DRC-bound trucks clear Tunduma, drive on, then clear Kasumbalesa. */
function suggestNext(trip: Trip): { stage: TripStage; place?: string; label: string } | undefined {
  const drc = DRC.test(trip.destination) && !DRC.test(trip.origin)
  const crossed = (p: string) => trip.history.some((h) => h.stage === 'border' && h.place?.includes(p))
  if (drc && trip.stage === 'border' && trip.currentPlace?.includes('Tunduma')) return { stage: 'transit', label: 'Cleared Tunduma, in transit' }
  if (drc && trip.stage === 'transit' && crossed('Tunduma') && !crossed('Kasumbalesa')) return { stage: 'border', place: 'Kasumbalesa', label: 'At Kasumbalesa' }
  const n = nextStage(trip.stage)
  if (!n) return undefined
  if (n === 'border') return { stage: n, place: 'Tunduma / Nakonde', label: 'At Tunduma / Nakonde' }
  return { stage: n, label: STAGE[n].label }
}

const EXPENSE_LABEL: Record<ExpenseCategory, string> = { fuel: 'Fuel', border: 'Border & clearing', driver: 'Driver allowance', tolls: 'Tolls & weighbridge', repairs: 'Repairs & tyres', fines: 'Fines', other: 'Other' }

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-1.5 text-[13.5px]">
      <span className="text-muted">{label}</span>
      <span className="text-right font-medium">{children}</span>
    </div>
  )
}

function StageDialog({ trip, onClose }: { trip: Trip; onClose: () => void }) {
  const setStage = useStore((s) => s.setStage)
  const notify = useStore((s) => s.notify)
  const [stage, setS] = useState<TripStage>(suggestNext(trip)?.stage ?? trip.stage)
  const [place, setPlace] = useState(suggestNext(trip)?.place ?? trip.currentPlace ?? 'Tunduma / Nakonde')
  const [note, setNote] = useState('')
  return (
    <Modal
      title={`Update ${trip.ticketNo}`}
      onClose={onClose}
      width={480}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={() => { setStage(trip.id, stage, note, stage === 'border' ? place : undefined); notify(`${trip.ticketNo}: ${STAGE[stage].label}`); onClose() }}>Save status</Button></>}
    >
      <div className="space-y-4">
        <Field label="New status">
          <Select value={stage} onChange={(e) => setS(e.target.value as TripStage)}>
            {STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </Select>
        </Field>
        {stage === 'border' && (
          <Field label="Border">
            <Input list="borders" value={place} onChange={(e) => setPlace(e.target.value)} />
            <datalist id="borders">{BORDERS.map((b) => <option key={b} value={b} />)}</datalist>
          </Field>
        )}
        <Field label="Note" hint="Visible in the trip timeline and reports">
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Documents submitted to agent at 09:30" />
        </Field>
      </div>
    </Modal>
  )
}

function ExpenseForm({ trip, onClose }: { trip: Trip; onClose: () => void }) {
  const upsert = useStore((s) => s.upsert)
  const [f, setF] = useState({ date: todayIso(), category: 'border' as ExpenseCategory, amount: '', currency: 'USD' as Currency, note: '' })
  return (
    <Modal
      title="Add trip expense"
      onClose={onClose}
      width={520}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!Number(f.amount)} onClick={() => {
        upsert('trips', { ...trip, expenses: [...trip.expenses, { id: uid('exp'), date: new Date(f.date + 'T12:00:00').toISOString(), category: f.category, amount: Number(f.amount), currency: f.currency, note: f.note || undefined }] })
        onClose()
      }}>Add expense</Button></>}
    >
      <div className="grid grid-cols-2 gap-4">
        <Field label="Type">
          <Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value as ExpenseCategory })}>
            {Object.entries(EXPENSE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </Field>
        <Field label="Date"><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label="Amount"><Input type="number" min="0" step="0.01" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
        <Field label="Currency">
          <Select value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value as Currency })}>
            <option>USD</option><option>TZS</option><option>ZMW</option>
          </Select>
        </Field>
        <Field label="Note" className="col-span-2"><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Receipt number, place, who was paid" /></Field>
      </div>
    </Modal>
  )
}

export function TripDetail({ trip, onClose }: { trip: Trip; onClose: () => void }) {
  const { vehicles, drivers, customers, fuel, upsert, setStage, notify } = useStore()
  const company = useCompany()
  const live = useFleetLive()
  const [stageOpen, setStageOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [addingExpense, setAddingExpense] = useState(false)

  const truck = vehicles.find((v) => v.id === trip.truckId)
  const trailer = vehicles.find((v) => v.id === trip.trailerId)
  const driver = drivers.find((d) => d.id === trip.driverId)
  const customer = customers.find((c) => c.id === trip.customerId)
  const pos = live.rows.find((r) => r.truck.id === trip.truckId)
  const days = daysBetween(trip.dispatchedAt ?? trip.createdAt, trip.closedAt ?? new Date())
  const late = !['completed', 'cancelled', 'planned'].includes(trip.stage) && days > trip.plannedDays
  const next = suggestNext(trip)

  const money = useMemo(() => {
    const fuelRows = fuel.filter((f) => f.tripId === trip.id)
    const fuelUsd = fuelRows.reduce((s, f) => s + toUsd(f.litres * f.pricePerLitre, f.currency, company), 0)
    const expUsd = trip.expenses.reduce((s, e) => s + toUsd(e.amount, e.currency, company), 0)
    return { fuelUsd, fuelL: fuelRows.reduce((s, f) => s + f.litres, 0), expUsd, profit: trip.rateUsd - fuelUsd - expUsd }
  }, [fuel, trip, company])

  return (
    <Drawer
      onClose={onClose}
      width={620}
      title={<span className="flex items-center gap-2.5">{trip.ticketNo} <StageBadge trip={trip} />{late && <Badge tone="red">Late</Badge>}</span>}
      sub={<span>{customer?.name ?? 'No customer'}: {trip.origin} to {trip.destination}</span>}
    >
      <div className="px-5 py-4 border-b border-line-soft flex flex-wrap gap-2">
        {next && trip.stage !== 'cancelled' && (
          <Button variant="primary" onClick={() => { setStage(trip.id, next.stage, undefined, next.place); notify(`${trip.ticketNo}: ${next.label}`) }} icon={<ChevronRight size={16} />}>
            {next.label}
          </Button>
        )}
        <Button onClick={() => setStageOpen(true)}>Update status</Button>
        <Link to={`/trips/${trip.id}/print`} target="_blank"><Button icon={<Printer size={15} />}>Print ticket</Button></Link>
        <Button variant="ghost" onClick={() => setEditing(true)} icon={<Pencil size={15} />}>Edit</Button>
      </div>

      <div className="px-5 py-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 items-center border-b border-line-soft">
        <span className="text-muted text-[13px]">Truck</span>
        <span className="flex items-center gap-2 flex-wrap">{truck ? <Plate>{truck.plate}</Plate> : '—'}{trailer && <Plate trailer>{trailer.plate}</Plate>}</span>
        <span className="text-muted text-[13px]">Driver</span>
        <span className="text-[13.5px] font-medium">{driver?.name ?? '—'} <span className="text-muted font-normal">{driver?.phone}</span></span>
        <span className="text-muted text-[13px]">Position</span>
        <span className="text-[13.5px]">
          {pos?.pos ? (
            <span className="inline-flex items-center gap-2 flex-wrap">
              <MapPin size={14} className="text-teal" />
              {pos.motion === 'moving' ? `Moving at ${Math.round(pos.pos.speedKmh)} km/h` : pos.motion === 'offline' ? 'No signal' : 'Stopped'}
              {pos.pos.address ? `, ${pos.pos.address}` : ''}
              <span className="text-muted">({ago(pos.pos.lastSeen)}{live.source === 'demo' ? ', simulated' : ''})</span>
              <Link className="text-teal font-semibold hover:underline" to={`/tracking?truck=${trip.truckId}`}>Show on map</Link>
            </span>
          ) : <span className="text-muted">No position yet</span>}
        </span>
      </div>

      <div className="px-5 py-4 border-b border-line-soft">
        <div className="flex justify-between text-[13px] mb-1.5">
          <span className="font-semibold">Day {Math.max(1, Math.ceil(days))} of {trip.plannedDays}</span>
          <span className="text-muted">{trip.dispatchedAt ? `Dispatched ${fmtDate(trip.dispatchedAt)}` : `Created ${fmtDate(trip.createdAt)}`}</span>
        </div>
        <div className="h-2 rounded-full bg-line-soft overflow-hidden">
          <div className={late ? 'h-2 bg-red' : 'h-2 bg-teal'} style={{ width: `${Math.min(100, (days / trip.plannedDays) * 100)}%` }} />
        </div>
      </div>

      <div className="grid sm:grid-cols-2 gap-x-8 px-5 py-4 border-b border-line-soft">
        <div>
          <h3 className="font-cond font-semibold text-[15px] mb-1">Load</h3>
          <Row label="Cargo">{trip.cargo}</Row>
          <Row label="Weight">{trip.weightT ? `${trip.weightT} t` : '—'}</Row>
          <Row label="Initial fuel">{trip.initialFuelL ? `${fmtNum(trip.initialFuelL)} L` : '—'}</Row>
          <Row label="POD received">
            <input type="checkbox" className="w-4 h-4 accent-ink align-middle" checked={!!trip.podReceived} onChange={(e) => upsert('trips', { ...trip, podReceived: e.target.checked })} aria-label="POD received" />
          </Row>
          <Row label="Invoice no.">
            <input className="field-input !h-7 !w-32 text-right" defaultValue={trip.invoiceNo ?? ''} onBlur={(e) => e.target.value !== (trip.invoiceNo ?? '') && upsert('trips', { ...trip, invoiceNo: e.target.value || undefined })} aria-label="Invoice number" />
          </Row>
        </div>
        <div>
          <h3 className="font-cond font-semibold text-[15px] mb-1">Money (USD)</h3>
          <Row label="Rate">{fmtUsd(trip.rateUsd)}</Row>
          <Row label={`Fuel${money.fuelL ? ` (${fmtNum(money.fuelL)} L)` : ''}`}>−{fmtUsd(money.fuelUsd)}</Row>
          <Row label="Trip expenses">−{fmtUsd(money.expUsd)}</Row>
          <div className="border-t border-line mt-1 pt-1">
            <Row label="Trip margin"><span className={money.profit < 0 ? 'text-red font-bold' : 'font-bold'}>{fmtUsd(money.profit)}</span></Row>
          </div>
          <Row label="Driver advance">{fmtUsd(trip.driverAdvanceUsd)}</Row>
        </div>
      </div>

      {trip.instructions && (
        <div className="px-5 py-4 border-b border-line-soft">
          <h3 className="font-cond font-semibold text-[15px] mb-1">Instructions</h3>
          <p className="text-[13.5px] whitespace-pre-line">{trip.instructions}</p>
        </div>
      )}

      <div className="px-5 py-4 border-b border-line-soft">
        <div className="flex items-center justify-between mb-2">
          <h3 className="font-cond font-semibold text-[15px]">Expenses</h3>
          <Button size="sm" onClick={() => setAddingExpense(true)}>Add expense</Button>
        </div>
        {trip.expenses.length === 0 ? <p className="text-muted text-[13px]">No expenses recorded for this trip.</p> : (
          <table className="dtable">
            <tbody>
              {trip.expenses.map((e) => (
                <tr key={e.id}>
                  <td className="text-muted whitespace-nowrap w-28">{fmtDate(e.date)}</td>
                  <td><div className="font-medium">{EXPENSE_LABEL[e.category]}</div>{e.note && <div className="text-[12px] text-muted">{e.note}</div>}</td>
                  <td className="num text-right font-semibold whitespace-nowrap">{fmtMoney(e.amount, e.currency)}</td>
                  <td className="w-8"><button aria-label="Delete expense" className="p-1 text-faint hover:text-red" onClick={() => upsert('trips', { ...trip, expenses: trip.expenses.filter((x) => x.id !== e.id) })}><Trash2 size={14} /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="px-5 py-4">
        <h3 className="font-cond font-semibold text-[15px] mb-3">Timeline</h3>
        <ol className="relative border-l-2 border-line ml-1.5 space-y-4">
          {[...trip.history].reverse().map((h, i) => (
            <li key={i} className="pl-4 relative">
              <span className={`absolute -left-[7px] top-1 w-3 h-3 rounded-full border-2 border-white ${i === 0 ? 'bg-amber' : 'bg-ink'}`} />
              <div className="text-[13.5px] font-semibold">{STAGE[h.stage].label}{h.place ? `: ${h.place}` : ''}</div>
              <div className="text-[12px] text-muted">{fmtDateTime(h.at)}{h.by ? `, ${h.by}` : ''}</div>
              {h.note && <div className="text-[13px] mt-0.5">{h.note}</div>}
            </li>
          ))}
        </ol>
        {!['completed', 'cancelled'].includes(trip.stage) && (
          <Button variant="danger" size="sm" className="mt-6" onClick={() => { if (confirm(`Cancel ${trip.ticketNo}? The trip stays in the records as cancelled.`)) { setStage(trip.id, 'cancelled', 'Trip cancelled'); notify(`${trip.ticketNo} cancelled`) } }}>Cancel trip</Button>
        )}
      </div>

      {stageOpen && <StageDialog trip={trip} onClose={() => setStageOpen(false)} />}
      {editing && <TripForm trip={trip} onClose={() => setEditing(false)} />}
      {addingExpense && <ExpenseForm trip={trip} onClose={() => setAddingExpense(false)} />}
    </Drawer>
  )
}
