import { buildApp } from './app';
import { getHost, getPort } from './config/env';
import { contactsBackendFromEnv } from './modules/contacts/rust-adapter-config';

const host = getHost();
const port = getPort();
const app = buildApp({ logger: true, contactsBackend: contactsBackendFromEnv(process.env) });
let shutdownRequested = false;
let listenPromise: Promise<string> | undefined;
let closePromise: Promise<void> | undefined;

function closeApp(): Promise<void> {
  shutdownRequested = true;
  closePromise ??= (async () => {
    // An in-progress listen must settle before closing its server and pools.
    try {
      await listenPromise;
    } catch {
      // The startup catch reports this failure; resource cleanup must still run.
    }
    await app.close();
  })();
  return closePromise;
}

function reportCloseFailure(): void {
  process.exitCode = 1;
  app.log.error('API shutdown failed');
}

function handleShutdown(): void {
  if (shutdownRequested) return;
  // The reviewed outer unit owns the deadline and any forced process-group cleanup.
  void closeApp().catch(reportCloseFailure);
}

process.on('SIGTERM', handleShutdown);
process.on('SIGINT', handleShutdown);

try {
  await app.ready();
  if (!shutdownRequested) {
    listenPromise = app.listen({ host, port });
    await listenPromise;
  }
} catch (error) {
  process.exitCode = 1;
  app.log.error(error);
  await closeApp().catch(reportCloseFailure);
}
