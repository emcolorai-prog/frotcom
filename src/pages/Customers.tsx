import { useMemo, useState } from 'react'
import { Plus } from 'lucide-react'
import type { Customer } from '@shared/types'
import { uid } from '@shared/util'
import { ACTIVE_STAGES } from '@shared/stages'
import { useStore } from '../lib/store'
import { Button, Empty, PageHeader, Panel, SearchBox } from '../components/ui'
import { EntityForm, type FieldDef } from '../components/EntityForm'
import { fmtDate, fmtUsd } from '../lib/format'

const FIELDS: FieldDef[] = [
  { key: 'name', label: 'Company name', required: true, wide: true },
  { key: 'contactPerson', label: 'Contact person' },
  { key: 'phone', label: 'Phone', type: 'tel' },
  { key: 'email', label: 'Email', type: 'email' },
  { key: 'tin', label: 'TIN / VAT number' },
  { key: 'paymentTermsDays', label: 'Payment terms (days)', type: 'number' },
  { key: 'creditLimitUsd', label: 'Credit limit (USD)', type: 'number' },
  { key: 'notes', label: 'Notes', type: 'textarea' },
]

export default function Customers() {
  const { customers, trips, upsert, remove, notify } = useStore()
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<Partial<Customer> | null>(null)

  const stats = useMemo(() => {
    const since = Date.now() - 90 * 86_400_000
    const m = new Map<string, { active: number; done90: number; revenue90: number; last?: string; unbilled: number }>()
    for (const t of trips) {
      const s = m.get(t.customerId) ?? { active: 0, done90: 0, revenue90: 0, unbilled: 0 }
      if (ACTIVE_STAGES.includes(t.stage)) s.active++
      if (t.stage === 'completed' && t.closedAt && new Date(t.closedAt).getTime() > since) { s.done90++; s.revenue90 += t.rateUsd }
      if (['pod', 'returning', 'completed'].includes(t.stage) && !t.invoiceNo) s.unbilled++
      if (!s.last || t.createdAt > s.last) s.last = t.createdAt
      m.set(t.customerId, s)
    }
    return m
  }, [trips])

  const rows = customers.filter((c) => !q || `${c.name} ${c.contactPerson ?? ''} ${c.tin ?? ''}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => (stats.get(b.id)?.revenue90 ?? 0) - (stats.get(a.id)?.revenue90 ?? 0))

  return (
    <div>
      <PageHeader title="Customers" actions={<Button variant="accent" icon={<Plus size={16} />} onClick={() => setEditing({})}>Add customer</Button>} />
      <div className="flex justify-end mb-4"><SearchBox value={q} onChange={setQ} placeholder="Name, contact or TIN" /></div>
      <Panel flush>
        {rows.length === 0 ? (
          <Empty title="No customers yet" action={<Button variant="accent" icon={<Plus size={16} />} onClick={() => setEditing({})}>Add customer</Button>}>Add customers before creating trip tickets for them.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="dtable">
              <thead><tr><th>Customer</th><th>Contact</th><th>Terms</th><th className="text-right">On the road</th><th className="text-right">Trips (90 d)</th><th className="text-right">Revenue (90 d)</th><th className="text-right">Not invoiced</th><th>Last ticket</th></tr></thead>
              <tbody>
                {rows.map((c) => {
                  const s = stats.get(c.id)
                  return (
                    <tr key={c.id} className="clickable" onClick={() => setEditing(c)}>
                      <td><div className="font-semibold">{c.name}</div>{c.tin && <div className="text-[12px] text-muted">TIN {c.tin}</div>}</td>
                      <td><div>{c.contactPerson ?? '—'}</div><div className="text-[12px] text-muted">{c.phone}</div></td>
                      <td className="whitespace-nowrap">{c.paymentTermsDays ? `${c.paymentTermsDays} days` : '—'}</td>
                      <td className="num text-right">{s?.active ?? 0}</td>
                      <td className="num text-right">{s?.done90 ?? 0}</td>
                      <td className="num text-right font-semibold">{fmtUsd(s?.revenue90 ?? 0)}</td>
                      <td className={`num text-right ${s?.unbilled ? 'text-amber-deep font-semibold' : ''}`}>{s?.unbilled ?? 0}</td>
                      <td className="text-muted whitespace-nowrap">{fmtDate(s?.last)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      {editing && (
        <EntityForm<Customer>
          title={editing.id ? `Edit ${editing.name}` : 'Add customer'}
          fields={FIELDS}
          initial={editing}
          saveLabel={editing.id ? 'Save changes' : 'Add customer'}
          onClose={() => setEditing(null)}
          onDelete={editing.id ? () => { if (confirm(`Delete ${editing.name}?`)) { remove('customers', editing.id!); notify(`Deleted ${editing.name}`) } } : undefined}
          onSave={(c) => { upsert('customers', { ...c, id: editing.id ?? uid('cus') }); notify(`Saved ${c.name}`) }}
        />
      )}
    </div>
  )
}
