import { createHash, randomBytes } from 'node:crypto'
import jwt from 'jsonwebtoken'
import { AuthenticationError } from '../../common/errors.js'

export interface AccessTokenConfig {
  secret: string
  ttl: string
}

export function signAccessToken(userId: string, config: AccessTokenConfig): string {
  return jwt.sign({ sub: userId }, config.secret, {
    algorithm: 'HS256',
    expiresIn: config.ttl as jwt.SignOptions['expiresIn'],
  })
}

export function verifyAccessToken(token: string, secret: string): { userId: string } {
  try {
    const payload = jwt.verify(token, secret)
    if (typeof payload === 'object' && payload !== null && typeof payload.sub === 'string') {
      return { userId: payload.sub }
    }
    throw new AuthenticationError('authentication required', 'TOKEN_INVALID')
  } catch (err) {
    if (err instanceof AuthenticationError) {
      throw err
    }
    if (err instanceof jwt.TokenExpiredError) {
      throw new AuthenticationError('the session has expired, log in again', 'TOKEN_EXPIRED')
    }
    throw new AuthenticationError('authentication required', 'TOKEN_INVALID')
  }
}

export function generateRefreshToken(): string {
  return randomBytes(32).toString('hex')
}

export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}
