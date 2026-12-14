import { q, type Req, type Res } from '../_lib/http.js'
import { currentUser, isCron } from '../_lib/auth.js'
import { dbConfigured, loadAll } from '../_lib/db.js'
import { fetchLivePositions, frotcomConfigured } from '../_lib/frotcom.js'
import { buildFleetReport, renderReportHtml } from '../_lib/shared/report.js'
import { COLLECTIONS, type Collections, type LivePosition } from '../_lib/shared/types.js'

/**
 * Automated daily fleet report.
 * Vercel Cron calls this every morning (see vercel.json); signed-in users can call it too.
 *   ?format=html  returns the email body
 *   ?send=1       emails it now (needs RESEND_API_KEY and REPORT_TO)
 *   ?days=7       report period
 */
export default async function handler(req: Req, res: Res) {
  const cron = isCron(req)
  if (!cron && !(await currentUser(req))) return res.status(401).json({ error: 'Sign in to continue' })
  res.setHeader('cache-control', 'no-store')

  const days = Math.min(Math.max(Number(q(req, 'days') ?? 1) || 1, 1), 31)
  const warnings: string[] = []

  let data: Collections = Object.fromEntries(COLLECTIONS.map((c) => [c, []])) as unknown as Collections
  if (dbConfigured()) data = await loadAll()
  else warnings.push('No database connected: trips, fuel and documents are not included. Connect Supabase (POSTGRES_URL) or set DATABASE_URL.')
  if (!data.settings.length) {
    data.settings = [{ id: 'company', name: process.env.COMPANY_NAME || 'Fleet', usdToTzs: 2500, usdToZmw: 27, tripTargetDays: 21 }]
  }

  let live: LivePosition[] = []
  if (frotcomConfigured()) {
    try { live = (await fetchLivePositions()).positions } catch (e: any) { warnings.push('Frotcom: ' + (e?.message ?? e)) }
  } else warnings.push('Frotcom is not connected: GPS figures are empty.')

  const report = buildFleetReport(data, live, days)
  const html = renderReportHtml(report)

  let emailed: string | false = false
  const shouldSend = cron || q(req, 'send') === '1'
  if (shouldSend && process.env.RESEND_API_KEY && process.env.REPORT_TO) {
    const to = process.env.REPORT_TO.split(',').map((s) => s.trim()).filter(Boolean)
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from: process.env.REPORT_FROM || 'Fleet Reports <onboarding@resend.dev>',
        to,
        subject: `${report.company} fleet report, ${new Date().toLocaleDateString('en-GB', { timeZone: 'Africa/Dar_es_Salaam' })}`,
        html,
      }),
    })
    if (r.ok) emailed = to.join(', ')
    else warnings.push(`Email failed (HTTP ${r.status}): ${await r.text()}`)
  } else if (shouldSend) warnings.push('Email is not set up: add RESEND_API_KEY and REPORT_TO.')

  if (q(req, 'format') === 'html') {
    res.setHeader('content-type', 'text/html; charset=utf-8')
    return res.status(200).send(html)
  }
  res.status(200).json({ report, emailed, warnings })
}
