import type { Request, RequestHandler, Response } from 'express'
import type { AuthService } from './auth.service.js'

export interface AuthControllerDeps {
  service: AuthService
  refreshTokenTtlDays: number
  cookieSecure: boolean
}

export interface AuthController {
  signUp: RequestHandler
  logIn: RequestHandler
  refresh: RequestHandler
  logOut: RequestHandler
  me: RequestHandler
}

const REFRESH_COOKIE = 'refresh_token'

// controllers read validated input, call the service and shape the response.
// express 5 forwards async failures to the global error middleware.
export function createAuthController(deps: AuthControllerDeps): AuthController {
  const cookieOptions = {
    httpOnly: true,
    sameSite: 'strict' as const,
    secure: deps.cookieSecure,
    path: '/api/auth',
    maxAge: deps.refreshTokenTtlDays * 86_400_000,
  }

  function sendAuthResult(
    res: Response,
    result: { user: unknown; accessToken: string; refreshToken: string },
    status = 200,
  ): void {
    res.cookie(REFRESH_COOKIE, result.refreshToken, cookieOptions)
    res.status(status).json({ user: result.user, accessToken: result.accessToken })
  }

  function readRefreshToken(req: Request): string | undefined {
    const cookies = req.cookies as Record<string, string | undefined>
    return cookies[REFRESH_COOKIE]
  }

  return {
    signUp: async (req, res): Promise<void> => {
      const result = await deps.service.signUp(req.body as { name: string; email: string; password: string })
      sendAuthResult(res, result, 201)
    },

    logIn: async (req, res): Promise<void> => {
      const result = await deps.service.logIn(req.body as { email: string; password: string })
      sendAuthResult(res, result)
    },

    refresh: async (req, res): Promise<void> => {
      const result = await deps.service.refresh(readRefreshToken(req))
      sendAuthResult(res, result)
    },

    logOut: async (req, res): Promise<void> => {
      await deps.service.logOut(readRefreshToken(req))
      res.clearCookie(REFRESH_COOKIE, { ...cookieOptions, maxAge: undefined })
      res.status(204).send()
    },

    me: async (req, res): Promise<void> => {
      const userId = res.locals.userId as string
      const user = await deps.service.me(userId)
      res.status(200).json({ user })
    },
  }
}
