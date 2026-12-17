import { z } from 'zod'

const titleSchema = z
  .string()
  .trim()
  .max(200)
  .transform((value) => (value.length === 0 ? 'Untitled' : value))

const tagsSchema = z
  .array(z.string().trim().min(1).max(30))
  .max(20, 'a note can hold at most 20 tags')

export const createNoteSchema = z.object({
  title: titleSchema.default('Untitled'),
  content: z.unknown(),
  tags: tagsSchema.default([]),
})

export const updateNoteSchema = z.object({
  title: titleSchema.optional(),
  content: z.unknown().optional(),
  tags: tagsSchema.optional(),
  status: z.enum(['active', 'archived']).optional(),
  isPinned: z.boolean().optional(),
})

export type CreateNoteInput = z.infer<typeof createNoteSchema>
export type UpdateNoteInput = z.infer<typeof updateNoteSchema>
