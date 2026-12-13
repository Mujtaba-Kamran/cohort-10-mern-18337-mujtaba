import { rateLimit } from 'express-rate-limit'
import type { Request, Response } from 'express'

export interface RateLimitOptions {
  authMax: number
  generalMax: number
}

// responses keep the standard error envelope, with the pino request id
function limitedHandler(req: Request, res: Response): void {
  res.status(429).json({
    error: {
      code: 'RATE_LIMITED',
      message: 'too many requests, slow down and try again shortly',
      requestId: String(req.id),
    },
  })
}

export function createRateLimiters(options: RateLimitOptions) {
  const windowMs = 60_000
  return {
    authLimiter: rateLimit({
      windowMs,
      limit: options.authMax,
      standardHeaders: true,
      legacyHeaders: false,
      handler: limitedHandler,
    }),
    generalLimiter: rateLimit({
      windowMs,
      limit: options.generalMax,
      standardHeaders: true,
      legacyHeaders: false,
      handler: limitedHandler,
    }),
  }
}
