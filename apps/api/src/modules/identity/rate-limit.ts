/**
 * Zero-dependency in-memory auth rate limiter.
 *
 * Design notes:
 * - Failure-count based: only failed attempts count; a success clears the key.
 * - Keys are built by the router as `<scope>:<ip>:<identifier>` plus a
 *   coarser `<scope>-ip:<ip>` bucket, so credential stuffing across many
 *   accounts from one IP is also throttled.
 * - The identifier is whatever the caller submitted (phone / user id), so
 *   behaviour is identical for existing and non-existing accounts and the
 *   429 response does not enumerate accounts.
 * - Single-process only: state is lost on restart and not shared between
 *   replicas. Acceptable for the single-container deployment; move to a
 *   shared store if the API is ever scaled horizontally.
 * - Bounded memory: entries are pruned lazily and the map is capped.
 */

export interface AuthRateLimitRule {
  /** Failures allowed inside the window before locking. */
  maxFailures: number;
  /** Sliding window in which failures are counted. */
  windowMs: number;
  /** Lock duration once maxFailures is reached. */
  lockMs: number;
}

export interface AuthRateLimitRules {
  /** Per IP + login identifier. */
  login: AuthRateLimitRule;
  /** Per IP across all login identifiers (credential stuffing). */
  loginIp: AuthRateLimitRule;
  /** Per IP + account for MFA code verification. */
  mfa: AuthRateLimitRule;
  /** Per IP + account for password change. */
  changePassword: AuthRateLimitRule;
}

export const DEFAULT_AUTH_RATE_LIMIT_RULES: AuthRateLimitRules = {
  login: { maxFailures: 5, windowMs: 15 * 60_000, lockMs: 15 * 60_000 },
  loginIp: { maxFailures: 30, windowMs: 15 * 60_000, lockMs: 15 * 60_000 },
  mfa: { maxFailures: 5, windowMs: 5 * 60_000, lockMs: 15 * 60_000 },
  changePassword: { maxFailures: 5, windowMs: 15 * 60_000, lockMs: 15 * 60_000 },
};

interface Bucket {
  failures: number[];
  lockedUntil: number;
}

const MAX_BUCKETS = 10_000;

export class AuthRateLimiter {
  private readonly buckets = new Map<string, Bucket>();

  constructor(private readonly now: () => number = Date.now) {}

  /** Seconds until the key unlocks, or 0 when attempts are allowed. */
  retryAfterSeconds(key: string): number {
    const bucket = this.buckets.get(key);
    if (!bucket) return 0;

    const remainingMs = bucket.lockedUntil - this.now();
    if (remainingMs <= 0) {
      if (bucket.lockedUntil !== 0) {
        bucket.lockedUntil = 0;
        bucket.failures = [];
      }
      return 0;
    }
    return Math.ceil(remainingMs / 1000);
  }

  recordFailure(key: string, rule: AuthRateLimitRule): void {
    const now = this.now();
    let bucket = this.buckets.get(key);
    if (!bucket) {
      this.prune(now);
      bucket = { failures: [], lockedUntil: 0 };
      this.buckets.set(key, bucket);
    }

    if (bucket.lockedUntil > now) return;

    bucket.failures = bucket.failures.filter((at) => now - at < rule.windowMs);
    bucket.failures.push(now);

    if (bucket.failures.length >= rule.maxFailures) {
      bucket.lockedUntil = now + rule.lockMs;
      bucket.failures = [];
    }
  }

  recordSuccess(key: string): void {
    this.buckets.delete(key);
  }

  private prune(now: number): void {
    if (this.buckets.size < MAX_BUCKETS) return;
    for (const [key, bucket] of this.buckets) {
      const lastFailure = bucket.failures.at(-1) ?? 0;
      if (bucket.lockedUntil <= now && now - lastFailure > 60 * 60_000) {
        this.buckets.delete(key);
      }
    }
    // Hard cap: drop oldest-inserted entries if still oversized (attackers
    // rotating identifiers must not grow memory without bound).
    while (this.buckets.size >= MAX_BUCKETS) {
      const oldest = this.buckets.keys().next().value;
      if (oldest === undefined) break;
      this.buckets.delete(oldest);
    }
  }
}
