/**
 * Application errors carry an HTTP status and a stable machine-readable code.
 *
 * Handlers throw these; one error hook turns them into a response. Anything
 * that is *not* an `AppError` is treated as a bug: it is logged with its stack
 * and returned to the client as a bare 500 with no detail, because an
 * unexpected error's message is as likely to contain a connection string as
 * anything useful.
 */
export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }

  static badRequest(code: string, message: string, details?: unknown): AppError {
    return new AppError(400, code, message, details);
  }

  static unauthorized(message = 'Authentication required'): AppError {
    return new AppError(401, 'UNAUTHENTICATED', message);
  }

  static forbidden(message = 'Not allowed'): AppError {
    return new AppError(403, 'FORBIDDEN', message);
  }

  static notFound(resource: string): AppError {
    return new AppError(404, 'NOT_FOUND', `${resource} not found`);
  }

  /**
   * The caller's `code` becomes the error's code, not a nested detail —
   * `SEQUENCE_MISMATCH` and `ALREADY_IN_MATCH` mean very different things to a
   * client, and collapsing both to `CONFLICT` throws that away.
   */
  static conflict(code: string, message: string): AppError {
    return new AppError(409, code, message);
  }

  static tooManyRequests(message = 'Slow down'): AppError {
    return new AppError(429, 'RATE_LIMITED', message);
  }

  static internal(message = 'Something went wrong'): AppError {
    return new AppError(500, 'INTERNAL', message);
  }
}

export function isAppError(value: unknown): value is AppError {
  return value instanceof AppError;
}
