import { lazy, Suspense, useEffect } from 'react'
import { Route, Routes } from 'react-router-dom'
import { useStore, useCompany } from './lib/store'
import { Layout } from './components/Layout'
import { Login } from './pages/Login'
import { Dashboard } from './pages/Dashboard'

const Tracking = lazy(() => import('./pages/Tracking'))
const Trips = lazy(() => import('./pages/Trips'))
const TripTicketPrint = lazy(() => import('./pages/TripTicketPrint'))
const Fleet = lazy(() => import('./pages/Fleet'))
const Drivers = lazy(() => import('./pages/Drivers'))
const FuelPage = lazy(() => import('./pages/Fuel'))
const Workshop = lazy(() => import('./pages/Workshop'))
const Customers = lazy(() => import('./pages/Customers'))
const Reports = lazy(() => import('./pages/Reports'))
const SettingsPage = lazy(() => import('./pages/Settings'))
const Alerts = lazy(() => import('./pages/Alerts'))
const RouteHistory = lazy(() => import('./pages/RouteHistory'))
const Geofences = lazy(() => import('./pages/Geofences'))
const Behaviour = lazy(() => import('./pages/Behaviour'))
const NonReporting = lazy(() => import('./pages/NonReporting'))

function Loading() {
  return <div className="p-10 text-muted text-sm">Loading…</div>
}

export function App() {
  const status = useStore((s) => s.status)
  const boot = useStore((s) => s.boot)
  const company = useCompany()
  useEffect(() => { void boot() }, [boot])
  useEffect(() => { document.title = `${company.name} · Fleet operations` }, [company.name])

  if (status === 'booting') {
    return <div className="h-full grid place-items-center bg-ink text-white/60 text-sm">Starting…</div>
  }
  if (status === 'signed-out') return <Login />

  return (
    <Suspense fallback={<Loading />}>
      <Routes>
        <Route path="/trips/:id/print" element={<TripTicketPrint />} />
        <Route element={<Layout />}>
          <Route index element={<Dashboard />} />
          <Route path="tracking" element={<Tracking />} />
          <Route path="trips" element={<Trips />} />
          <Route path="alerts" element={<Alerts />} />
          <Route path="history" element={<RouteHistory />} />
          <Route path="geofences" element={<Geofences />} />
          <Route path="behaviour" element={<Behaviour />} />
          <Route path="non-reporting" element={<NonReporting />} />
          <Route path="fleet" element={<Fleet />} />
          <Route path="drivers" element={<Drivers />} />
          <Route path="fuel" element={<FuelPage />} />
          <Route path="workshop" element={<Workshop />} />
          <Route path="customers" element={<Customers />} />
          <Route path="reports" element={<Reports />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="*" element={<div className="py-16 text-center text-muted">This page does not exist. Use the menu to find what you need.</div>} />
        </Route>
      </Routes>
    </Suspense>
  )
}
