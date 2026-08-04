import type { AttendanceMethod } from '../constants';
import type { Attendance, UUID } from '../types';

export interface CheckInRequestDto {
  person_id: UUID;
  method: AttendanceMethod;
  idempotency_key: string;
  on_behalf_of?: UUID;
}

export interface CheckInResponseDto {
  attendance: Attendance;
  replayed: boolean;
}
