import { Role } from '@pacams/shared';
import type { FastifyPluginAsync } from 'fastify';

import { requireRole } from '../../guards';
import { PgDumpBackupService } from './service';
import { BackupUnavailableError, type BackupService, type BackupStatusDto } from './types';

export interface BackupRouterOptions {
  backupService?: BackupService;
}

export const backupRouter: FastifyPluginAsync<BackupRouterOptions> = async (app, options) => {
  const backupService = options.backupService ?? new PgDumpBackupService();

  app.get<{ Reply: BackupStatusDto }>(
    '/status',
    { preHandler: requireRole(Role.SuperAdmin) },
    async (_request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return backupService.status();
    },
  );

  app.get('/download', { preHandler: requireRole(Role.SuperAdmin) }, async (request, reply) => {
    let dump;
    try {
      dump = await backupService.createDump();
    } catch (error) {
      if (error instanceof BackupUnavailableError) {
        return reply
          .status(503)
          .send({ error: 'Service Unavailable', message: error.message, statusCode: 503 });
      }
      throw error;
    }

    request.log.info({ filename: dump.filename }, 'full backup download started');
    reply.header('Cache-Control', 'no-store');
    reply.header('Content-Type', 'application/gzip');
    reply.header('Content-Disposition', `attachment; filename="${dump.filename}"`);
    return reply.send(dump.stream);
  });
};
