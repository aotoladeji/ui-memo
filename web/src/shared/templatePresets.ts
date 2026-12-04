import type { TemplateConfig } from '@/shared/memoTemplate';

export type TemplatePresetMode = 'blank' | 'default' | 'custom';
export type { TemplateConfig };

export interface CustomTemplatePreset {
  id: string;
  name: string;
  config: any;
}

const keyFor = (userId: number) => `ui_memo_template_presets_${userId}`;
const selectedKeyFor = (userId: number) => `ui_memo_selected_template_preset_${userId}`;

export function loadCustomPresets(userId: number): CustomTemplatePreset[] {
  try {
    const raw = localStorage.getItem(keyFor(userId));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomPresets(userId: number, presets: CustomTemplatePreset[]) {
  localStorage.setItem(keyFor(userId), JSON.stringify(presets));
}

export function loadSelectedPreset(userId: number): { mode: TemplatePresetMode; customId?: string } {
  try {
    const raw = localStorage.getItem(selectedKeyFor(userId));
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed?.mode === 'blank' || parsed?.mode === 'default' || parsed?.mode === 'custom') return parsed;
  } catch {}
  return { mode: 'default' };
}

export function saveSelectedPreset(userId: number, value: { mode: TemplatePresetMode; customId?: string }) {
  localStorage.setItem(selectedKeyFor(userId), JSON.stringify(value));
}

export function makePresetId() {
  return `preset_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}
