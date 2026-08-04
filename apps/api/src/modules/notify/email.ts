import type {
  ReminderEmailRequest,
  ReminderEmailResult,
  ReminderEmailSender,
} from './types';

export const REMINDER_EMAIL_ENABLED_ENV = 'NOTIFY_EMAIL_ENABLED';

export function isReminderEmailEnabled(
  value: string | undefined = process.env[REMINDER_EMAIL_ENABLED_ENV],
): boolean {
  return value?.trim().toLowerCase() === 'true';
}

export class StubReminderEmailSender implements ReminderEmailSender {
  constructor(readonly enabled = isReminderEmailEnabled()) {}

  async send(request: ReminderEmailRequest): Promise<ReminderEmailResult> {
    return this.enabled
      ? { status: 'stubbed', attempted: request.items.length }
      : { status: 'disabled', attempted: 0 };
  }
}
