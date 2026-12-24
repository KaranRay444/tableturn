import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { ApiError } from '../errors';

export interface RateLimitOptions {
  /** Window length in milliseconds. */
  windowMs: number;
  /** Requests allowed per key inside one window. */
  max: number;
  /** Bucket key; defaults to client IP. */
  keyFn?: (req: Request) => string;
  message?: string;
}

interface Bucket {
  count: number;
  resetAt: number;
}

/**
 * Fixed-window rate limiter, in-process. TableTurn runs as a single
 * instance (Render free tier), so a shared store would be overkill; if it
 * ever scales horizontally this moves to Redis/Postgres. Buckets are
 * pruned lazily and by an unref'd sweep so memory stays bounded.
 */
export function rateLimit(options: RateLimitOptions): RequestHandler {
  const buckets = new Map<string, Bucket>();
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(key);
    }
  }, options.windowMs);
  sweep.unref?.();

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const key = options.keyFn ? options.keyFn(req) : req.ip || 'unknown';
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + options.windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;

    const remaining = Math.max(0, options.max - bucket.count);
    res.setHeader('RateLimit-Limit', String(options.max));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(Math.ceil((bucket.resetAt - now) / 1000)));

    if (bucket.count > options.max) {
      const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return next(
        new ApiError(
          429,
          'RATE_LIMITED',
          options.message || 'Too many requests. Please wait a bit and try again.',
        ),
      );
    }
    return next();
  };
}

/** IP + route param (e.g. QR token) so one table cannot starve the others. */
export const ipAndParam =
  (param: string) =>
  (req: Request): string =>
    `${req.ip || 'unknown'}:${req.params[param] || ''}`;

/** IP + login email, so password guessing one account is throttled hard. */
export const ipAndEmail = (req: Request): string => {
  const email =
    req.body && typeof req.body.email === 'string' ? req.body.email.toLowerCase() : '';
  return `${req.ip || 'unknown'}:${email}`;
};
