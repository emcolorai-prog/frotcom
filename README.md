# Fleet Operations

Dispatch and reporting system for a cross-border trucking fleet on the Dar es Salaam to Copperbelt corridor (Tunduma/Nakonde, Kasumbalesa, Lubumbashi, Kolwezi). Live GPS comes from **Frotcom**.

## What's in it

| Screen | What it does |
|---|---|
| **Overview** | Fleet totals, fleet status from GPS, active trips by stage, open job cards, the latest GPS reports, and a live list of active trips with speed. |
| **Live map** | All trucks on a map (street or satellite view), filtered by moving, stopped or no signal. Refreshes every minute. Lists any Frotcom vehicles that aren't in the fleet yet. |
| **Trip tickets** | Create a ticket, then move it through each stage: loading, documents, transit, Tunduma, Kasumbalesa, offloading, POD, return, completed. Each trip has a timeline, expenses in USD, TZS or ZMW, a margin, POD and invoice fields, a printable A4 ticket, and CSV export. |
| **Alerts** | Frotcom alarms: speeding, harsh driving, idling, unplanned stops, fuel drops, driving time, zone entries and exits, and GPS or device faults. Filters by type and priority, links to the route at that moment, and exports to CSV. The menu shows a count of new alerts. |
| **Route history** | Any truck on any day: the GPS track on the map, distance, driving time, top speed, stops over 10 minutes, the alerts along the way, and a replay. |
| **Geofences** | Borders, yards, offloading sites and fuel stops, plus places defined in Frotcom. Shows which trucks are inside each zone and for how long, with 30 days of border crossings. With Frotcom live, trips move to *At border*, back to *On the road* and to *Offloading* by themselves (this can be turned off in Settings). |
| **Trucks & trailers / Drivers** | Registration, coupling and regular driver. Expiry tracking for insurance, road licence, inspection, COMESA, licence, passport and medical. |
| **Driver behaviour** | Frotcom eco-driving scores by driver or truck: distance, driving hours, speeding, harsh braking and acceleration, idling, top speed and fuel use. |
| **Fuel** | Fills and LPOs, linked to the truck and trip, with totals per truck and litres per week. A *Tank levels* tab reads the Frotcom fuel sensors to show current levels, refuels, and drops worth checking. |
| **Workshop** | Job cards. A truck shows as "In workshop" automatically while a job is open. Services fall due by kilometres, using the Frotcom odometer. |
| **Non-reporting** | Trucks whose GPS is late or silent, with their last known position. |
| **Customers** | Revenue over 90 days, trips on the road, and trips not yet invoiced. |
| **Reports** | Trip profitability, truck performance, border waiting times and monthly results, each printable and exportable to CSV. Also a preview of the daily email report. |
| **Settings** | Integration status, Frotcom connection test and truck import, company details, exchange rates, backup and restore. |

**Automated report:** a Vercel Cron calls `/api/reports/daily` at 04:00 UTC (07:00 in Dar es Salaam). The report covers delayed trips, border waits, trucks not reporting GPS, documents expiring within 30 days, open workshop jobs and fuel, and is emailed through Resend.

## Run locally

```bash
npm install
npm run dev          # http://localhost:5173, sign in with demo / demo
```

`npm run dev` also runs the `/api` functions, so local behaves like Vercel. Put secrets in `.env.local` (copy `.env.example`).

## Deploy to Vercel

1. Push this folder to a GitHub repo, then import it in Vercel. It is detected as Vite; `vercel.json` already sets the build and the cron.
2. Connect Supabase: in the Vercel project open **Storage** (or **Integrations**), add **Supabase**, and connect it to this project. This sets `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` and `POSTGRES_URL` for you.
3. Under **Settings → Environment Variables**, add the other variables listed below, then **Redeploy**.
4. In Supabase, open **Authentication → Users → Add user**, enter your email and a password, and tick **Auto Confirm User**. People added in the Supabase dashboard are administrators. Everyone else can be added from **Settings → Users** in the app.
5. Open **Settings** in the app. The "Going live" checklist turns green as each piece connects.

| Variable | Needed for |
|---|---|
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Sign-in accounts, managed in **Settings → Users**. Set by the Vercel Supabase integration, or copy them from Supabase **Project Settings → API**. The service role key stays on the server. |
| `POSTGRES_URL` | Shared data in Supabase's database (Transaction pooler connection string). Set by the integration. The table is created automatically, with row level security on. |
| `APP_USERS` | Only without Supabase: `user:password:Full Name:admin;user2:pass:Name:ops`. With no accounts and no Frotcom login, `demo`/`demo` works. |
| `SESSION_SECRET` | A long random string that signs login cookies. **Required in production.** |
| `FROTCOM_USERNAME`, `FROTCOM_PASSWORD` | Live GPS. Leave empty and the app simulates positions. |
| `FROTCOM_API_URL` | Optional. Defaults to `https://v2api.frotcom.com`. |
| `DATABASE_URL` | Optional: any other Postgres (e.g. Neon) instead of Supabase's. Used before `POSTGRES_URL` when set. |
| `RESEND_API_KEY`, `REPORT_TO`, `REPORT_FROM` | Emailing the daily report. |
| `CRON_SECRET` | Lets Vercel Cron call the report endpoint. |
| `COMPANY_NAME` | Name shown on the sign-in page and in emails. |

## Connecting Frotcom (when the login arrives)

1. Add `FROTCOM_USERNAME` and `FROTCOM_PASSWORD` in Vercel, then redeploy. Use an API user from Frotcom; the app signs in with `provider: "thirdparty"`.
2. In **Settings → Frotcom**, click **Test connection**. It should report how many vehicles came back and how many have a position. It also tries each data feed (alarms, places, eco-driving, GPS history and fuel sensor) and shows which ones the account provides.
3. Open **Show one vehicle as Frotcom sends it** and check that the plate, position, speed and time were read correctly. If a field is missing, add its name to the candidate list in `normalizeVehicle` in [api/_lib/frotcom.ts](api/_lib/frotcom.ts).
4. Click **Import trucks from Frotcom**. Existing trucks are linked by plate, and new ones are added.

Until Frotcom is connected, every GPS screen shows simulated data that follows the trip tickets. Once it is connected, the screens switch to Frotcom data by themselves.

Endpoints used, following the Frotcom v2 reference: `GET /v2/vehicles`, `POST /v2/alarms/occurrencesextended`, `GET /v2/localization/alarms/en`, `GET /v2/areas/places`, `POST /v2/ecodriving/calculate`, `GET /v2/vehicles/{id}/locations` and `GET /v2/vehicles/{id}/fuel`. All calls are read-only; the two POST endpoints are Frotcom queries.

The browser never sees the Frotcom credentials: every call goes through `/api/frotcom/*`. Admins can explore other read-only Frotcom resources at `/api/frotcom/raw?path=/v2/...` when building new reports.

## How it's built

- `src/`: React 19 + Vite + Tailwind 4. Leaflet for the map, Recharts for charts, Zustand for the store.
- `api/`: Vercel serverless functions covering auth, the Frotcom proxy, data storage and the daily report.
- `api/_lib/shared/`: the domain model, trip stages and report builder, shared by the browser and the server (imported as `@shared/*`).
- **Accounts:** Supabase Auth, called only from the server. A signed session cookie keeps people signed in, and each session is re-checked with Supabase every 2 minutes, so a removed user loses access straight away. Supabase's free email service only sends to your own team, so forgotten passwords are reset by an administrator in **Settings → Users**.
- **Data:** with `POSTGRES_URL` or `DATABASE_URL` set, all records are stored in Postgres (`fleet_records` table, JSON per record) and shared by every user. Without it, data lives in each browser's local storage, seeded with sample data.
