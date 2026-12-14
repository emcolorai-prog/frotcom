import { useMemo, useState } from 'react'
import type { Trip } from '@shared/types'
import { uid } from '@shared/util'
import { useStore } from '../lib/store'
import { Button, Field, Input, Modal, Select, Textarea } from '../components/ui'
import { DESTINATIONS, ORIGINS } from '../lib/geo'

function nextTicketNo(trips: Trip[]) {
  const d = new Date()
  const prefix = `TT-${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}-`
  const max = trips.reduce((m, t) => {
    const n = Number(t.ticketNo.split('-').pop())
    return Number.isFinite(n) ? Math.max(m, n) : m
  }, 0)
  return prefix + String(max + 1).padStart(3, '0')
}

const DEFAULT_DAYS: Record<string, number> = { Lusaka: 16, Ndola: 16, Kitwe: 17, Chingola: 18, Lubumbashi: 20, Likasi: 21, Kolwezi: 22, Solwezi: 21 }

export function TripForm({ trip, onClose, onSaved }: { trip?: Trip; onClose: () => void; onSaved?: (id: string) => void }) {
  const { vehicles, drivers, customers, trips, upsert, notify, user } = useStore()
  const trucks = vehicles.filter((v) => v.kind === 'truck' && v.status !== 'retired')
  const trailers = vehicles.filter((v) => v.kind === 'trailer' && v.status !== 'retired')
  const busyTruck = useMemo(() => new Map(trips.filter((t) => !['completed', 'cancelled'].includes(t.stage) && t.id !== trip?.id).map((t) => [t.truckId, t.ticketNo])), [trips, trip])

  const [f, setF] = useState(() => ({
    customerId: trip?.customerId ?? '',
    truckId: trip?.truckId ?? '',
    trailerId: trip?.trailerId ?? '',
    driverId: trip?.driverId ?? '',
    origin: trip?.origin ?? 'Dar es Salaam',
    destination: trip?.destination ?? '',
    cargo: trip?.cargo ?? '',
    weightT: trip?.weightT?.toString() ?? '',
    rateUsd: trip?.rateUsd?.toString() ?? '',
    driverAdvanceUsd: trip?.driverAdvanceUsd?.toString() ?? '',
    initialFuelL: trip?.initialFuelL?.toString() ?? '',
    plannedDays: trip?.plannedDays?.toString() ?? '21',
    instructions: trip?.instructions ?? '',
  }))
  const [error, setError] = useState('')
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }))

  function chooseTruck(id: string) {
    const t = vehicles.find((v) => v.id === id)
    setF((p) => ({ ...p, truckId: id, trailerId: t?.trailerId ?? p.trailerId, driverId: t?.driverId ?? p.driverId }))
  }

  function chooseDestination(d: string) {
    setF((p) => ({ ...p, destination: d, plannedDays: DEFAULT_DAYS[d] ? String(DEFAULT_DAYS[d]) : p.plannedDays }))
  }

  function save() {
    if (!f.customerId || !f.truckId || !f.driverId || !f.destination || !f.cargo) {
      setError('Fill in customer, truck, driver, destination and cargo.')
      return
    }
    const now = new Date().toISOString()
    const base: Trip = trip ?? {
      id: uid('trip'),
      ticketNo: nextTicketNo(trips),
      stage: 'planned',
      history: [{ stage: 'planned', at: now, by: user?.name, note: 'Trip ticket created' }],
      expenses: [],
      createdAt: now,
    } as unknown as Trip
    const next: Trip = {
      ...base,
      customerId: f.customerId,
      truckId: f.truckId,
      trailerId: f.trailerId || undefined,
      driverId: f.driverId,
      origin: f.origin.trim(),
      destination: f.destination.trim(),
      cargo: f.cargo.trim(),
      weightT: f.weightT ? Number(f.weightT) : undefined,
      rateUsd: Number(f.rateUsd) || 0,
      driverAdvanceUsd: f.driverAdvanceUsd ? Number(f.driverAdvanceUsd) : undefined,
      initialFuelL: f.initialFuelL ? Number(f.initialFuelL) : undefined,
      plannedDays: Number(f.plannedDays) || 21,
      instructions: f.instructions.trim() || undefined,
    }
    upsert('trips', next)
    notify(trip ? `Saved ${next.ticketNo}` : `Created trip ticket ${next.ticketNo}`)
    onSaved?.(next.id)
    onClose()
  }

  return (
    <Modal
      title={trip ? `Edit ${trip.ticketNo}` : 'New trip ticket'}
      onClose={onClose}
      width={760}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={save}>{trip ? 'Save changes' : 'Create trip ticket'}</Button></>}
    >
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Customer" required className="sm:col-span-2">
          <Select value={f.customerId} onChange={(e) => set('customerId', e.target.value)}>
            <option value="">Choose a customer</option>
            {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label="Truck" required hint={f.truckId && busyTruck.get(f.truckId) ? `Already on ${busyTruck.get(f.truckId)}` : 'Trailer and driver fill in from the truck'}>
          <Select value={f.truckId} onChange={(e) => chooseTruck(e.target.value)}>
            <option value="">Choose a truck</option>
            {trucks.map((t) => <option key={t.id} value={t.id}>{t.plate}{busyTruck.has(t.id) ? ` (on ${busyTruck.get(t.id)})` : t.status === 'workshop' ? ' (in workshop)' : ''}</option>)}
          </Select>
        </Field>
        <Field label="Trailer">
          <Select value={f.trailerId} onChange={(e) => set('trailerId', e.target.value)}>
            <option value="">No trailer</option>
            {trailers.map((t) => <option key={t.id} value={t.id}>{t.plate} ({t.model})</option>)}
          </Select>
        </Field>
        <Field label="Driver" required>
          <Select value={f.driverId} onChange={(e) => set('driverId', e.target.value)}>
            <option value="">Choose a driver</option>
            {drivers.filter((d) => d.status !== 'inactive').map((d) => <option key={d.id} value={d.id}>{d.name}{d.status === 'on_trip' ? ' (on a trip)' : ''}</option>)}
          </Select>
        </Field>
        <Field label="Cargo" required>
          <Input value={f.cargo} onChange={(e) => set('cargo', e.target.value)} placeholder="e.g. Sulphuric acid (bulk)" />
        </Field>
        <Field label="Loading point">
          <Input list="origins" value={f.origin} onChange={(e) => set('origin', e.target.value)} />
          <datalist id="origins">{ORIGINS.map((o) => <option key={o} value={o} />)}</datalist>
        </Field>
        <Field label="Destination" required>
          <Input list="destinations" value={f.destination} onChange={(e) => chooseDestination(e.target.value)} placeholder="e.g. Kolwezi" />
          <datalist id="destinations">{DESTINATIONS.map((o) => <option key={o} value={o} />)}</datalist>
        </Field>
        <div className="grid grid-cols-2 gap-4 sm:col-span-2 md:grid-cols-4">
          <Field label="Weight (tonnes)"><Input type="number" min="0" step="0.1" value={f.weightT} onChange={(e) => set('weightT', e.target.value)} /></Field>
          <Field label="Rate (USD)"><Input type="number" min="0" value={f.rateUsd} onChange={(e) => set('rateUsd', e.target.value)} /></Field>
          <Field label="Driver advance (USD)"><Input type="number" min="0" value={f.driverAdvanceUsd} onChange={(e) => set('driverAdvanceUsd', e.target.value)} /></Field>
          <Field label="Initial fuel (litres)"><Input type="number" min="0" value={f.initialFuelL} onChange={(e) => set('initialFuelL', e.target.value)} /></Field>
        </div>
        <Field label="Planned round-trip days" hint="Trips past this are flagged as late">
          <Input type="number" min="1" value={f.plannedDays} onChange={(e) => set('plannedDays', e.target.value)} />
        </Field>
        <Field label="Instructions for the driver" className="sm:col-span-2">
          <Textarea value={f.instructions} onChange={(e) => set('instructions', e.target.value)} placeholder="Loading reference, contacts at the destination, backload plans…" />
        </Field>
      </div>
      {error && <p role="alert" className="text-red font-semibold text-[13.5px] mt-3">{error}</p>}
    </Modal>
  )
}
