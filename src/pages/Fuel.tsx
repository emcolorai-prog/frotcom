import { lazy, Suspense, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { TankLevels } from './fuel/TankLevels'
import { Plus, Download } from 'lucide-react'
import type { FuelEntry } from '@shared/types'
import { uid } from '@shared/util'
import { toUsd } from '@shared/report'
import { useStore, useCompany } from '../lib/store'
import { Button, Empty, PageHeader, Panel, Plate, Segmented, Stat } from '../components/ui'
import { EntityForm, type FieldDef } from '../components/EntityForm'
import { fmtDate, fmtMoney, fmtNum, fmtUsd, todayIso } from '../lib/format'
import { downloadCsv } from '../lib/csv'

const SingleBarChart = lazy(() => import('../components/Charts').then((m) => ({ default: m.SingleBarChart })))

export default function FuelPage() {
  const { fuel, vehicles, trips, upsert, remove, notify } = useStore()
  const company = useCompany()
  const [range, setRange] = useState<'30' | '90' | '365'>('30')
  const [params, setParams] = useSearchParams()
  const tab = params.get('view') === 'tanks' ? 'tanks' : 'log'
  const tabs = <div className="mb-5"><Segmented<'log' | 'tanks'> value={tab} onChange={(v) => setParams(v === 'tanks' ? { view: 'tanks' } : {}, { replace: true })} options={[{ value: 'log', label: 'Fills and LPOs' }, { value: 'tanks', label: 'Tank levels' }]} /></div>
  const [editing, setEditing] = useState<Partial<FuelEntry> | null>(null)
  const trucks = vehicles.filter((v) => v.kind === 'truck')
  const plate = (id: string) => vehicles.find((v) => v.id === id)?.plate ?? '—'

  const since = Date.now() - Number(range) * 86_400_000
  const rows = fuel.filter((f) => new Date(f.date).getTime() >= since).sort((a, b) => b.date.localeCompare(a.date))
  const usd = (f: FuelEntry) => toUsd(f.litres * f.pricePerLitre, f.currency, company)
  const litres = rows.reduce((s, f) => s + f.litres, 0)
  const cost = rows.reduce((s, f) => s + usd(f), 0)

  const perTruck = useMemo(() => {
    const m = new Map<string, { litres: number; cost: number; fills: number }>()
    for (const f of rows) {
      const s = m.get(f.truckId) ?? { litres: 0, cost: 0, fills: 0 }
      s.litres += f.litres; s.cost += usd(f); s.fills++
      m.set(f.truckId, s)
    }
    return [...m.entries()].sort((a, b) => b[1].litres - a[1].litres)
  }, [rows])

  const weekly = useMemo(() => {
    const weeks = Math.min(12, Math.ceil(Number(range) / 7))
    const out: { label: string; value: number }[] = []
    for (let i = weeks - 1; i >= 0; i--) {
      const end = Date.now() - i * 7 * 86_400_000
      const start = end - 7 * 86_400_000
      out.push({ label: new Date(start).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), value: Math.round(fuel.filter((f) => { const t = new Date(f.date).getTime(); return t >= start && t < end }).reduce((s, f) => s + f.litres, 0)) })
    }
    return out
  }, [fuel, range])

  const fields: FieldDef[] = [
    { key: 'date', label: 'Date', type: 'date', required: true },
    { key: 'truckId', label: 'Truck', type: 'select', required: true, options: trucks.map((t) => ({ value: t.id, label: t.plate })) },
    { key: 'tripId', label: 'Trip', type: 'select', options: trips.filter((t) => !['completed', 'cancelled'].includes(t.stage)).map((t) => ({ value: t.id, label: `${t.ticketNo} (${plate(t.truckId)} to ${t.destination})` })), hint: 'Links the cost to the trip margin' },
    { key: 'station', label: 'Station / supplier', required: true },
    { key: 'lpoNo', label: 'LPO number' },
    { key: 'litres', label: 'Litres', type: 'number', required: true },
    { key: 'pricePerLitre', label: 'Price per litre', type: 'number', required: true },
    { key: 'currency', label: 'Currency', type: 'select', required: true, options: ['USD', 'TZS', 'ZMW'].map((c) => ({ value: c, label: c })) },
    { key: 'odometerKm', label: 'Odometer (km)', type: 'number' },
  ]

  if (tab === 'tanks') return (
    <div>
      <PageHeader title="Fuel" />
      {tabs}
      <TankLevels />
    </div>
  )

  return (
    <div>
      <PageHeader
        title="Fuel"
        actions={<>
          <Button icon={<Download size={15} />} onClick={() => downloadCsv(`fuel-${range}d.csv`, [['Date', 'Truck', 'Trip', 'Station', 'LPO', 'Litres', 'Price/L', 'Currency', 'Total', 'Total USD', 'Odometer'], ...rows.map((f) => [f.date, plate(f.truckId), trips.find((t) => t.id === f.tripId)?.ticketNo, f.station, f.lpoNo, f.litres, f.pricePerLitre, f.currency, (f.litres * f.pricePerLitre).toFixed(2), usd(f).toFixed(2), f.odometerKm])])}>Export CSV</Button>
          <Button variant="accent" icon={<Plus size={16} />} onClick={() => setEditing({ date: todayIso(), currency: 'TZS', pricePerLitre: 3150 })}>Record fuel</Button>
        </>}
      />
      {tabs}
      <div className="mb-4"><Segmented value={range} onChange={setRange} options={[{ value: '30', label: 'Last 30 days' }, { value: '90', label: '90 days' }, { value: '365', label: '12 months' }]} /></div>

      <div className="grid lg:grid-cols-[2fr_3fr] gap-5 mb-5">
        <Panel title="Summary">
          <div className="grid grid-cols-2 gap-6">
            <Stat label="Litres" value={fmtNum(litres)} />
            <Stat label="Cost (USD)" value={fmtUsd(cost)} />
            <Stat label="Fills" value={rows.length} />
            <Stat label="Average per litre" value={litres ? fmtUsd(cost / litres, 2) : '—'} note="converted to USD" />
          </div>
        </Panel>
        <Panel title="Litres per week">
          <Suspense fallback={<div className="h-[200px]" />}><SingleBarChart data={weekly} unit="L" name="Litres" height={200} /></Suspense>
        </Panel>
      </div>

      <div className="grid lg:grid-cols-[2fr_3fr] gap-5">
        <Panel title="By truck" flush>
          <table className="dtable">
            <thead><tr><th>Truck</th><th className="text-right">Fills</th><th className="text-right">Litres</th><th className="text-right">Cost</th></tr></thead>
            <tbody>
              {perTruck.map(([id, s]) => (
                <tr key={id}><td><Plate>{plate(id)}</Plate></td><td className="num text-right">{s.fills}</td><td className="num text-right">{fmtNum(s.litres)}</td><td className="num text-right">{fmtUsd(s.cost)}</td></tr>
              ))}
            </tbody>
          </table>
        </Panel>
        <Panel title="Fills" flush>
          {rows.length === 0 ? <Empty title="No fuel recorded in this period" /> : (
            <div className="overflow-x-auto max-h-[560px]">
              <table className="dtable">
                <thead><tr><th>Date</th><th>Truck</th><th>Station</th><th>LPO</th><th className="text-right">Litres</th><th className="text-right">Amount</th></tr></thead>
                <tbody>
                  {rows.map((f) => (
                    <tr key={f.id} className="clickable" onClick={() => setEditing(f)}>
                      <td className="whitespace-nowrap text-muted">{fmtDate(f.date)}</td>
                      <td><Plate>{plate(f.truckId)}</Plate></td>
                      <td className="whitespace-nowrap">{f.station}</td>
                      <td className="text-muted">{f.lpoNo ?? '—'}</td>
                      <td className="num text-right">{fmtNum(f.litres)}</td>
                      <td className="num text-right whitespace-nowrap">{fmtMoney(f.litres * f.pricePerLitre, f.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>

      {editing && (
        <EntityForm<FuelEntry>
          title={editing.id ? 'Edit fuel record' : 'Record fuel'}
          fields={fields}
          initial={editing}
          saveLabel={editing.id ? 'Save changes' : 'Record fuel'}
          onClose={() => setEditing(null)}
          onDelete={editing.id ? () => { remove('fuel', editing.id!); notify('Fuel record deleted') } : undefined}
          onSave={(f) => { upsert('fuel', { ...f, id: editing.id ?? uid('ful') }); notify(`Recorded ${fmtNum(f.litres)} L for ${plate(f.truckId)}`) }}
        />
      )}
    </div>
  )
}
