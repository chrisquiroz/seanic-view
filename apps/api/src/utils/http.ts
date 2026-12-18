import type { Response } from 'express';
import type { ZodError } from 'zod';

export class HttpError extends Error {
  public readonly statusCode: number;
  public readonly details?: unknown;

  constructor(statusCode: number, message: string, details?: unknown) {
    super(message);
    this.name = 'HttpError';
    this.statusCode = statusCode;
    this.details = details;
  }
}

export function formatZodError(error: ZodError): string {
  const first = error.issues[0];
  if (!first) return 'Invalid request payload';
  const loc = first.path.length > 0 ? `${first.path.join('.')}: ` : '';
  return `${loc}${first.message}`;
}

export function sendError(res: Response, statusCode: number, message: string, details?: unknown): void {
  res.status(statusCode).json(details !== undefined ? { error: message, details } : { error: message });
}

export function getParam(value: string | string[] | undefined, name: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new HttpError(400, `Missing route parameter: ${name}`);
  }
  return value;
}
