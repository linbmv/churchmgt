export interface FamilyGraphStatusMeta {
  key: 'stable' | 'occasional' | 'care';
  label: '稳定' | '偶来' | '需关怀';
  color: string;
  borderColor: string;
}

export const familyGraphStatuses: FamilyGraphStatusMeta[] = [
  { key: 'stable', label: '稳定', color: '#3f8f5f', borderColor: '#246b42' },
  { key: 'occasional', label: '偶来', color: '#d9a227', borderColor: '#9a6a08' },
  { key: 'care', label: '需关怀', color: '#cf4b52', borderColor: '#9d2e35' },
];

const occasionalStatuses = new Set(['occasional', 'irregular', 'sometimes', 'yellow']);
const careStatuses = new Set(['care', 'needs_care', 'inactive', 'absent', 'red']);

export function getFamilyGraphStatus(status: string): FamilyGraphStatusMeta {
  const normalized = status.trim().toLowerCase();
  if (careStatuses.has(normalized)) return familyGraphStatuses[2]!;
  if (occasionalStatuses.has(normalized)) return familyGraphStatuses[1]!;
  return familyGraphStatuses[0]!;
}
