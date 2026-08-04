import { Role } from '@pacams/shared';
import type { FastifyPluginAsync } from 'fastify';

import { requireRole } from '../../guards';
import { notifyActorFromRequest } from './access';
import { LazyDatabaseNotifyService } from './service';
import type { NotifyService } from './types';

export interface NotifyRouterOptions {
  notifyService?: NotifyService;
}

const notificationRoles = [Role.SuperAdmin, Role.Admin, Role.GroupLeader, Role.Member] as const;

export const notifyRouter: FastifyPluginAsync<NotifyRouterOptions> = async (app, options) => {
  const ownedService = options.notifyService ? null : new LazyDatabaseNotifyService();
  const notifyService = options.notifyService ?? ownedService!;

  if (ownedService) {
    app.addHook('onClose', async () => ownedService.close());
  }

  app.get(
    '/reminders',
    { preHandler: requireRole(...notificationRoles) },
    async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return notifyService.reminders(notifyActorFromRequest(request));
    },
  );
};
