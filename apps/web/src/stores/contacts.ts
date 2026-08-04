import type {
  ContactDetailResponseDto,
  ContactListQueryDto,
  ContactRevealField,
  ContactRevealResponseDto,
  CreateContactRequestDto,
  GroupTreeNodeDto,
  UpdateContactRequestDto,
} from '@pacams/shared';
import { defineStore } from 'pinia';

import type { ContactListRecord } from '@/composables/contacts';
import { contactsApi } from '@/composables/contacts';

interface ContactsState {
  items: ContactListRecord[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
  groups: GroupTreeNodeDto[];
  selectedContact: ContactDetailResponseDto | null;
  listLoading: boolean;
  detailLoading: boolean;
  groupsLoading: boolean;
  listRequestId: number;
}

function flattenGroups(groups: readonly GroupTreeNodeDto[]): GroupTreeNodeDto[] {
  return groups.flatMap((group) => [group, ...flattenGroups(group.children)]);
}

export const useContactsStore = defineStore('contacts', {
  state: (): ContactsState => ({
    items: [],
    pagination: {
      page: 1,
      pageSize: 500,
      total: 0,
      totalPages: 0,
    },
    groups: [],
    selectedContact: null,
    listLoading: false,
    detailLoading: false,
    groupsLoading: false,
    listRequestId: 0,
  }),
  getters: {
    flatGroups: (state): GroupTreeNodeDto[] => flattenGroups(state.groups),
  },
  actions: {
    async loadContacts(query: ContactListQueryDto = {}) {
      const requestId = ++this.listRequestId;
      this.listLoading = true;
      try {
        const requestedPageSize = query.pageSize ?? 20;
        const response =
          requestedPageSize > 100
            ? await contactsApi.listAll(query, requestedPageSize)
            : await contactsApi.list(query);
        if (requestId === this.listRequestId) {
          this.items = response.items;
          this.pagination = response.pagination;
        }
        return response;
      } finally {
        if (requestId === this.listRequestId) this.listLoading = false;
      }
    },
    async loadGroups(force = false) {
      if (this.groups.length > 0 && !force) return this.groups;

      this.groupsLoading = true;
      try {
        this.groups = await contactsApi.listGroups();
        return this.groups;
      } finally {
        this.groupsLoading = false;
      }
    },
    async loadContact(id: string) {
      this.detailLoading = true;
      this.selectedContact = null;
      try {
        this.selectedContact = await contactsApi.get(id);
        return this.selectedContact;
      } finally {
        this.detailLoading = false;
      }
    },
    async createContact(input: CreateContactRequestDto) {
      const contact = await contactsApi.create(input);
      this.selectedContact = contact;
      return contact;
    },
    async updateContact(id: string, input: UpdateContactRequestDto) {
      const contact = await contactsApi.update(id, input);
      this.selectedContact = contact;
      return contact;
    },
    async deleteContact(id: string) {
      await contactsApi.remove(id);
      this.items = this.items.filter((contact) => contact.id !== id);
      if (this.selectedContact?.id === id) this.selectedContact = null;
    },
    revealField(id: string, field: ContactRevealField): Promise<ContactRevealResponseDto> {
      return contactsApi.reveal(id, field);
    },
  },
});
