import fastifyJwt from '@fastify/jwt';
import Fastify, { type FastifyInstance } from 'fastify';

import { requireEnv } from './config/env';
import { createDatabase } from './db/client';
import { auditRouter } from './modules/audit/router';
import { contactsRouter } from './modules/contacts/router';
import { groupsRouter } from './modules/groups/router';
import { identityRouter } from './modules/identity/router';
import { DatabaseIdentityService } from './modules/identity/service';
import type { IdentityService } from './modules/identity/types';
import { meetingsRouter } from './modules/meetings/router';
import { resourcesRouter } from './modules/resources/router';
import { visitsRouter } from './modules/visits/router';

export interface BuildAppOptions {
  databaseUrl?: string;
  identityService?: IdentityService;
  jwtRefreshSecret?: string;
  jwtSecret?: string;
  logger?: boolean;
}

export function buildApp(options: BuildAppOptions = {}): FastifyInstance {
  const app = Fastify({ logger: options.logger ?? false });
  const jwtSecret = options.jwtSecret ?? requireEnv('JWT_SECRET');
  const jwtRefreshSecret = options.jwtRefreshSecret ?? requireEnv('JWT_REFRESH_SECRET');
  const connection = options.identityService
    ? null
    : createDatabase(options.databaseUrl ?? requireEnv('DATABASE_URL'));
  const identityService = options.identityService ?? new DatabaseIdentityService(connection!.db);

  void app.register(fastifyJwt, { secret: jwtSecret });

  if (connection) {
    app.addHook('onClose', async () => connection.close());
  }

  void app.register(identityRouter, {
    prefix: '/auth',
    identityService,
    refreshSecret: jwtRefreshSecret,
  });
  void app.register(contactsRouter, { prefix: '/contacts' });
  void app.register(groupsRouter, { prefix: '/groups' });
  void app.register(meetingsRouter, { prefix: '/meetings' });
  void app.register(visitsRouter, { prefix: '/visits' });
  void app.register(resourcesRouter, { prefix: '/resources' });
  void app.register(auditRouter, { prefix: '/audit' });

  return app;
}
