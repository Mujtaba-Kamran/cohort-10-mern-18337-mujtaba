import { Router } from 'express'
import type { RequestHandler } from 'express'
import type { AuthController } from './auth.controller.js'
import { signUpSchema, logInSchema } from './auth.schemas.js'
import { validateBody } from '../../common/validate.js'

export interface AuthRouterDeps {
  controller: AuthController
  requireAuth: RequestHandler
  authLimiter: RequestHandler
}

export function createAuthRouter(deps: AuthRouterDeps): Router {
  const router = Router()

  router.post('/signup', deps.authLimiter, validateBody(signUpSchema), deps.controller.signUp)
  router.post('/login', deps.authLimiter, validateBody(logInSchema), deps.controller.logIn)
  router.post('/refresh', deps.authLimiter, deps.controller.refresh)
  router.post('/logout', deps.authLimiter, deps.controller.logOut)
  router.get('/me', deps.requireAuth, deps.controller.me)

  return router
}
