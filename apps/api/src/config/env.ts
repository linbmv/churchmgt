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

export function getPort(): number {
  const value = Number(process.env.PORT ?? 3000);

  if (!Number.isInteger(value) || value < 1 || value > 65_535) {
    throw new Error('PORT must be an integer between 1 and 65535');
  }

  return value;
}
