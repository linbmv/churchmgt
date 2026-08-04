import type { ReminderItemDto, ReminderListResponseDto, Role, UUID } from '@pacams/shared';

export interface NotifyActor {
  userId: UUID;
  personId: UUID;
  roles: readonly Role[];
  assignments: readonly {
    role: Role;
    scopeType: string | null;
    scopeId: UUID | null;
  }[];
}

export interface NotifyService {
  reminders(actor: NotifyActor): Promise<ReminderListResponseDto>;
}

export interface ReminderEmailRequest {
  recipientUserId: UUID;
  items: readonly ReminderItemDto[];
}

export interface ReminderEmailResult {
  status: 'disabled' | 'stubbed';
  attempted: number;
}

export interface ReminderEmailSender {
  readonly enabled: boolean;
  send(request: ReminderEmailRequest): Promise<ReminderEmailResult>;
}
