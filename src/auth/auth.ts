import { createHash, randomBytes, scrypt, timingSafeEqual } from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { promisify } from 'util';
import type { Config } from '../config';
import type { StaffRole, StaffUser } from '../domain/types';
import { forbidden, unauthorized } from '../errors';

const scryptAsync = promisify(scrypt);

/** Passwords are hashed with scrypt (Node built-in), salted per user. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  const derived = (await scryptAsync(password, salt, 64)) as Buffer;
  return `${salt}:${derived.toString('hex')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, hashHex] = stored.split(':');
  if (!salt || !hashHex) return false;
  const derived = (await scryptAsync(password, salt, 64)) as Buffer;
  const expected = Buffer.from(hashHex, 'hex');
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

export interface StaffTokenPayload {
  sub: string;
  restaurantId: string;
  role: StaffRole;
  email: string;
  kind?: 'staff';
}

export interface OwnerTokenPayload {
  sub: 'owner';
  email: string;
  kind: 'owner';
}

export function signStaffToken(config: Config, user: StaffUser): string {
  const payload: StaffTokenPayload = {
    sub: user.id,
    restaurantId: user.restaurantId,
    role: user.role,
    email: user.email,
    kind: 'staff',
  };
  return jwt.sign(payload, config.jwtSecret, {
    expiresIn: config.jwtExpiresIn as jwt.SignOptions['expiresIn'],
  });
}

export function verifyStaffToken(config: Config, token: string): StaffTokenPayload {
  const payload = jwt.verify(token, config.jwtSecret) as unknown as Omit<StaffTokenPayload, 'kind'> & { kind?: string };
  // Owner tokens must never work as staff tokens (and vice versa below).
  // Tokens minted before `kind` existed carry restaurantId+role; accept those.
  if (payload.kind === 'owner' || !payload.restaurantId) {
    throw new Error('Not a staff token');
  }
  return payload as StaffTokenPayload;
}

export function signOwnerToken(config: Config, email: string): string {
  const payload: OwnerTokenPayload = { sub: 'owner', email, kind: 'owner' };
  return jwt.sign(payload, config.jwtSecret, {
    expiresIn: config.jwtExpiresIn as jwt.SignOptions['expiresIn'],
  });
}

export function verifyOwnerToken(config: Config, token: string): OwnerTokenPayload {
  const payload = jwt.verify(token, config.jwtSecret) as OwnerTokenPayload;
  if (payload.kind !== 'owner') throw new Error('Not an owner token');
  return payload;
}

/** Constant-time string compare (hash first so lengths never leak). */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb);
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      staff?: StaffTokenPayload;
      owner?: OwnerTokenPayload;
    }
  }
}

export function requireAuth(config: Config) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const header = req.header('authorization');
    if (!header?.startsWith('Bearer ')) return next(unauthorized());
    try {
      req.staff = verifyStaffToken(config, header.slice('Bearer '.length));
      return next();
    } catch {
      return next(unauthorized('Invalid or expired token'));
    }
  };
}

export function requireOwner(config: Config) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const header = req.header('authorization');
    if (!header?.startsWith('Bearer ')) return next(unauthorized());
    try {
      req.owner = verifyOwnerToken(config, header.slice('Bearer '.length));
      return next();
    } catch {
      return next(unauthorized('Invalid or expired token'));
    }
  };
}

export function requireRole(...roles: StaffRole[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.staff) return next(unauthorized());
    if (!roles.includes(req.staff.role)) return next(forbidden());
    return next();
  };
}
