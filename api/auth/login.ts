import { body, method, type Req, type Res } from '../_lib/http.js'
import { authMode, checkCredentials, setSession } from '../_lib/auth.js'

export default async function handler(req: Req, res: Res) {
  if (!method(req, res, 'POST')) return
  const { username = '', password = '', remember = true } = body<{ username?: string; password?: string; remember?: boolean }>(req)
  if (authMode() === 'closed') {
    return res.status(503).json({ error: 'No user accounts are set up yet. Connect Supabase or set APP_USERS in Vercel.' })
  }
  let user
  try {
    user = await checkCredentials(String(username).trim(), String(password))
  } catch (e: any) {
    console.error(e)
    return res.status(502).json({ error: 'Could not reach the sign-in service. Try again in a minute.' })
  }
  if (!user) {
    await new Promise((r) => setTimeout(r, 400))
    return res.status(401).json({ error: authMode() === 'supabase' ? 'Email or password is incorrect.' : 'Username or password is incorrect.' })
  }
  setSession(res, user, !!remember)
  res.status(200).json({ user })
}
