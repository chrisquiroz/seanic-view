import type { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { cookieSecureOverride, getJwtSecret } from '../config.js';

export const SESSION_COOKIE_NAME = 'seanic_session';
const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days

export interface SessionTokenPayload {
  sub: string;
  role: 'ADMIN' | 'MEMBER';
}

export function signSessionToken(payload: SessionTokenPayload): string {
  return jwt.sign(payload, getJwtSecret(), {
    algorithm: 'HS256',
    expiresIn: SESSION_TTL_SECONDS,
  });
}

export function verifySessionToken(token: string): SessionTokenPayload | null {
  try {
    const decoded = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] });
    if (
      typeof decoded === 'object' &&
      decoded !== null &&
      typeof decoded.sub === 'string' &&
      (decoded.role === 'ADMIN' || decoded.role === 'MEMBER')
    ) {
      return { sub: decoded.sub, role: decoded.role };
    }
    return null;
  } catch {
    return null;
  }
}

function isSecureCookie(req: Request): boolean {
  if (cookieSecureOverride !== null) {
    return cookieSecureOverride;
  }
  // Honors X-Forwarded-Proto automatically when trust proxy is set to loopback
  return req.secure;
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureCookie(req),
    path: '/',
    maxAge: SESSION_TTL_SECONDS * 1000,
  });
}

export function clearSessionCookie(req: Request, res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureCookie(req),
    path: '/',
  });
}
