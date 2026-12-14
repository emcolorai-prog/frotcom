// Domain model shared by the web app and the server functions.

export type Currency = 'USD' | 'TZS' | 'ZMW'

export type VehicleKind = 'truck' | 'trailer'
export type VehicleStatus = 'active' | 'workshop' | 'parked' | 'retired'

export interface Vehicle {
  id: string
  kind: VehicleKind
  plate: string
  make: string
  model: string
  year?: number
  vin?: string
  status: VehicleStatus
  /** Trailer currently coupled to this truck */
  trailerId?: string
  /** Default driver for this truck */
  driverId?: string
  /** Vehicle id in Frotcom, filled on import or matched by plate */
  frotcomId?: string
  odometerKm?: number
  /** Odometer reading at the last service */
  lastServiceKm?: number
  insuranceExpiry?: string
  roadLicenceExpiry?: string
  inspectionExpiry?: string
  comesaExpiry?: string
  notes?: string
}

export type DriverStatus = 'available' | 'on_trip' | 'off_duty' | 'inactive'

export interface Driver {
  id: string
  name: string
  phone: string
  licenceNo: string
  licenceExpiry?: string
  passportNo?: string
  passportExpiry?: string
  medicalExpiry?: string
  status: DriverStatus
  notes?: string
}

export interface Customer {
  id: string
  name: string
  contactPerson?: string
  phone?: string
  email?: string
  tin?: string
  paymentTermsDays?: number
  creditLimitUsd?: number
  notes?: string
}

export type TripStage =
  | 'planned'
  | 'loading'
  | 'documents'
  | 'transit'
  | 'border'
  | 'offloading'
  | 'pod'
  | 'returning'
  | 'completed'
  | 'cancelled'

export interface StageEvent {
  stage: TripStage
  at: string
  note?: string
  by?: string
  place?: string
}

export type ExpenseCategory = 'fuel' | 'border' | 'driver' | 'tolls' | 'repairs' | 'fines' | 'other'

export interface TripExpense {
  id: string
  date: string
  category: ExpenseCategory
  amount: number
  currency: Currency
  note?: string
}

export interface Trip {
  id: string
  ticketNo: string
  customerId: string
  truckId: string
  trailerId?: string
  driverId: string
  origin: string
  destination: string
  cargo: string
  weightT?: number
  rateUsd: number
  driverAdvanceUsd?: number
  initialFuelL?: number
  plannedDays: number
  stage: TripStage
  /** Border or place the truck is currently at, when relevant */
  currentPlace?: string
  history: StageEvent[]
  expenses: TripExpense[]
  createdAt: string
  dispatchedAt?: string
  deliveredAt?: string
  closedAt?: string
  instructions?: string
  podReceived?: boolean
  invoiceNo?: string
}

export interface FuelEntry {
  id: string
  date: string
  truckId: string
  tripId?: string
  station: string
  lpoNo?: string
  litres: number
  pricePerLitre: number
  currency: Currency
  odometerKm?: number
}

export type JobType = 'service' | 'repair' | 'tyres' | 'breakdown' | 'inspection'
export type JobStatus = 'open' | 'in_progress' | 'waiting_parts' | 'done'

export interface JobCard {
  id: string
  jobNo: string
  vehicleId: string
  type: JobType
  status: JobStatus
  issue: string
  location?: string
  mechanic?: string
  openedAt: string
  closedAt?: string
  costUsd?: number
  odometerKm?: number
}

export interface CompanySettings {
  id: 'company'
  name: string
  phone?: string
  email?: string
  address?: string
  tin?: string
  usdToTzs: number
  usdToZmw: number
  /** Trips running longer than this many days are flagged */
  tripTargetDays: number
  /** Move trips to border, back to the road and to offloading from GPS zone entries (on by default) */
  autoStageFromGps?: boolean
  /** Kilometres between services, for the service-due list */
  serviceIntervalKm?: number
  /** Fuel tank size in litres, for tank-level readings */
  tankLitres?: number
}

export interface Collections {
  vehicles: Vehicle[]
  drivers: Driver[]
  customers: Customer[]
  trips: Trip[]
  fuel: FuelEntry[]
  jobs: JobCard[]
  settings: CompanySettings[]
}

export type CollectionName = keyof Collections

export const COLLECTIONS: CollectionName[] = ['vehicles', 'drivers', 'customers', 'trips', 'fuel', 'jobs', 'settings']

/** A truck's live position as reported by Frotcom (or simulated in demo mode). */
export interface LivePosition {
  frotcomId: string
  plate: string
  lat: number
  lng: number
  speedKmh: number
  heading?: number
  ignition?: boolean
  lastSeen: string
  address?: string
  driverName?: string
  odometerKm?: number
  fuelLevelPct?: number
  /** Minutes the vehicle has been stopped, when Frotcom reports it */
  stopMinutes?: number
  /** Frotcom place the vehicle is currently in */
  placeName?: string
}

export interface LiveFeed {
  source: 'frotcom' | 'demo'
  configured: boolean
  fetchedAt: string
  positions: LivePosition[]
  error?: string
}

export interface SessionUser {
  /** Supabase user id, when accounts come from Supabase */
  id?: string
  /** Sign-in name: the email address with Supabase, the username with APP_USERS */
  username: string
  name: string
  role: 'admin' | 'ops'
}

// ── Telemetry (Frotcom alarms, history, places, eco-driving, fuel) ──────────

export type AlertKind = 'speeding' | 'harsh' | 'idling' | 'geofence' | 'fuel' | 'stop' | 'device' | 'safety' | 'fatigue' | 'other'
export type AlertSeverity = 'high' | 'medium' | 'low'

export interface FleetAlert {
  id: string
  kind: AlertKind
  /** Alarm name as configured in Frotcom, e.g. "Speeding over 80 km/h" */
  name: string
  severity: AlertSeverity
  frotcomVehicleId?: string
  plate: string
  driverName?: string
  startedAt: string
  endedAt?: string
  lat?: number
  lng?: number
  place?: string
  details: { label: string; value: string }[]
}

export interface TrackPoint {
  at: string
  lat: number
  lng: number
  speedKmh: number
  ignition?: boolean
  odometerKm?: number
  refuelling?: boolean
}

export type ZoneKind = 'border' | 'yard' | 'customer' | 'fuel' | 'other'

export interface Zone {
  id: string
  name: string
  kind: ZoneKind
  lat: number
  lng: number
  radiusM: number
  /** Polygon ring as [lat, lng] pairs, when Frotcom defines the place as a polygon */
  polygon?: [number, number][]
  source: 'frotcom' | 'builtin'
}

export interface DrivingScore {
  key: string
  driverName?: string
  plate?: string
  /** 0 to 100 */
  score: number
  mileageKm: number
  drivingHours: number
  avgConsumption?: number
  idlePct?: number
  maxSpeed?: number
  speeding: number
  harshBraking: number
  harshAccel: number
  harshCornering: number
  idling: number
  highRpm: number
}

export interface FuelSample {
  at: string
  litres?: number
  pct?: number
}

export type TelemetryKind = 'alerts' | 'history' | 'zones' | 'driving' | 'fuel'

export interface TelemetryResponse<T> {
  ok: boolean
  configured: boolean
  data: T
  error?: string
  fetchedAt: string
}
