import { useState, useEffect } from 'react';
import { api, errorText } from '@/shared/api';
import { TemplateSheet } from '@/features/memo-template/TemplateSheet';
import { MemoTemplate, todayIso } from '@/shared/memoTemplate';

interface FontConfig {
  family: string;
  size: number;
  weight: 'normal' | 'bold';
  color: string;
}

interface TemplateConfig {
  university_name: string;
  header_labels: {
    from: string;
    to: string;
    thru: string;
    date: string;
    ref: string;
    subject: string;
  };
  fonts: {
    department_name: FontConfig;
    university_name: FontConfig;
    header_labels: FontConfig;
    body: FontConfig;
  };
  logo_config: {
    position: 'top-left' | 'top-center' | 'top-right' | 'bottom-left' | 'bottom-right' | 'none';
    size: number;
  };
  additional_logo_config?: {
    position: 'top-left' | 'top-center' | 'top-right' | 'bottom-left' | 'bottom-right' | 'none';
    size: number;
    use_department_logo?: boolean;
  };
  custom_lines: Array<{
    text: string;
    position: 'before_heading' | 'after_heading';
    font_family: string;
    font_size: number;
    font_weight: 'normal' | 'bold';
    font_color: string;
  }>;
}

const FONT_FAMILIES = [
  'Times New Roman',
  'Arial',
  'Calibri',
  'Georgia',
  'Verdana',
  'Tahoma',
];

const LOGO_POSITIONS = [
  { value: 'top-left', label: 'Top Left' },
  { value: 'top-center', label: 'Top Center' },
  { value: 'top-right', label: 'Top Right' },
  { value: 'bottom-left', label: 'Bottom Left' },
  { value: 'bottom-right', label: 'Bottom Right' },
  { value: 'none', label: 'No Logo' },
] as const;

const TEMPLATE_COLLECTIONS = {
  faculty: 'faculties',
  department: 'departments',
  unit: 'units',
} as const;

export type TemplateScopeType = keyof typeof TEMPLATE_COLLECTIONS;

export function TemplateEditor({
  scopeType,
  scopeId,
  name,
  departmentId,
}: {
  scopeType: TemplateScopeType;
  scopeId: number;
  name: string;
  departmentId: number | null;
}) {
  const [config, setConfig] = useState<TemplateConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    loadTemplate();
  }, [scopeType, scopeId]);

  const loadTemplate = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get(`/admin/${TEMPLATE_COLLECTIONS[scopeType]}/${scopeId}/template`);
      setConfig(res.data.template_config);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  };

  const saveTemplate = async () => {
    if (!config) return;
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      await api.put(`/admin/${TEMPLATE_COLLECTIONS[scopeType]}/${scopeId}/template`, config);
      setSuccess('Template saved successfully');
      setTimeout(() => setSuccess(''), 3000);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSaving(false);
    }
  };

  const updateConfig = <K extends keyof TemplateConfig>(key: K, value: TemplateConfig[K]) => {
    if (!config) return;
    setConfig({ ...config, [key]: value });
  };

  const updateFont = (category: keyof TemplateConfig['fonts'], field: keyof FontConfig, value: string | number) => {
    if (!config) return;
    setConfig({
      ...config,
      fonts: {
        ...config.fonts,
        [category]: {
          ...config.fonts[category],
          [field]: value,
        },
      },
    });
  };

  const addCustomLine = () => {
    if (!config) return;
    setConfig({
      ...config,
      custom_lines: [
        ...config.custom_lines,
        {
          text: '',
          position: 'after_heading',
          font_family: 'Times New Roman',
          font_size: 11,
          font_weight: 'normal',
          font_color: '#000000',
        },
      ],
    });
  };

  const updateCustomLine = (index: number, field: string, value: string | number) => {
    if (!config) return;
    const newLines = [...config.custom_lines];
    newLines[index] = { ...newLines[index], [field]: value };
    setConfig({ ...config, custom_lines: newLines });
  };

  const removeCustomLine = (index: number) => {
    if (!config) return;
    setConfig({
      ...config,
      custom_lines: config.custom_lines.filter((_, i) => i !== index),
    });
  };

  // Create preview template
  const previewTemplate: MemoTemplate | null = config
    ? {
        v: 1,
        department_id: departmentId ?? (scopeType === 'department' ? scopeId : null),
        department_name: name,
        office_line: '',
        from_name: 'Preview User',
        from_staff_no: '12345',
        to: 'The Registrar',
        thru: ['The Head of Department'],
        cc: ['The Bursar'],
        date: todayIso(),
        subject: 'Sample Memo Subject',
        body: 'This is a preview of your customized memo template. The layout, fonts, and styling you configure will be applied to all memos sent from this department.\n\nYou can customize the university name, header labels, fonts, logo position, and add custom lines to match your department\'s requirements.',
        signature: { name: 'Preview User', title: '', unit: 'Sample Unit' },
        reference_number: 'UI/SAMPLE/2024/0001',
        template_config: config as any,
      }
    : null;

  if (loading) {
    return <div className="p-8 text-center text-ink-soft">Loading template...</div>;
  }

  if (!config) {
    return <div className="p-8 text-center text-red-700">Failed to load template configuration</div>;
  }

  return (
    <div className="mx-auto max-w-7xl p-4 sm:p-6">
      <h1 className="mb-2 text-2xl font-bold">Template Editor - {name}</h1>
      <p className="mb-6 text-sm text-ink-soft">
        This {scopeType} template is used by new memos created within it unless a more specific
        department or unit template is set.
      </p>

      <div className="grid gap-6 lg:grid-cols-[1fr_480px]">
        {/* Configuration Panel */}
        <div className="space-y-6">
          {/* University Name */}
          <div className="card p-5">
            <h2 className="mb-4 text-lg font-bold">University Name</h2>
            <label className="block text-sm font-bold">
              Text
              <input
                className="field mt-1"
                value={config.university_name}
                onChange={(e) => updateConfig('university_name', e.target.value)}
                maxLength={255}
              />
            </label>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="block text-sm font-bold">
                Font Family
                <select
                  className="field mt-1"
                  value={config.fonts.university_name.family}
                  onChange={(e) => updateFont('university_name', 'family', e.target.value)}
                >
                  {FONT_FAMILIES.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm font-bold">
                Font Size
                <input
                  className="field mt-1"
                  type="number"
                  min="8"
                  max="24"
                  value={config.fonts.university_name.size}
                  onChange={(e) => updateFont('university_name', 'size', parseInt(e.target.value))}
                />
              </label>
              <label className="block text-sm font-bold">
                Font Weight
                <select
                  className="field mt-1"
                  value={config.fonts.university_name.weight}
                  onChange={(e) => updateFont('university_name', 'weight', e.target.value as 'normal' | 'bold')}
                >
                  <option value="normal">Normal</option>
                  <option value="bold">Bold</option>
                </select>
              </label>
              <label className="block text-sm font-bold">
                Font Color
                <input
                  className="field mt-1"
                  type="color"
                  value={config.fonts.university_name.color}
                  onChange={(e) => updateFont('university_name', 'color', e.target.value)}
                />
              </label>
            </div>
          </div>

          {/* Department Name Font */}
          <div className="card p-5">
            <h2 className="mb-4 text-lg font-bold">Department Name Font</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm font-bold">
                Font Family
                <select
                  className="field mt-1"
                  value={config.fonts.department_name.family}
                  onChange={(e) => updateFont('department_name', 'family', e.target.value)}
                >
                  {FONT_FAMILIES.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm font-bold">
                Font Size
                <input
                  className="field mt-1"
                  type="number"
                  min="8"
                  max="32"
                  value={config.fonts.department_name.size}
                  onChange={(e) => updateFont('department_name', 'size', parseInt(e.target.value))}
                />
              </label>
              <label className="block text-sm font-bold">
                Font Weight
                <select
                  className="field mt-1"
                  value={config.fonts.department_name.weight}
                  onChange={(e) => updateFont('department_name', 'weight', e.target.value as 'normal' | 'bold')}
                >
                  <option value="normal">Normal</option>
                  <option value="bold">Bold</option>
                </select>
              </label>
              <label className="block text-sm font-bold">
                Font Color
                <input
                  className="field mt-1"
                  type="color"
                  value={config.fonts.department_name.color}
                  onChange={(e) => updateFont('department_name', 'color', e.target.value)}
                />
              </label>
            </div>
          </div>

          {/* Header Labels */}
          <div className="card p-5">
            <h2 className="mb-4 text-lg font-bold">Header Labels</h2>
            <div className="mb-4 grid gap-3 sm:grid-cols-3">
              {Object.entries(config.header_labels).map(([key, value]) => (
                <label key={key} className="block text-sm font-bold">
                  {key.toUpperCase()}
                  <input
                    className="field mt-1"
                    value={value}
                    onChange={(e) =>
                      updateConfig('header_labels', { ...config.header_labels, [key]: e.target.value })
                    }
                    maxLength={50}
                  />
                </label>
              ))}
            </div>
            <h3 className="mb-2 text-sm font-bold">Label Font</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm font-bold">
                Font Family
                <select
                  className="field mt-1"
                  value={config.fonts.header_labels.family}
                  onChange={(e) => updateFont('header_labels', 'family', e.target.value)}
                >
                  {FONT_FAMILIES.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm font-bold">
                Font Size
                <input
                  className="field mt-1"
                  type="number"
                  min="8"
                  max="20"
                  value={config.fonts.header_labels.size}
                  onChange={(e) => updateFont('header_labels', 'size', parseInt(e.target.value))}
                />
              </label>
              <label className="block text-sm font-bold">
                Font Weight
                <select
                  className="field mt-1"
                  value={config.fonts.header_labels.weight}
                  onChange={(e) => updateFont('header_labels', 'weight', e.target.value as 'normal' | 'bold')}
                >
                  <option value="normal">Normal</option>
                  <option value="bold">Bold</option>
                </select>
              </label>
              <label className="block text-sm font-bold">
                Font Color
                <input
                  className="field mt-1"
                  type="color"
                  value={config.fonts.header_labels.color}
                  onChange={(e) => updateFont('header_labels', 'color', e.target.value)}
                />
              </label>
            </div>
          </div>

          {/* Body Font */}
          <div className="card p-5">
            <h2 className="mb-4 text-lg font-bold">Body Text Font</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm font-bold">
                Font Family
                <select
                  className="field mt-1"
                  value={config.fonts.body.family}
                  onChange={(e) => updateFont('body', 'family', e.target.value)}
                >
                  {FONT_FAMILIES.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm font-bold">
                Font Size
                <input
                  className="field mt-1"
                  type="number"
                  min="8"
                  max="20"
                  value={config.fonts.body.size}
                  onChange={(e) => updateFont('body', 'size', parseInt(e.target.value))}
                />
              </label>
              <label className="block text-sm font-bold">
                Font Weight
                <select
                  className="field mt-1"
                  value={config.fonts.body.weight}
                  onChange={(e) => updateFont('body', 'weight', e.target.value as 'normal' | 'bold')}
                >
                  <option value="normal">Normal</option>
                  <option value="bold">Bold</option>
                </select>
              </label>
              <label className="block text-sm font-bold">
                Font Color
                <input
                  className="field mt-1"
                  type="color"
                  value={config.fonts.body.color}
                  onChange={(e) => updateFont('body', 'color', e.target.value)}
                />
              </label>
            </div>
          </div>

          {/* Logo Configuration */}
          <div className="card p-5">
            <h2 className="mb-4 text-lg font-bold">Logo Configuration</h2>
            <p className="mb-4 text-sm text-ink-soft">
              Position the university crest and department logo independently.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm font-bold">
                University crest position
                <select
                  className="field mt-1"
                  value={config.logo_config.position}
                  onChange={(e) =>
                    updateConfig('logo_config', { ...config.logo_config, position: e.target.value as any })
                  }
                >
                  {LOGO_POSITIONS.map((pos) => (
                    <option key={pos.value} value={pos.value}>
                      {pos.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm font-bold">
                University crest size (px)
                <input
                  className="field mt-1"
                  type="number"
                  min="30"
                  max="100"
                  value={config.logo_config.size}
                  onChange={(e) =>
                    updateConfig('logo_config', { ...config.logo_config, size: parseInt(e.target.value) })
                  }
                />
              </label>
              <label className="block text-sm font-bold">
                Department logo position
                <select
                  className="field mt-1"
                  value={config.additional_logo_config?.position ?? 'none'}
                  onChange={(e) => updateConfig('additional_logo_config', {
                    ...config.additional_logo_config,
                    position: e.target.value as any,
                    size: config.additional_logo_config?.size ?? 50,
                    use_department_logo: true,
                  })}
                >
                  {LOGO_POSITIONS.map((pos) => (
                    <option key={pos.value} value={pos.value}>
                      {pos.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm font-bold">
                Department logo size (px)
                <input
                  className="field mt-1"
                  type="number"
                  min="30"
                  max="100"
                  disabled={!config.additional_logo_config || config.additional_logo_config.position === 'none'}
                  value={config.additional_logo_config?.size ?? 50}
                  onChange={(e) =>
                    updateConfig('additional_logo_config', {
                      ...config.additional_logo_config,
                      position: config.additional_logo_config?.position ?? 'top-left',
                      size: parseInt(e.target.value),
                      use_department_logo: true,
                    })
                  }
                />
              </label>
            </div>
          </div>

          {/* Custom Lines */}
          <div className="card p-5">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-bold">Custom Lines</h2>
              <button type="button" className="btn btn-secondary text-sm" onClick={addCustomLine}>
                + Add Line
              </button>
            </div>
            {config.custom_lines.length === 0 ? (
              <p className="text-sm text-ink-soft">No custom lines added. Click "Add Line" to add one.</p>
            ) : (
              <div className="space-y-4">
                {config.custom_lines.map((line, idx) => (
                  <div key={idx} className="rounded-lg border border-surface-line bg-surface-soft p-4">
                    <div className="mb-3 flex items-center justify-between">
                      <span className="text-sm font-bold">Line {idx + 1}</span>
                      <button
                        type="button"
                        className="text-sm text-red-600 hover:text-red-800"
                        onClick={() => removeCustomLine(idx)}
                      >
                        Remove
                      </button>
                    </div>
                    <div className="space-y-3">
                      <label className="block text-sm font-bold">
                        Text
                        <input
                          className="field mt-1"
                          value={line.text}
                          onChange={(e) => updateCustomLine(idx, 'text', e.target.value)}
                          maxLength={255}
                        />
                      </label>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className="block text-sm font-bold">
                          Position
                          <select
                            className="field mt-1"
                            value={line.position}
                            onChange={(e) => updateCustomLine(idx, 'position', e.target.value)}
                          >
                            <option value="before_heading">Before Heading</option>
                            <option value="after_heading">After Heading</option>
                          </select>
                        </label>
                        <label className="block text-sm font-bold">
                          Font Family
                          <select
                            className="field mt-1"
                            value={line.font_family}
                            onChange={(e) => updateCustomLine(idx, 'font_family', e.target.value)}
                          >
                            {FONT_FAMILIES.map((f) => (
                              <option key={f} value={f}>
                                {f}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="block text-sm font-bold">
                          Font Size
                          <input
                            className="field mt-1"
                            type="number"
                            min="8"
                            max="24"
                            value={line.font_size}
                            onChange={(e) => updateCustomLine(idx, 'font_size', parseInt(e.target.value))}
                          />
                        </label>
                        <label className="block text-sm font-bold">
                          Font Weight
                          <select
                            className="field mt-1"
                            value={line.font_weight}
                            onChange={(e) => updateCustomLine(idx, 'font_weight', e.target.value)}
                          >
                            <option value="normal">Normal</option>
                            <option value="bold">Bold</option>
                          </select>
                        </label>
                        <label className="block text-sm font-bold">
                          Font Color
                          <input
                            className="field mt-1"
                            type="color"
                            value={line.font_color}
                            onChange={(e) => updateCustomLine(idx, 'font_color', e.target.value)}
                          />
                        </label>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Save Button */}
          <div className="card p-5">
            {error && <p className="mb-3 text-sm text-red-700">{error}</p>}
            {success && <p className="mb-3 text-sm text-green-700">{success}</p>}
            <button className="btn btn-primary w-full" onClick={saveTemplate} disabled={saving}>
              {saving ? 'Saving...' : 'Save Template'}
            </button>
          </div>
        </div>

        {/* Preview Panel */}
        <aside className="space-y-3">
          <div className="sticky top-4">
            <p className="mb-3 text-sm font-bold">Live Preview</p>
            {previewTemplate && (
              <div className="overflow-hidden rounded-lg border border-surface-line shadow-lg">
                <TemplateSheet t={previewTemplate} page={1} width={480} />
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
