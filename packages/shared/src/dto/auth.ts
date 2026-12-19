import type { Role } from '../constants';
import type { UUID } from '../types';

export interface LoginRequestDto {
  phone: string;
  password: string;
}

export interface AuthUserDto {
  id: UUID;
  personId: UUID;
  displayName: string;
  roles: Role[];
}

export interface LoginResponseDto {
  accessToken: string;
  /** Access token lifetime in seconds; no refresh token is issued. */
  expiresIn: number;
  user: AuthUserDto;
}
