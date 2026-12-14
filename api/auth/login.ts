import { body, method, type Req, type Res } from '../_lib/http.js'
import { checkCredentials, setSession } from '../_lib/auth.js'

export default async function handler(req: Req, res: Res) {
  if (!method(req, res, 'POST')) return
  const { username = '', password = '', remember = true } = body<{ username?: string; password?: string; remember?: boolean }>(req)
  const user = checkCredentials(String(username).trim(), String(password))
  if (!user) {
    await new Promise((r) => setTimeout(r, 400))
    return res.status(401).json({ error: 'Username or password is incorrect.' })
  }
  setSession(res, user, !!remember)
  res.status(200).json({ user })
}
