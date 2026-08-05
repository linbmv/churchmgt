import { defineStore } from 'pinia';

export const fontSizeLevels = ['standard', 'large', 'extra-large'] as const;
export type FontSizeLevel = (typeof fontSizeLevels)[number];

interface SettingsState {
  fontSize: FontSizeLevel;
}

export const useSettingsStore = defineStore('settings', {
  state: (): SettingsState => ({
    fontSize: 'standard',
  }),
  actions: {
    setFontSize(fontSize: FontSizeLevel) {
      this.fontSize = fontSize;
    },
  },
  persist: {
    key: 'pacams-settings',
    pick: ['fontSize'],
  },
});
