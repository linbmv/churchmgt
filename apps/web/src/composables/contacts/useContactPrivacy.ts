import type {
  ContactDetailDto,
  ContactDetailResponseDto,
  ContactListItemDto,
  ContactRevealField,
  ContactRevealResponseDto,
  MaskedContactListItemDto,
} from '@pacams/shared';
import { computed, ref, toValue, watch, type MaybeRefOrGetter } from 'vue';

import { notifySuccess } from '@/utils/feedback';

type ContactWithPhone = ContactListItemDto | MaskedContactListItemDto | ContactDetailResponseDto;

export function hasPrivateContactDetails(
  contact: ContactDetailResponseDto,
): contact is ContactDetailDto {
  return 'phones' in contact;
}

export function getStoredPrimaryPhone(contact: ContactWithPhone | null): string | null {
  if (!contact) return null;
  if ('primaryPhone' in contact) return contact.primaryPhone;
  return contact.maskedPhone;
}

export function isMaskedPhone(phone: string | null): boolean {
  return Boolean(phone?.includes('****'));
}

export function maskPhone(phone: string | null): string | null {
  if (!phone) return null;
  const normalized = phone.replace(/\s+/g, '');
  if (isMaskedPhone(normalized)) return normalized;
  if (normalized.length < 7) return '****';
  return `${normalized.slice(0, 3)}****${normalized.slice(-4)}`;
}

export function getMaskedPrimaryPhone(contact: ContactWithPhone): string | null {
  return maskPhone(getStoredPrimaryPhone(contact));
}

export function useContactPrivacy(
  contact: MaybeRefOrGetter<ContactDetailResponseDto | null>,
  reveal: (field: ContactRevealField) => Promise<ContactRevealResponseDto>,
) {
  const revealedPhone = ref<string | null>(null);
  const hasRevealedPhone = ref(false);
  const revealingPhone = ref(false);

  const storedPhone = computed(() => getStoredPrimaryPhone(toValue(contact)));
  const displayPhone = computed(() => {
    if (hasRevealedPhone.value) return revealedPhone.value;
    return maskPhone(storedPhone.value);
  });
  const dialablePhone = computed(() => {
    if (hasRevealedPhone.value) return revealedPhone.value;
    return isMaskedPhone(storedPhone.value) ? null : storedPhone.value;
  });
  const canRevealPhone = computed(() => Boolean(storedPhone.value) && !hasRevealedPhone.value);

  async function revealPhone(): Promise<string | null> {
    if (hasRevealedPhone.value) return revealedPhone.value;

    revealingPhone.value = true;
    try {
      const response = await reveal('phone');
      revealedPhone.value = response.value;
      hasRevealedPhone.value = true;
      notifySuccess('已记录查看日志');
      return response.value;
    } finally {
      revealingPhone.value = false;
    }
  }

  watch(
    () => toValue(contact)?.id,
    () => {
      revealedPhone.value = null;
      hasRevealedPhone.value = false;
    },
  );

  return {
    canRevealPhone,
    dialablePhone,
    displayPhone,
    hasRevealedPhone,
    revealingPhone,
    revealPhone,
  };
}
