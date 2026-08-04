import type { RestoreTrashItemResponseDto, TrashItemDto, UUID } from '@pacams/shared';

export const TRASH_ENTITIES = ['people', 'visits', 'meetings'] as const;

export type TrashEntity = (typeof TRASH_ENTITIES)[number];

export interface TrashService {
  list(): Promise<TrashItemDto[]>;
  restore(entity: TrashEntity, id: UUID): Promise<RestoreTrashItemResponseDto>;
  purge(entity: TrashEntity, id: UUID): Promise<void>;
}
