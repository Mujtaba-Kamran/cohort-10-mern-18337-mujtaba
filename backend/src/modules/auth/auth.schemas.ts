import { z } from 'zod'

export const signUpSchema = z.object({
  name: z.string().trim().min(1, 'enter your name').max(100),
  email: z.string().trim().toLowerCase().max(255).pipe(z.email('enter a valid email address')),
  password: z.string().min(8, 'the password needs at least 8 characters').max(72),
})

export const logInSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('enter a valid email address')),
  password: z.string().min(1, 'enter your password'),
})

export type SignUpInput = z.infer<typeof signUpSchema>
export type LogInInput = z.infer<typeof logInSchema>
