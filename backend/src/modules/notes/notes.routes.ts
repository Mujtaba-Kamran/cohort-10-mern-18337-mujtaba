import { Router } from 'express'
import type { RequestHandler } from 'express'
import type { NotesController } from './notes.controller.js'
import { createNoteSchema, updateNoteSchema } from './notes.schemas.js'
import { validateBody } from '../../common/validate.js'

export interface NotesRouterDeps {
  controller: NotesController
  requireAuth: RequestHandler
}

export function createNotesRouter(deps: NotesRouterDeps): Router {
  const router = Router()
  router.use(deps.requireAuth)

  router.get('/', deps.controller.list)
  router.post('/', validateBody(createNoteSchema), deps.controller.create)
  router.get('/:id', deps.controller.get)
  router.patch('/:id', validateBody(updateNoteSchema), deps.controller.update)
  router.delete('/:id', deps.controller.remove)

  return router
}
