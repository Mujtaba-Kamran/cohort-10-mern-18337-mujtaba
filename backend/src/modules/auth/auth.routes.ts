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

  // the tight limiter exists to slow down password guessing, so it only guards
  // the two routes that take a password. refresh and logout are cookie based,
  // every page load refreshes, and they still sit behind the general limiter
  router.post('/signup', deps.authLimiter, validateBody(signUpSchema), deps.controller.signUp)
  router.post('/login', deps.authLimiter, validateBody(logInSchema), deps.controller.logIn)
  router.post('/refresh', deps.controller.refresh)
  router.post('/logout', deps.controller.logOut)
  router.get('/me', deps.requireAuth, deps.controller.me)

  return router
}
