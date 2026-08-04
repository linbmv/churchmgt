import { randomUUID } from 'node:crypto';

import {
  AttendanceMethod,
  MEETING_QR_TOKEN_TTL_SECONDS,
  Role,
  type CheckInResponseDto,
  type UUID,
} from '@pacams/shared';
import { eq } from 'drizzle-orm';

import { createDatabase, type Database } from '../../db/client';
import { meetings } from '../../db/schema';
import { DatabaseCheckInService, type CheckInService } from './checkin';
import type { MeetingActor } from './meetings';

export interface QrTokenPayload {
  token_type: 'meeting_qr';
  meeting_id: UUID;
  exp: number;
  jti: string;
}

export interface QrTokenCodec {
  sign(payload: QrTokenPayload): string;
  verify(token: string): unknown;
}

export interface IssuedQrToken {
  token: string;
  expires_at: string;
}

export interface RedeemQrTokenOptions {
  auditIp?: string;
}

export interface QrTokenService {
  issue(actor: MeetingActor, meetingId: UUID): Promise<IssuedQrToken>;
  redeem(
    actor: MeetingActor,
    token: string,
    options?: RedeemQrTokenOptions,
  ): Promise<CheckInResponseDto>;
}

export interface QrMeetingStore {
  getStatus(meetingId: UUID): Promise<string | null>;
}

function qrHttpError(statusCode: number, code: string, message: string): Error {
  return Object.assign(new Error(message), { code, statusCode });
}

function isQrTokenPayload(value: unknown): value is QrTokenPayload {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const payload = value as Record<string, unknown>;
  return (
    payload.token_type === 'meeting_qr' &&
    typeof payload.meeting_id === 'string' &&
    typeof payload.jti === 'string' &&
    payload.jti.length > 0 &&
    typeof payload.exp === 'number' &&
    Number.isInteger(payload.exp)
  );
}

export class DefaultQrTokenService implements QrTokenService {
  constructor(
    private readonly meetingStore: QrMeetingStore,
    private readonly checkInService: CheckInService,
    private readonly codec: QrTokenCodec,
    private readonly now: () => Date = () => new Date(),
    private readonly nonce: () => string = randomUUID,
  ) {}

  async issue(actor: MeetingActor, meetingId: UUID): Promise<IssuedQrToken> {
    if (
      !actor.roles.includes(Role.SuperAdmin) &&
      !actor.roles.includes(Role.Admin) &&
      !actor.roles.includes(Role.GroupLeader)
    ) {
      throw qrHttpError(403, 'QR_TOKEN_FORBIDDEN', 'QR tokens require meeting management access');
    }

    const status = await this.meetingStore.getStatus(meetingId);

    if (!status) {
      throw qrHttpError(404, 'MEETING_NOT_FOUND', 'Meeting not found');
    }

    if (status === 'cancelled') {
      throw qrHttpError(409, 'MEETING_CANCELLED', 'Cancelled meetings cannot issue QR tokens');
    }

    const exp = Math.floor(this.now().getTime() / 1000) + MEETING_QR_TOKEN_TTL_SECONDS;
    const payload: QrTokenPayload = {
      token_type: 'meeting_qr',
      meeting_id: meetingId,
      exp,
      jti: this.nonce(),
    };

    return {
      token: this.codec.sign(payload),
      expires_at: new Date(exp * 1000).toISOString(),
    };
  }

  async redeem(
    actor: MeetingActor,
    token: string,
    options: RedeemQrTokenOptions = {},
  ): Promise<CheckInResponseDto> {
    const normalizedToken = token.trim();

    if (!normalizedToken) {
      throw qrHttpError(400, 'INVALID_QR_TOKEN', 'QR token is required');
    }

    let verified: unknown;

    try {
      verified = this.codec.verify(normalizedToken);
    } catch {
      throw qrHttpError(401, 'INVALID_QR_TOKEN', 'QR token is invalid');
    }

    if (!isQrTokenPayload(verified)) {
      throw qrHttpError(401, 'INVALID_QR_TOKEN', 'QR token payload is invalid');
    }

    if (Math.floor(this.now().getTime() / 1000) >= verified.exp) {
      throw qrHttpError(401, 'QR_TOKEN_EXPIRED', 'QR token has expired');
    }

    return this.checkInService.checkIn(
      actor,
      verified.meeting_id,
      {
        person_id: actor.personId,
        method: AttendanceMethod.Qr,
        idempotency_key: `qr:${verified.jti}`,
      },
      {
        ...(options.auditIp ? { auditIp: options.auditIp } : {}),
        rejectIdempotencyReplay: true,
      },
    );
  }
}

export class DatabaseQrMeetingStore implements QrMeetingStore {
  constructor(private readonly db: Database) {}

  async getStatus(meetingId: UUID): Promise<string | null> {
    const [meeting] = await this.db
      .select({ status: meetings.status })
      .from(meetings)
      .where(eq(meetings.id, meetingId))
      .limit(1);
    return meeting?.status ?? null;
  }
}

export class DatabaseQrTokenService extends DefaultQrTokenService {
  constructor(
    db: Database,
    codec: QrTokenCodec,
    now: () => Date = () => new Date(),
    nonce: () => string = randomUUID,
  ) {
    super(new DatabaseQrMeetingStore(db), new DatabaseCheckInService(db, now), codec, now, nonce);
  }
}

export class LazyDatabaseQrTokenService implements QrTokenService {
  private connection: ReturnType<typeof createDatabase> | null = null;
  private service: DatabaseQrTokenService | null = null;

  constructor(private readonly codec: QrTokenCodec) {}

  issue(actor: MeetingActor, meetingId: UUID): Promise<IssuedQrToken> {
    return this.getService().issue(actor, meetingId);
  }

  redeem(
    actor: MeetingActor,
    token: string,
    options?: RedeemQrTokenOptions,
  ): Promise<CheckInResponseDto> {
    return this.getService().redeem(actor, token, options);
  }

  async close(): Promise<void> {
    await this.connection?.close();
    this.connection = null;
    this.service = null;
  }

  private getService(): DatabaseQrTokenService {
    if (!this.service) {
      this.connection = createDatabase();
      this.service = new DatabaseQrTokenService(this.connection.db, this.codec);
    }

    return this.service;
  }
}
