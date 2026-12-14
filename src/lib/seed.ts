// Realistic sample data so the system can be explored before real data arrives.
import type { Collections, Customer, Driver, FuelEntry, JobCard, Trip, TripStage, Vehicle, StageEvent, TripExpense } from '@shared/types'
import { STAGE_FLOW } from '@shared/stages'

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296
    return seed / 4294967296
  }
}

export function buildDemoData(): Collections {
  const r = rng(20261214)
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)]
  const now = Date.now()
  const DAY = 86_400_000
  const iso = (msAgo: number) => new Date(now - msAgo).toISOString()
  const dateIn = (days: number) => new Date(now + days * DAY).toISOString().slice(0, 10)

  const letters = 'ABCDEFGHJKLMNPRSTUVWXYZ'
  const plate = () => `T ${100 + Math.floor(r() * 899)} ${letters[Math.floor(r() * 23)]}${letters[Math.floor(r() * 23)]}${letters[Math.floor(r() * 23)]}`

  const driverNames = ['Juma Mwakalinga', 'Hamisi Said', 'Baraka Mushi', 'Emmanuel Lyimo', 'Rashidi Omary', 'Joseph Mwita', 'Salum Kassim', 'Daudi Mrema', 'Petro Shirima', 'Abdallah Mfinanga', 'Musa Ngowi', 'Godfrey Massawe', 'Selemani Bakari', 'Elia Mollel', 'Frank Kimaro', 'Iddi Mohamedi']
  const drivers: Driver[] = driverNames.map((name, i) => ({
    id: `drv_${i + 1}`,
    name,
    phone: `+255 7${Math.floor(10 + r() * 89)} ${Math.floor(100 + r() * 899)} ${Math.floor(100 + r() * 899)}`,
    licenceNo: `4000${Math.floor(100000 + r() * 899999)}`,
    licenceExpiry: dateIn(i === 3 ? 12 : i === 9 ? -4 : 60 + Math.floor(r() * 700)),
    passportNo: `TAE${Math.floor(100000 + r() * 899999)}`,
    passportExpiry: dateIn(i === 6 ? 25 : 200 + Math.floor(r() * 1500)),
    medicalExpiry: dateIn(i === 11 ? 19 : 40 + Math.floor(r() * 300)),
    status: i < 13 ? 'available' : i === 15 ? 'off_duty' : 'available',
  }))

  const makes: [string, string][] = [['Scania', 'R 460'], ['Howo', 'Sinotruk A7'], ['Mercedes-Benz', 'Actros 3344'], ['Volvo', 'FH 440'], ['MAN', 'TGS 33.440'], ['Faw', 'J6P']]
  const vehicles: Vehicle[] = []
  for (let i = 0; i < 16; i++) {
    const [make, model] = makes[i % makes.length]
    const trailerId = `trl_${i + 1}`
    vehicles.push({
      id: `trk_${i + 1}`,
      kind: 'truck',
      plate: plate(),
      make,
      model,
      year: 2016 + Math.floor(r() * 9),
      status: i === 14 ? 'workshop' : i === 15 ? 'parked' : 'active',
      trailerId,
      driverId: drivers[i].id,
      odometerKm: Math.floor(180_000 + r() * 520_000),
      insuranceExpiry: dateIn(i === 2 ? 9 : i === 7 ? 27 : 45 + Math.floor(r() * 300)),
      roadLicenceExpiry: dateIn(i === 5 ? -2 : 30 + Math.floor(r() * 330)),
      inspectionExpiry: dateIn(i === 11 ? 14 : 35 + Math.floor(r() * 160)),
      comesaExpiry: dateIn(i === 0 ? 21 : 40 + Math.floor(r() * 300)),
    })
    vehicles.push({
      id: trailerId,
      kind: 'trailer',
      plate: plate(),
      make: pick(['Afrit', 'Henred', 'SA Truck Bodies', 'Serco']),
      model: pick(['Tri-axle flatdeck', 'Side tipper', 'Tri-axle skeletal', 'Tautliner']),
      year: 2015 + Math.floor(r() * 9),
      status: 'active',
      insuranceExpiry: dateIn(40 + Math.floor(r() * 300)),
      roadLicenceExpiry: dateIn(i === 9 ? 17 : 40 + Math.floor(r() * 300)),
    })
  }
  const trucks = vehicles.filter((v) => v.kind === 'truck')

  const customers: Customer[] = [
    { id: 'cus_1', name: 'Lualaba Copper Holdings SARL', contactPerson: 'Patrice Kabongo', phone: '+243 97 112 4410', email: 'logistics@lualabacopper.example', tin: 'CD-KZI-0442-19', paymentTermsDays: 30, creditLimitUsd: 120000 },
    { id: 'cus_2', name: 'Kilimanjaro Commodities Ltd', contactPerson: 'Neema Mallya', phone: '+255 754 330 118', email: 'ops@kilicommodities.example', tin: '118-442-907', paymentTermsDays: 14, creditLimitUsd: 60000 },
    { id: 'cus_3', name: 'Copperbelt Mining Supplies', contactPerson: 'Mwila Chanda', phone: '+260 97 553 2081', email: 'mwila@cbmsupplies.example', tin: '1002847713', paymentTermsDays: 30, creditLimitUsd: 80000 },
    { id: 'cus_4', name: 'Great Lakes Agro Exports', contactPerson: 'Hassan Ally', phone: '+255 713 904 552', email: 'hassan@glagro.example', tin: '127-880-314', paymentTermsDays: 21, creditLimitUsd: 40000 },
    { id: 'cus_5', name: 'Katanga Cobalt Refiners', contactPerson: 'Aimé Ilunga', phone: '+243 81 700 3392', email: 'transport@katcobalt.example', tin: 'CD-LSH-1180-22', paymentTermsDays: 45, creditLimitUsd: 150000 },
    { id: 'cus_6', name: 'Mbeya Cement Traders', contactPerson: 'Grace Mwakyusa', phone: '+255 765 118 902', email: 'grace@mbeyacement.example', tin: '131-002-655', paymentTermsDays: 14, creditLimitUsd: 25000 },
  ]

  const cargoOut = ['Sulphuric acid (bulk)', 'Mining reagents', 'Cement 50 kg bags', 'Mining spares', 'Lime (bulk)', 'Fertiliser', 'Steel balls', 'Diesel generators']
  const cargoBack = ['Copper cathodes', 'Cobalt hydroxide', 'Copper concentrate']
  const dests = ['Lubumbashi', 'Kolwezi', 'Kolwezi', 'Likasi', 'Ndola', 'Kitwe', 'Lusaka', 'Solwezi']
  const rate: Record<string, number> = { Lubumbashi: 4200, Kolwezi: 4900, Likasi: 4500, Ndola: 3600, Kitwe: 3800, Lusaka: 3400, Solwezi: 4300, Chingola: 3900 }
  const borderFor = (d: string) => (['Lubumbashi', 'Kolwezi', 'Likasi'].includes(d) ? 'Kasumbalesa' : 'Tunduma / Nakonde')

  const trips: Trip[] = []
  const fuel: FuelEntry[] = []
  let seq = 1
  const ticket = (d: Date) => `TT-${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}-${String(seq++).padStart(3, '0')}`

  const mkExpenses = (dest: string, stageIdx: number): TripExpense[] => {
    const ex: TripExpense[] = []
    const e = (category: TripExpense['category'], amount: number, currency: TripExpense['currency'], note: string, daysAgo: number) =>
      ex.push({ id: `exp_${Math.floor(r() * 1e9).toString(36)}`, date: iso(daysAgo * DAY), category, amount, currency, note })
    e('driver', 300 + Math.floor(r() * 4) * 50, 'USD', 'Driver trip allowance', 10)
    if (stageIdx >= 3) e('tolls', 60_000 + Math.floor(r() * 40_000), 'TZS', 'Road tolls & weighbridges', 8)
    if (stageIdx >= 4) e('border', borderFor(dest) === 'Kasumbalesa' ? 650 + Math.floor(r() * 300) : 220 + Math.floor(r() * 120), 'USD', `${borderFor(dest)} clearing & agent`, 5)
    if (stageIdx >= 4 && r() < 0.25) e('fines', 50_000 + Math.floor(r() * 100_000), 'TZS', 'Police fine – overloading check', 6)
    if (stageIdx >= 4 && r() < 0.3) e('repairs', 120 + Math.floor(r() * 400), 'USD', 'Tyre repair on route', 4)
    return ex
  }

  const makeTrip = (truck: Vehicle, stage: TripStage, ageDays: number, opts: Partial<Trip> = {}): Trip => {
    const dest = opts.destination ?? pick(dests)
    const created = new Date(now - ageDays * DAY)
    const stageIdx = STAGE_FLOW.indexOf(stage === 'cancelled' ? 'planned' : stage)
    const steps = stage === 'completed' ? STAGE_FLOW.length : stageIdx + 1
    const history: StageEvent[] = []
    // completed trips took 15-24 days; active trips have been running for ageDays
    const span = stage === 'completed' ? Math.min(ageDays - 0.5, 15 + r() * 9) : ageDays * 0.95
    for (let s = 0; s < steps; s++) {
      // load, docs and dispatch happen in the first days; the rest spreads over the trip
      const early = [0, 0.02, 0.05, 0.08]
      const frac = s <= 3 ? early[s] : 0.08 + (0.92 * (s - 3)) / Math.max(steps - 4, 1)
      const at = now - ageDays * DAY + span * DAY * frac
      const st = STAGE_FLOW[s]
      history.push({
        stage: st,
        at: new Date(Math.min(at, now - 3_600_000)).toISOString(),
        by: pick(['Neema (Dispatch)', 'Ally (Tracking)', 'Ops desk']),
        place: st === 'border' ? (opts.currentPlace ?? borderFor(dest)) : st === 'offloading' ? dest : st === 'loading' ? 'Dar es Salaam' : undefined,
      })
    }
    const customer = pick(customers)
    const t: Trip = {
      id: `trip_${seq}`,
      ticketNo: ticket(created),
      customerId: customer.id,
      truckId: truck.id,
      trailerId: truck.trailerId,
      driverId: truck.driverId!,
      origin: 'Dar es Salaam',
      destination: dest,
      cargo: pick(cargoOut),
      weightT: 28 + Math.floor(r() * 6),
      rateUsd: rate[dest] ?? 4000,
      driverAdvanceUsd: 300,
      initialFuelL: 600 + Math.floor(r() * 3) * 50,
      plannedDays: ['Lusaka', 'Ndola', 'Kitwe'].includes(dest) ? 16 : 21,
      stage,
      currentPlace: stage === 'border' ? (opts.currentPlace ?? borderFor(dest)) : undefined,
      history,
      expenses: mkExpenses(dest, stageIdx),
      createdAt: created.toISOString(),
      dispatchedAt: stageIdx >= 3 || stage === 'completed' ? history[3]?.at : undefined,
      ...opts,
    }
    if (stage === 'completed') {
      t.closedAt = history[history.length - 1].at
      t.deliveredAt = history[5].at
      t.podReceived = true
      t.invoiceNo = `INV-${2600 + seq}`
      t.cargo = r() < 0.5 ? pick(cargoOut) : t.cargo
    }
    if (stage === 'pod' || stage === 'returning') t.deliveredAt = history[5]?.at
    if (stage === 'returning') t.instructions = `Backload ${pick(cargoBack)} from ${dest} if confirmed by dispatch.`
    return t
  }

  // Active trips spread across the corridor
  const activePlan: [TripStage, number, Partial<Trip>?][] = [
    ['loading', 0.6],
    ['documents', 1.8],
    ['transit', 3.2],
    ['transit', 5.1],
    ['border', 6.5, { currentPlace: 'Tunduma / Nakonde' }],
    ['border', 9.4, { currentPlace: 'Kasumbalesa', destination: 'Kolwezi' }],
    ['border', 11.8, { currentPlace: 'Kasumbalesa', destination: 'Lubumbashi' }],
    ['offloading', 12.4, { destination: 'Kolwezi' }],
    ['transit', 19.5, { destination: 'Lusaka', plannedDays: 16 }],
    ['pod', 14.2],
    ['returning', 17.5],
    ['returning', 24.5, { destination: 'Kolwezi' }],
    ['planned', 0.2],
  ]
  activePlan.forEach(([stage, age, opts], i) => trips.push(makeTrip(trucks[i], stage, age, opts)))
  // trucks 13 and 15 stay free for new tickets

  // History: completed trips over the past ~4 months
  for (let k = 0; k < 34; k++) {
    const truck = trucks[k % 13]
    const age = 24 + k * 3.1 + r() * 4
    trips.push(makeTrip(truck, 'completed', age))
  }
  trips.push(makeTrip(trucks[13], 'cancelled', 40))
  trips.sort((a, b) => b.createdAt.localeCompare(a.createdAt))

  // Fuel fills for the last 45 days
  const stations = ['Puma Energy – Kurasini', 'Lake Oil – Morogoro', 'GBP – Mbeya', 'Total Energies – Tunduma', 'Puma – Kapiri Mposhi', 'Engen – Lubumbashi']
  for (let k = 0; k < 60; k++) {
    const truck = trucks[k % 14]
    const station = pick(stations)
    const tz = station.includes('Kurasini') || station.includes('Morogoro') || station.includes('Mbeya') || station.includes('Tunduma')
    const daysAgo = k * 0.75 + r() * 0.8
    fuel.push({
      id: `ful_${k + 1}`,
      date: iso(daysAgo * DAY).slice(0, 10),
      truckId: truck.id,
      tripId: trips.find((t) => t.truckId === truck.id && t.stage !== 'completed')?.id,
      station,
      lpoNo: `LPO-${4100 + k}`,
      litres: 450 + Math.floor(r() * 6) * 50,
      pricePerLitre: tz ? 3080 + Math.floor(r() * 120) : 1.42 + Math.round(r() * 20) / 100,
      currency: tz ? 'TZS' : 'USD',
      odometerKm: (truck.odometerKm ?? 0) - Math.floor(k / 14) * 1450 - Math.floor(r() * 120),
    })
  }

  const jobs: JobCard[] = [
    { id: 'job_1', jobNo: 'JC-0418', vehicleId: trucks[14].id, type: 'repair', status: 'waiting_parts', issue: 'Gearbox oil leak, clutch slipping', location: 'Dar yard workshop', mechanic: 'Khamis', openedAt: iso(4 * DAY), costUsd: 1850 },
    { id: 'job_2', jobNo: 'JC-0419', vehicleId: trucks[9].id, type: 'tyres', status: 'in_progress', issue: 'Replace 4 drive tyres', location: 'Mbeya', mechanic: 'Roadside – Mbeya Tyres', openedAt: iso(1.2 * DAY), costUsd: 1640 },
    { id: 'job_3', jobNo: 'JC-0420', vehicleId: trucks[15].id, type: 'service', status: 'open', issue: 'B-service due at 600,000 km', location: 'Dar yard workshop', openedAt: iso(0.4 * DAY), costUsd: 420 },
    { id: 'job_4', jobNo: 'JC-0415', vehicleId: trucks[3].id, type: 'breakdown', status: 'done', issue: 'Air leak on brake line near Makambako', location: 'Makambako', mechanic: 'Mobile team', openedAt: iso(11 * DAY), closedAt: iso(10.4 * DAY), costUsd: 260 },
    { id: 'job_5', jobNo: 'JC-0412', vehicleId: trucks[6].id, type: 'service', status: 'done', issue: 'A-service and greasing', location: 'Dar yard workshop', mechanic: 'Khamis', openedAt: iso(19 * DAY), closedAt: iso(18.6 * DAY), costUsd: 310 },
  ]

  // Drivers on active trips
  const busy = new Set(trips.filter((t) => !['completed', 'cancelled', 'planned'].includes(t.stage)).map((t) => t.driverId))
  drivers.forEach((d) => { if (busy.has(d.id)) d.status = 'on_trip' })

  return {
    vehicles,
    drivers,
    customers,
    trips,
    fuel,
    jobs,
    settings: [{ id: 'company', name: 'Your Logistics Co.', phone: '+255 22 000 0000', email: 'ops@example.com', address: 'Plot 12, Nyerere Road, Dar es Salaam', tin: '000-000-000', usdToTzs: 2520, usdToZmw: 26.8, tripTargetDays: 21 }],
  }
}
