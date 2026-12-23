import crypto from 'crypto';

/**
 * Constant-time string comparison via SHA-256 digests so lengths never leak via timing.
 */
export function timingSafeEqualStrings(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

/**
 * Parses comma-separated ALLOWED_EMAILS env var into a normalized lowercase Set.
 */
export function parseAllowedEmails(raw: string | undefined): Set<string> {
  const result = new Set<string>();
  if (!raw || typeof raw !== 'string') return result;
  for (const part of raw.split(',')) {
    const cleaned = part.trim().replace(/^["']+|["']+$/g, '').toLowerCase();
    if (cleaned) {
      result.add(cleaned);
    }
  }
  return result;
}

/**
 * Returns true if allowedEmails is empty (open with startup warning) OR if the user's verified email is listed.
 */
export function isEmailAllowed(email: string | undefined, allowedEmails: Set<string>): boolean {
  if (allowedEmails.size === 0) return true;
  if (!email || typeof email !== 'string') return false;
  return allowedEmails.has(email.trim().toLowerCase());
}

/**
 * Parses a bounded positive integer from environment configuration.
 */
export function parsePositiveIntEnv(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number
): number {
  const cleaned = (raw || '').trim().replace(/^["']+|["']+$/g, '');
  if (!cleaned) return fallback;
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.max(min, Math.min(max, Math.round(parsed)));
}

/**
 * Returns canonical YYYY-MM-DD calendar key in IST (Asia/Kolkata) for daily quota tracking.
 */
export function getIstDateKey(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

interface RateBucket {
  count: number;
  resetAtMs: number;
}

/**
 * Lightweight bounded in-memory sliding/fixed-window rate limiter with zero external dependencies.
 */
export class InMemoryRateLimiter {
  private readonly buckets = new Map<string, RateBucket>();
  private readonly maxEntries: number;
  private lastPruneAtMs = 0;

  constructor(maxEntries: number = 10_000) {
    this.maxEntries = maxEntries;
  }

  consume(
    key: string,
    maxRequests: number,
    windowMs: number,
    nowMs: number = Date.now()
  ): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
    if (nowMs - this.lastPruneAtMs >= Math.min(windowMs, 30_000) || this.buckets.size > this.maxEntries) {
      this.prune(nowMs);
    }

    const existing = this.buckets.get(key);
    if (!existing || existing.resetAtMs <= nowMs) {
      this.buckets.set(key, { count: 1, resetAtMs: nowMs + windowMs });
      return {
        allowed: true,
        remaining: Math.max(0, maxRequests - 1),
        retryAfterSeconds: Math.ceil(windowMs / 1000),
      };
    }

    if (existing.count >= maxRequests) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAtMs - nowMs) / 1000)),
      };
    }

    existing.count += 1;
    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - existing.count),
      retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAtMs - nowMs) / 1000)),
    };
  }

  private prune(nowMs: number): void {
    this.lastPruneAtMs = nowMs;
    for (const [k, bucket] of this.buckets.entries()) {
      if (bucket.resetAtMs <= nowMs) {
        this.buckets.delete(k);
      }
    }
    if (this.buckets.size > this.maxEntries) {
      const overflow = this.buckets.size - this.maxEntries;
      let removed = 0;
      for (const k of this.buckets.keys()) {
        this.buckets.delete(k);
        removed += 1;
        if (removed >= overflow) break;
      }
    }
  }
}
