import { Router } from 'express'
import { changePassword, login, logout, publicSession, requireAuth } from '../auth.js'
import { loadUser } from '../db.js'
import { wrap } from '../http.js'

export const authRouter = Router()

authRouter.post('/login', wrap(login))
authRouter.post('/logout', wrap(logout))
authRouter.get('/me', requireAuth, wrap((req, res) => {
  const user = loadUser(req.user.id)
  res.json(publicSession(user))
}))
authRouter.post('/password', requireAuth, wrap(changePassword))
