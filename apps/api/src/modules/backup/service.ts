import { spawn } from 'node:child_process';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { createGzip } from 'node:zlib';

import { requireEnv } from '../../config/env';
import {
  BackupUnavailableError,
  type BackupArchiveDto,
  type BackupDump,
  type BackupService,
  type BackupStatusDto,
} from './types';

function timestampSlug(now = new Date()): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  return (
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  );
}

async function listArchiveDir(
  dir: string,
  kind: BackupArchiveDto['kind'],
): Promise<BackupArchiveDto[]> {
  let names: string[];
  try {
    names = await readdir(dir);
  } catch {
    return [];
  }

  const archives: BackupArchiveDto[] = [];
  for (const name of names) {
    if (!name.endsWith('.enc')) continue;
    try {
      const info = await stat(path.join(dir, name));
      archives.push({
        kind,
        modifiedAt: info.mtime.toISOString(),
        name,
        sizeBytes: info.size,
      });
    } catch {
      // File disappeared between readdir and stat (rotation); skip it.
    }
  }
  return archives;
}

export class PgDumpBackupService implements BackupService {
  private readonly archiveDir: string;

  constructor(archiveDir = process.env.BACKUP_DIR ?? '/backups') {
    this.archiveDir = archiveDir;
  }

  async createDump(): Promise<BackupDump> {
    const databaseUrl = requireEnv('DATABASE_URL');
    const child = spawn('pg_dump', ['--no-owner', '--format=plain', databaseUrl], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    // Fail fast (before any response bytes are written) when pg_dump is
    // missing or cannot start; afterwards errors surface as a broken stream.
    await new Promise<void>((resolve, reject) => {
      child.once('spawn', () => resolve());
      child.once('error', (error: NodeJS.ErrnoException) => {
        reject(
          error.code === 'ENOENT'
            ? new BackupUnavailableError('pg_dump is not installed in this environment')
            : error,
        );
      });
    });

    const stderrChunks: Buffer[] = [];
    child.stderr.on('data', (chunk: Buffer) => {
      if (stderrChunks.length < 64) stderrChunks.push(chunk);
    });

    const output = new PassThrough();
    const gzip = createGzip();
    child.stdout.pipe(gzip).pipe(output);

    child.once('close', (code) => {
      if (code !== 0) {
        const detail = Buffer.concat(stderrChunks).toString('utf8').trim();
        gzip.destroy();
        output.destroy(new Error(`pg_dump exited with code ${String(code)}: ${detail}`));
      }
    });
    // Client aborted the download: stop dumping.
    output.once('close', () => {
      if (child.exitCode === null) child.kill('SIGTERM');
    });

    return {
      filename: `pacams-backup-${timestampSlug()}.sql.gz`,
      stream: output,
    };
  }

  async status(): Promise<BackupStatusDto> {
    let archiveDirAvailable = true;
    try {
      await readdir(this.archiveDir);
    } catch {
      archiveDirAvailable = false;
    }

    const [daily, monthly] = await Promise.all([
      listArchiveDir(path.join(this.archiveDir, 'daily'), 'daily'),
      listArchiveDir(path.join(this.archiveDir, 'monthly'), 'monthly'),
    ]);

    const archives = [...daily, ...monthly].sort((a, b) =>
      b.modifiedAt.localeCompare(a.modifiedAt),
    );
    return { archives, archiveDirAvailable };
  }
}
