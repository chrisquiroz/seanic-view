import type { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { cookieSecureOverride, getJwtSecret } from '../config.js';

export const SESSION_COOKIE_NAME = 'seanic_session';
const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days

export interface SessionTokenPayload {
  sub: string;
  role: 'ADMIN' | 'MEMBER';
  tv?: number;
}

export interface VerifiedSessionTokenPayload {
  sub: string;
  role: 'ADMIN' | 'MEMBER';
  tv: number;
}

export function signSessionToken(payload: SessionTokenPayload): string {
  return jwt.sign(
    { sub: payload.sub, role: payload.role, tv: payload.tv ?? 1 },
    getJwtSecret(),
    {
      algorithm: 'HS256',
      expiresIn: SESSION_TTL_SECONDS,
    }
  );
}

export function verifySessionToken(token: string): VerifiedSessionTokenPayload | null {
  try {
    const decoded = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] });
    if (
      typeof decoded === 'object' &&
      decoded !== null &&
      typeof decoded.sub === 'string' &&
      (decoded.role === 'ADMIN' || decoded.role === 'MEMBER')
    ) {
      // Treat legacy JWTs issued before Phase 4 (without `tv`) as version 1
      const tv =
        typeof decoded.tv === 'number' && Number.isInteger(decoded.tv) && decoded.tv >= 1
          ? decoded.tv
          : 1;
      return { sub: decoded.sub, role: decoded.role, tv };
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
