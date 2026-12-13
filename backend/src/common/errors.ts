export interface ErrorDetail {
  path: string
  message: string
}

export class AppError extends Error {
  readonly statusCode: number
  readonly code: string
  readonly details?: ErrorDetail[]

  constructor(statusCode: number, code: string, message: string, details?: ErrorDetail[]) {
    super(message)
    this.name = new.target.name
    this.statusCode = statusCode
    this.code = code
    this.details = details
  }
}

export class ValidationError extends AppError {
  constructor(message = 'validation failed', details?: ErrorDetail[]) {
    super(400, 'VALIDATION_ERROR', message, details)
  }
}

export class AuthenticationError extends AppError {
  constructor(message = 'authentication required', code = 'AUTHENTICATION_ERROR') {
    super(401, code, message)
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'resource not found') {
    super(404, 'NOT_FOUND', message)
  }
}

export class ConflictError extends AppError {
  constructor(message = 'resource already exists') {
    super(409, 'CONFLICT', message)
  }
}

export class PayloadTooLargeError extends AppError {
  constructor(message = 'request body is too large') {
    super(413, 'PAYLOAD_TOO_LARGE', message)
  }
}

export class RateLimitError extends AppError {
  constructor(message = 'too many requests') {
    super(429, 'RATE_LIMITED', message)
  }
}

export class InternalError extends AppError {
  constructor(message = 'something went wrong on our end') {
    super(500, 'INTERNAL_ERROR', message)
  }
}
