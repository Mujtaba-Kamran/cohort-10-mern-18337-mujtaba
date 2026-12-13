import type { RequestHandler } from 'express'
import type { z } from 'zod'

// replaces req.body with the parsed value, so controllers only see validated data
export function validateBody(schema: z.ZodTypeAny): RequestHandler {
  return (req, _res, next) => {
    const result = schema.safeParse(req.body)
    if (!result.success) {
      next(result.error)
      return
    }
    req.body = result.data
    next()
  }
}
