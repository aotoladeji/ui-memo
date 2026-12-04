import { TemplateConfig, TemplatePresetMode } from '@/shared/templatePresets';

export const BLANK_TEMPLATE_CONFIG: TemplateConfig = {
  blank: true,
  university_name: '',
  header_labels: { from: '', to: '', thru: '', date: '', ref: '', subject: '' },
  fonts: {
    department_name: { family: 'Times New Roman', size: 16, weight: 'bold', color: '#000000' },
    university_name: { family: 'Times New Roman', size: 11, weight: 'bold', color: '#000000' },
    header_labels: { family: 'Times New Roman', size: 12, weight: 'bold', color: '#000000' },
    body: { family: 'Times New Roman', size: 12, weight: 'normal', color: '#000000' },
  },
  logo_config: { position: 'none', size: 50 },
  custom_lines: [],
};

export function resolveTemplateConfig(mode: TemplatePresetMode, departmentConfig?: TemplateConfig | null, customConfig?: TemplateConfig | null): TemplateConfig | undefined {
  if (mode === 'blank') return BLANK_TEMPLATE_CONFIG;
  if (mode === 'custom') return customConfig ?? departmentConfig ?? undefined;
  return departmentConfig ?? undefined;
}
