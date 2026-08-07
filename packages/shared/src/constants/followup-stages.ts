export const FOLLOWUP_STAGES = ['new_contact','contacted','attending','baptized','member','inactive'] as const;
export type FollowupStage = typeof FOLLOWUP_STAGES[number];
