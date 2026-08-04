import type { AuditListResponseDto, AuditQueryDto } from '@pacams/shared';

export interface AuditService {
  list(query: AuditQueryDto): Promise<AuditListResponseDto>;
}
