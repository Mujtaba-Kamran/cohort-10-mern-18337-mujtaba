import type { RequestHandler } from 'express'
import { AuthenticationError } from './errors.js'
import { verifyAccessToken } from '../modules/auth/tokens.js'

// attaches the verified userId to res.locals and the request logger,
// so every later log line for this request carries the user
export function createRequireAuth(secret: string): RequestHandler {
  return (req, res, next) => {
    const header = req.headers.authorization
    if (!header || !header.startsWith('Bearer ')) {
      next(new AuthenticationError('authentication required'))
      return
    }
    try {
      const { userId } = verifyAccessToken(header.slice(7), secret)
      res.locals.userId = userId
      req.log = req.log.child({ userId })
      next()
    } catch (err) {
      next(err)
    }
  }
}
