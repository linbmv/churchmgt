import { buildApp } from './app';
import { getPort } from './config/env';

const app = buildApp({ logger: true });

try {
  await app.listen({ host: '0.0.0.0', port: getPort() });
} catch (error) {
  app.log.error(error);
  process.exitCode = 1;
}
