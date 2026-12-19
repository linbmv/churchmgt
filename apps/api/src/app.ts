import fastifyJwt from '@fastify/jwt';
import Fastify, {
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
  type RouteHandlerMethod,
} from 'fastify';

import { getAccessTokenTtlSeconds, getTrustProxy, requireEnv } from './config/env';
import { createDatabase, type DatabaseConnection, type RlsRequestContext } from './db/client';
import { auditEvents } from './db/schema';
import { auditRouter } from './modules/audit/router';
import { backupRouter } from './modules/backup/router';
import { contactsRouter } from './modules/contacts/router';
import {
  selectContactsService,
  type ClosableContactsService,
  type RustContactsDependencies,
} from './modules/contacts/rust-adapter';
import {
  validateContactsBackendConfig,
  type ContactsBackendConfig,
} from './modules/contacts/rust-adapter-config';
import { LazyDatabaseContactsService } from './modules/contacts/service';
import { familiesRouter } from './modules/families/router';
import { followupRouter } from './modules/followup/router';
import { groupsRouter } from './modules/groups/router';
import { identityRouter } from './modules/identity/router';
import { DatabaseIdentityService } from './modules/identity/service';
import type { AuthAuditRecorder, IdentityService } from './modules/identity/types';
import { contactsImportRouter } from './modules/imports/router';
import { meetingsRouter } from './modules/meetings/router';
import { notifyRouter } from './modules/notify/router';
import { prayerRouter } from './modules/prayer/router';
import { resourcesRouter } from './modules/resources/router';
import { notificationPreferencesRouter, schedulesRouter } from './modules/schedules/router';
import { statsRouter } from './modules/stats/router';
import { trashRouter } from './modules/trash/router';
import { visitsRouter } from './modules/visits/router';

export interface BuildAppOptions {
  contactsBackend?: ContactsBackendConfig;
  contactsService?: ClosableContactsService;
  contactsRustDependencies?: RustContactsDependencies;
  databaseUrl?: string;
  identityService?: IdentityService;
  jwtSecret?: string;
  /** @deprecated Refresh tokens are no longer issued; accepted and ignored. */
  jwtRefreshSecret?: string;
  logger?: boolean;
  /** Defaults to ACCESS_TOKEN_TTL_SECONDS env (8 hours). */
  accessTokenTtlSeconds?: number;
  /** Defaults to TRUST_PROXY env (off). See config/env.ts. */
  trustProxy?: number | false;
  /** Defaults to writing audit_events when a database is configured. */
  recordAuthAudit?: AuthAuditRecorder;
}

function rlsContextFromRequest(request: FastifyRequest): RlsRequestContext {
  const user = request.user?.tokenType === 'access' ? request.user : null;

  return {
    assignments: user?.assignments ?? [],
    authFlow: request.url.startsWith('/auth/'),
    personId: user?.personId ?? null,
    roles: user?.roles ?? [],
    userId: user?.sub ?? null,
  };
}

function registerRlsHandlerWrapper(app: FastifyInstance, connection: DatabaseConnection): void {
  app.addHook('onRoute', (routeOptions) => {
    const handler = routeOptions.handler as RouteHandlerMethod;

    routeOptions.handler = function rlsProtectedHandler(
      request: FastifyRequest,
      reply: FastifyReply,
    ) {
      return connection.withRlsContext(rlsContextFromRequest(request), () =>
        Promise.resolve(handler.call(this, request, reply)),
      );
    };
  });
}

export function buildApp(options: BuildAppOptions = {}): FastifyInstance {
  const contactsBackend = validateContactsBackendConfig(
    options.contactsBackend ?? { mode: 'node' },
  );
  const app = Fastify({
    logger: options.logger ?? false,
    trustProxy: options.trustProxy ?? getTrustProxy(),
  });
  const jwtSecret = options.jwtSecret ?? requireEnv('JWT_SECRET');
  const connection = options.identityService
    ? null
    : createDatabase(options.databaseUrl ?? requireEnv('DATABASE_URL'));
  const identityService = options.identityService ?? new DatabaseIdentityService(connection!.db);
  const recordAuthAudit: AuthAuditRecorder | undefined =
    options.recordAuthAudit ??
    (connection
      ? async (event) => {
          await connection.db.insert(auditEvents).values({
            actorUserId: event.actorUserId,
            action: event.action,
            entity: 'user_account',
            entityId: event.actorUserId,
            ip: event.ip,
          });
        }
      : undefined);

  void app.register(fastifyJwt, { secret: jwtSecret });

  app.get('/health', async () => ({ status: 'ok' }));

  if (connection) {
    registerRlsHandlerWrapper(app, connection);
    app.addHook('onClose', async () => connection.close());
  }

  void app.register(identityRouter, {
    prefix: '/auth',
    identityService,
    accessTokenTtlSeconds: options.accessTokenTtlSeconds ?? getAccessTokenTtlSeconds(),
    recordAuthAudit,
  });
  if (options.contactsService || contactsBackend.mode === 'rust') {
    const contactsService = selectContactsService(
      options.contactsService ?? new LazyDatabaseContactsService(),
      contactsBackend,
      options.contactsRustDependencies,
    );
    // The router only closes services it creates itself. Own the injected path here.
    app.addHook('onClose', async () => contactsService.close?.());
    void app.register(contactsRouter, { prefix: '/contacts', contactsService });
  } else {
    void app.register(contactsRouter, { prefix: '/contacts' });
  }
  void app.register(groupsRouter, { prefix: '/groups' });
  void app.register(meetingsRouter, { prefix: '/meetings' });
  void app.register(visitsRouter, { prefix: '/visits' });
  void app.register(resourcesRouter, { prefix: '/resources' });
  void app.register(auditRouter, { prefix: '/audit' });
  void app.register(backupRouter, { prefix: '/backup' });
  void app.register(familiesRouter);
  void app.register(contactsImportRouter, { prefix: '/contacts' });
  void app.register(notifyRouter, { prefix: '/notify' });
  void app.register(notificationPreferencesRouter, { prefix: '/notify' });
  void app.register(statsRouter, { prefix: '/stats' });
  void app.register(trashRouter, { prefix: '/trash' });
  void app.register(schedulesRouter, { prefix: '/schedules' });
  void app.register(prayerRouter, { prefix: '/prayer' });
  void app.register(followupRouter, { prefix: '/followup' });

  return app;
}
