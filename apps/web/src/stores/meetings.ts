import type {
  AttendanceMethod,
  GroupTreeNodeDto,
  MeetingDto,
  MeetingListItemDto,
  MeetingListQueryDto,
  MeetingRosterResponseDto,
  UUID,
} from '@pacams/shared';
import { AttendanceStatus } from '@pacams/shared';
import { defineStore } from 'pinia';

import {
  meetingsApi,
  toIsoDate,
  type IssuedMeetingQrToken,
  type QuickRegistrationResponse,
} from '@/composables/meetings';

interface MeetingsState {
  upcoming: MeetingListItemDto[];
  history: MeetingListItemDto[];
  selectedMeeting: MeetingDto | null;
  selectedSummary: MeetingListItemDto | null;
  roster: MeetingRosterResponseDto | null;
  groups: GroupTreeNodeDto[];
  upcomingLoading: boolean;
  historyLoading: boolean;
  detailLoading: boolean;
  rosterLoading: boolean;
  groupsLoading: boolean;
}

function flattenGroups(groups: readonly GroupTreeNodeDto[]): GroupTreeNodeDto[] {
  return groups.flatMap((group) => [group, ...flattenGroups(group.children)]);
}

export const useMeetingsStore = defineStore('meetings', {
  state: (): MeetingsState => ({
    upcoming: [],
    history: [],
    selectedMeeting: null,
    selectedSummary: null,
    roster: null,
    groups: [],
    upcomingLoading: false,
    historyLoading: false,
    detailLoading: false,
    rosterLoading: false,
    groupsLoading: false,
  }),
  getters: {
    flatGroups: (state): GroupTreeNodeDto[] => flattenGroups(state.groups),
  },
  actions: {
    async loadUpcoming() {
      this.upcomingLoading = true;
      try {
        const response = await meetingsApi.list({
          from: toIsoDate(new Date()),
          page: 1,
          pageSize: 100,
        });
        this.upcoming = response.items;
        return response;
      } finally {
        this.upcomingLoading = false;
      }
    },
    async loadHistory(query: MeetingListQueryDto = {}) {
      this.historyLoading = true;
      try {
        const response = await meetingsApi.list({
          ...query,
          to: query.to ?? toIsoDate(new Date()),
          page: 1,
          pageSize: 100,
        });
        this.history = response.items;
        return response;
      } finally {
        this.historyLoading = false;
      }
    },
    async loadMeeting(id: UUID) {
      this.detailLoading = true;
      this.selectedMeeting = null;
      this.selectedSummary = null;
      try {
        const meeting = await meetingsApi.get(id);
        this.selectedMeeting = meeting;
        const existing = [...this.upcoming, ...this.history].find((item) => item.id === id);

        if (existing) {
          this.selectedSummary = existing;
        } else {
          const date = meeting.scheduledAt.slice(0, 10);
          const response = await meetingsApi.list({ from: date, to: date, pageSize: 100 });
          this.selectedSummary = response.items.find((item) => item.id === id) ?? null;
        }

        return meeting;
      } finally {
        this.detailLoading = false;
      }
    },
    async loadRoster(id: UUID) {
      this.rosterLoading = true;
      this.roster = null;
      try {
        this.roster = await meetingsApi.getRoster(id);
        return this.roster;
      } finally {
        this.rosterLoading = false;
      }
    },
    async loadGroups(force = false) {
      if (this.groups.length > 0 && !force) return this.groups;

      this.groupsLoading = true;
      try {
        this.groups = await meetingsApi.listGroups();
        return this.groups;
      } finally {
        this.groupsLoading = false;
      }
    },
    async checkIn(
      meetingId: UUID,
      personId: UUID,
      method: AttendanceMethod,
      idempotencyKey?: string,
    ) {
      const response = await meetingsApi.checkIn(meetingId, personId, method, idempotencyKey);
      const row = this.roster?.rows.find((item) => item.personId === personId);
      const wasPresent = row?.attendanceStatus === AttendanceStatus.Present;

      if (row) {
        row.attendanceId = response.attendance.id;
        row.attendanceStatus = response.attendance.status;
        row.attendanceMethod = response.attendance.method;
        row.checkedInAt = response.attendance.checkedInAt;
        row.recordedBy = response.attendance.recordedBy;
        row.onBehalfOf = response.attendance.onBehalfOf;
      }

      if (!wasPresent && this.selectedSummary?.id === meetingId) {
        this.selectedSummary.presentCount += 1;
      }

      return response;
    },
    issueQrToken(meetingId: UUID): Promise<IssuedMeetingQrToken> {
      return meetingsApi.issueQrToken(meetingId);
    },
    redeemQrToken(token: string) {
      return meetingsApi.redeemQrToken(token);
    },
    async quickRegister(meetingId: UUID, names: string[]): Promise<QuickRegistrationResponse> {
      const result = await meetingsApi.quickRegister(meetingId, names);
      if (this.roster?.meeting.id === meetingId && result.created.length > 0) {
        await this.loadRoster(meetingId);
      }
      return result;
    },
  },
});
