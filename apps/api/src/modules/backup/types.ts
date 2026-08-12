import type { Readable } from 'node:stream';

export interface BackupArchiveDto {
  kind: 'daily' | 'monthly';
  modifiedAt: string;
  name: string;
  sizeBytes: number;
}

export interface BackupStatusDto {
  archives: BackupArchiveDto[];
  /** False when the scheduled-backup directory is not mounted into this container. */
  archiveDirAvailable: boolean;
}

export interface BackupDump {
  filename: string;
  stream: Readable;
}

/** Thrown when pg_dump is not available in the runtime environment. */
export class BackupUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackupUnavailableError';
  }
}

export interface BackupService {
  createDump(): Promise<BackupDump>;
  status(): Promise<BackupStatusDto>;
}
