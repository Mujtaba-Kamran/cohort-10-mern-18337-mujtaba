import type { RequestHandler, Response } from 'express'
import type { NotesService } from './notes.service.js'

export interface NotesController {
  create: RequestHandler
  get: RequestHandler
  list: RequestHandler
  update: RequestHandler
  remove: RequestHandler
}

// express 5 forwards async failures to the global error middleware
export function createNotesController(deps: { service: NotesService }): NotesController {
  function userId(res: Response): string {
    return res.locals.userId as string
  }

  function noteId(req: Parameters<RequestHandler>[0]): string {
    return String(req.params['id'] ?? '')
  }

  return {
    create: async (req, res): Promise<void> => {
      const body = req.body as { title?: string; content?: unknown; tags?: string[] }
      const note = await deps.service.create(userId(res), body)
      res.status(201).json({ note })
    },

    get: async (req, res): Promise<void> => {
      const note = await deps.service.get(userId(res), noteId(req))
      res.status(200).json({ note })
    },

    list: async (req, res): Promise<void> => {
      const result = await deps.service.list(userId(res), {
        status: req.query['status'] as string | undefined,
        page: req.query['page'] as string | undefined,
        limit: req.query['limit'] as string | undefined,
      })
      res.status(200).json({ data: result.items, meta: result.meta })
    },

    update: async (req, res): Promise<void> => {
      const note = await deps.service.update(userId(res), noteId(req), req.body as Record<string, unknown>)
      res.status(200).json({ note })
    },

    remove: async (req, res): Promise<void> => {
      await deps.service.delete(userId(res), noteId(req))
      res.status(204).send()
    },
  }
}
