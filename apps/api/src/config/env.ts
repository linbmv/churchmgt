import 'dotenv/config';

export function requireEnv(name: string): string {
  const value = process.env[name];

  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }

  return value;
}

export function getHost(): string {
  const value = process.env.HOST ?? '0.0.0.0';

  if (!['127.0.0.1', '0.0.0.0', '::1', '::'].includes(value)) {
    throw new Error('HOST must be 127.0.0.1, 0.0.0.0, ::1 or ::');
  }

  return value;
}

/**
 * Access token lifetime. There is no refresh-token flow (the web client ends
 * the session on 401), so the default is one working day (8 hours) instead
 * of 15 minutes. Override with ACCESS_TOKEN_TTL_SECONDS (300..86400).
 */
export function getAccessTokenTtlSeconds(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.ACCESS_TOKEN_TTL_SECONDS;
  if (raw === undefined || raw === '') return 8 * 60 * 60;

  const value = Number(raw);
  if (!Number.isInteger(value) || value < 300 || value > 86_400) {
    throw new Error('ACCESS_TOKEN_TTL_SECONDS must be an integer between 300 and 86400');
  }

  return value;
}

/**
 * Whether to trust X-Forwarded-For for request.ip (used by auth rate
 * limiting and audit logs). Default OFF: a client that can reach the API
 * directly could otherwise spoof its IP and evade rate limits. Enable
 * (TRUST_PROXY=true, exactly one hop) only when the API is reachable
 * exclusively through our own reverse proxies, which append the real
 * client IP. The value is the number of trusted proxy hops between the
 * client and this API: TRUST_PROXY=1 for the compose web/nginx service
 * alone, TRUST_PROXY=2 when Caddy also sits in front of web. 'true' = 1.
 */
export function getTrustProxy(env: NodeJS.ProcessEnv = process.env): number | false {
  const raw = env.TRUST_PROXY;
  if (raw === undefined || raw === '' || raw === 'false') return false;
  if (raw === 'true') return 1;

  const hops = Number(raw);
  if (!Number.isInteger(hops) || hops < 1 || hops > 5) {
    throw new Error('TRUST_PROXY must be false, true, or an integer hop count between 1 and 5');
  }

  return hops;
}

export function getPort(): number {
  const value = Number(process.env.PORT ?? 3000);

  if (!Number.isInteger(value) || value < 1 || value > 65_535) {
    throw new Error('PORT must be an integer between 1 and 65535');
  }

  return value;
}
