import { useEffect } from 'react'
import { useParams } from 'react-router-dom'
import { STAGE } from '@shared/stages'
import { useStore, useCompany } from '../lib/store'
import { fmtDate, fmtDateTime, fmtNum, fmtUsd } from '../lib/format'

/** A4 trip ticket for the driver and the file. Opens the print dialog automatically. */
export default function TripTicketPrint() {
  const { id } = useParams()
  const { trips, vehicles, drivers, customers } = useStore()
  const company = useCompany()
  const t = trips.find((x) => x.id === id)

  useEffect(() => {
    if (!t) return
    document.title = `${t.ticketNo} trip ticket`
    const h = setTimeout(() => window.print(), 400)
    return () => clearTimeout(h)
  }, [t])

  if (!t) return <p className="p-10">This trip ticket was not found.</p>
  const truck = vehicles.find((v) => v.id === t.truckId)
  const trailer = vehicles.find((v) => v.id === t.trailerId)
  const driver = drivers.find((d) => d.id === t.driverId)
  const customer = customers.find((c) => c.id === t.customerId)

  const Cell = ({ label, value, wide }: { label: string; value?: React.ReactNode; wide?: boolean }) => (
    <div className={`border border-ink/70 -mt-px -ml-px px-3 py-2 ${wide ? 'col-span-2' : ''}`}>
      <div className="text-[10.5px] font-semibold text-muted">{label}</div>
      <div className="text-[14px] font-semibold min-h-[20px]">{value ?? ''}</div>
    </div>
  )

  return (
    <div className="bg-white min-h-full">
      <div className="no-print bg-ink text-white px-6 py-3 flex items-center gap-3 text-[13.5px]">
        <span className="flex-1">Print preview. Use your browser's print dialog to print or save as PDF.</span>
        <button onClick={() => window.print()} className="bg-amber text-ink font-semibold px-3 h-8 rounded-md">Print</button>
        <button onClick={() => window.close()} className="border border-white/30 px-3 h-8 rounded-md">Close</button>
      </div>
      <div className="max-w-[780px] mx-auto p-10 print:p-0 text-ink">
        <header className="flex items-start justify-between border-b-4 border-ink pb-4">
          <div>
            <div className="font-cond font-bold text-[24px] leading-tight">{company.name}</div>
            <div className="text-[12px] text-muted">{[company.address, company.phone, company.email].filter(Boolean).join(', ')}</div>
            {company.tin && <div className="text-[12px] text-muted">TIN {company.tin}</div>}
          </div>
          <div className="text-right">
            <div className="font-cond font-bold text-[22px]">TRIP TICKET</div>
            <div className="font-cond font-bold text-[20px] text-amber-deep">{t.ticketNo}</div>
            <div className="text-[12px] text-muted">Issued {fmtDate(t.createdAt)}</div>
          </div>
        </header>

        <div className="grid grid-cols-4 mt-6 ml-px mt-px">
          <Cell label="Truck" value={truck?.plate} />
          <Cell label="Trailer" value={trailer?.plate} />
          <Cell label="Driver" value={driver?.name} wide />
          <Cell label="Driver phone" value={driver?.phone} />
          <Cell label="Licence no." value={driver?.licenceNo} />
          <Cell label="Passport no." value={driver?.passportNo} wide />
          <Cell label="Customer" value={customer?.name} wide />
          <Cell label="Loading point" value={t.origin} />
          <Cell label="Destination" value={t.destination} />
          <Cell label="Cargo" value={t.cargo} wide />
          <Cell label="Weight" value={t.weightT ? `${t.weightT} tonnes` : undefined} />
          <Cell label="Planned days" value={t.plannedDays} />
          <Cell label="Initial fuel" value={t.initialFuelL ? `${fmtNum(t.initialFuelL)} litres` : undefined} />
          <Cell label="Driver advance" value={t.driverAdvanceUsd ? fmtUsd(t.driverAdvanceUsd) : undefined} />
          <Cell label="Status" value={t.stage === 'border' && t.currentPlace ? `At ${t.currentPlace}` : STAGE[t.stage].label} wide />
        </div>

        <div className="mt-6">
          <div className="text-[12px] font-semibold text-muted mb-1">Instructions</div>
          <div className="border border-ink/70 min-h-[70px] px-3 py-2 text-[13.5px] whitespace-pre-line">{t.instructions}</div>
        </div>

        <div className="mt-6">
          <div className="text-[12px] font-semibold text-muted mb-1">Checkpoints (fill in on the road)</div>
          <table className="w-full border-collapse text-[13px]">
            <thead>
              <tr>{['Checkpoint', 'Date & time in', 'Date & time out', 'Odometer', 'Stamp / signature'].map((h) => <th key={h} className="border border-ink/70 px-2 py-1.5 text-left text-[11px]">{h}</th>)}</tr>
            </thead>
            <tbody>
              {['Loaded at ' + t.origin, 'Tunduma / Nakonde border', ...(/Lubumbashi|Kolwezi|Likasi/.test(t.destination) ? ['Kasumbalesa border'] : []), 'Arrived ' + t.destination, 'Offloaded', 'Back at yard'].map((c) => (
                <tr key={c}><td className="border border-ink/70 px-2 h-9 font-semibold">{c}</td><td className="border border-ink/70" /><td className="border border-ink/70" /><td className="border border-ink/70" /><td className="border border-ink/70" /></tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="grid grid-cols-3 gap-6 mt-12 text-[12px]">
          {['Dispatched by', 'Driver', 'Received by (consignee)'].map((s) => (
            <div key={s}><div className="border-t border-ink pt-1 font-semibold">{s}</div><div className="text-muted">Name, signature and date</div></div>
          ))}
        </div>
        <div className="text-[10.5px] text-faint mt-8">Printed {fmtDateTime(new Date().toISOString())}</div>
      </div>
    </div>
  )
}
