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
  refreshToken: string;
  expiresIn: number;
  user: AuthUserDto;
}
