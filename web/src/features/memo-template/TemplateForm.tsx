import { MemoTemplate } from '@/shared/memoTemplate';
import { StaffAutocomplete } from './StaffAutocomplete';
import { TableBuilder } from './TableBuilder';
import { useRef } from 'react';
import { Bold, Italic, Strikethrough, Underline } from 'lucide-react';

export type TemplateFields = Omit<Pick<MemoTemplate, 'to' | 'thru' | 'cc' | 'date' | 'office_line' | 'body'>, 'thru' | 'cc'> & { 
  subject: string;
  from_name: string;
  from_staff_no: string;
  from_type: 'name' | 'designation';
  signature_name: string;
  signature_title: string;
  signature_unit: string;
  signature_unit_id: string;
  thru: string[];
  cc: string[];
};

interface UnitOption { id: number; name: string; department_id: number; department_name: string }

/** The editable parts of the template. Department, logos, lines and the university name are fixed. */
export function TemplateForm({ value, onChange, units, unitsLoading, unitsError }: {
  value: TemplateFields;
  onChange: (v: TemplateFields) => void;
  units: UnitOption[];
  unitsLoading: boolean;
  unitsError: string | null;
}) {
  const set = <K extends keyof TemplateFields>(k: K, v: TemplateFields[K]) => onChange({ ...value, [k]: v });
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const insertTable = (tableText: string) => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const currentText = value.body;
    
    // Insert table marker at cursor position
    const newText = currentText.substring(0, start) + tableText + currentText.substring(end);
    set('body', newText);
    
    // Move cursor after inserted table
    setTimeout(() => {
      textarea.focus();
      const newPosition = start + tableText.length;
      textarea.setSelectionRange(newPosition, newPosition);
    }, 0);
  };

  const applyFormat = (marker: string, close = marker) => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const selected = value.body.slice(start, end);
    const formatted = selected
      ? selected.split('\n').map((line) => {
          if (!line || line.startsWith('[TABLE:')) return line;
          return `${marker}${line}${close}`;
        }).join('\n')
      : `${marker}${close}`;
    const nextBody = value.body.slice(0, start) + formatted + value.body.slice(end);
    set('body', nextBody);

    setTimeout(() => {
      textarea.focus();
      const cursor = start + (selected ? formatted.length : marker.length);
      textarea.setSelectionRange(cursor, cursor);
    }, 0);
  };

  return (
    <div className="space-y-4">
      <label className="block text-sm font-bold">Subject
        <input className="field mt-1" value={value.subject} onChange={(e) => set('subject', e.target.value)} maxLength={255} required placeholder="e.g. Request for After-Hours Office Access" /></label>
      
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-bold">From (Name or Designation)
          <select className="field mt-1" value={value.from_type} onChange={(e) => set('from_type', e.target.value as TemplateFields['from_type'])}>
            <option value="name">Individual name</option>
            <option value="designation">Designation</option>
          </select>
        </label>
        <label className="block text-sm font-bold">From (Staff No.)
          <input className="field mt-1 bg-surface-soft" value={value.from_type === 'name' ? value.from_staff_no : ''} readOnly disabled title="Auto-filled from your profile; omitted when printing a designation" /></label>
        <p className="text-xs text-ink-soft sm:col-span-2">Rendered FROM: <b>{value.from_type === 'designation' ? 'Official designation' : value.from_name}</b></p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <StaffAutocomplete
          label="Addressed to (printed on memo)"
          value={value.to}
          onChange={(v) => set('to', v)}
          placeholder="e.g. The Deputy Director, MIS"
          required
        />
        <div>
          <label className="block text-sm font-bold mb-1">Through line (printed on memo, optional)</label>
          <div className="space-y-2">
            {value.thru.map((thruItem, idx) => (
              <div key={idx} className="flex gap-2">
                <StaffAutocomplete
                  label=""
                  value={thruItem}
                  onChange={(v) => {
                    const newThru = [...value.thru];
                    newThru[idx] = v;
                    set('thru', newThru);
                  }}
                  placeholder={idx === 0 ? "e.g. The Head of Department" : "Additional thru"}
                />
                <button
                  type="button"
                  className="btn btn-ghost px-2"
                  onClick={() => {
                    const newThru = value.thru.filter((_, i) => i !== idx);
                    set('thru', newThru);
                  }}
                  title="Remove this thru"
                >
                  ×
                </button>
              </div>
            ))}
            <button
              type="button"
              className="btn btn-ghost text-sm w-full"
              onClick={() => set('thru', [...value.thru, ''])}
            >
              + Add Thru
            </button>
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-bold">Date
          <input className="field mt-1" type="date" value={value.date} onChange={(e) => set('date', e.target.value)} required /></label>
        <label className="block text-sm font-bold">Office line <span className="font-normal text-ink-soft">(optional)</span>
          <input className="field mt-1" value={value.office_line} onChange={(e) => set('office_line', e.target.value)} maxLength={255} placeholder="e.g. Office of the Assistant Director" /></label>
      </div>

      <div>
        <label className="block text-sm font-bold mb-1">CC (optional)</label>
        <div className="space-y-2">
          {value.cc.map((ccItem, idx) => (
            <div key={idx} className="flex gap-2">
              <StaffAutocomplete
                label=""
                value={ccItem}
                onChange={(v) => {
                  const newCc = [...value.cc];
                  newCc[idx] = v;
                  set('cc', newCc);
                }}
                placeholder={idx === 0 ? "e.g. The Registrar" : "Additional CC"}
              />
              <button
                type="button"
                className="btn btn-ghost px-2"
                onClick={() => {
                  const newCc = value.cc.filter((_, i) => i !== idx);
                  set('cc', newCc);
                }}
                title="Remove this CC"
              >
                ×
              </button>
            </div>
          ))}
          <button
            type="button"
            className="btn btn-ghost text-sm w-full"
            onClick={() => set('cc', [...value.cc, ''])}
          >
            + Add CC
          </button>
        </div>
      </div>

      <div>
        <div className="mb-1 flex items-center justify-between">
          <label className="text-sm font-bold">Memo text</label>
          <div className="flex items-center gap-1">
            <button type="button" className="btn btn-ghost px-2" aria-label="Bold" title="Bold" onMouseDown={(e) => e.preventDefault()} onClick={() => applyFormat('**')}><Bold size={16} /></button>
            <button type="button" className="btn btn-ghost px-2" aria-label="Italic" title="Italic" onMouseDown={(e) => e.preventDefault()} onClick={() => applyFormat('*')}><Italic size={16} /></button>
            <button type="button" className="btn btn-ghost px-2" aria-label="Underline" title="Underline" onMouseDown={(e) => e.preventDefault()} onClick={() => applyFormat('__')}><Underline size={16} /></button>
            <button type="button" className="btn btn-ghost px-2" aria-label="Strikethrough" title="Strikethrough" onMouseDown={(e) => e.preventDefault()} onClick={() => applyFormat('~~')}><Strikethrough size={16} /></button>
            <select className="field h-8 w-20 py-0 text-sm" aria-label="Font size" title="Font size (applies to selected text)" value="" onChange={(e) => { if (e.target.value) applyFormat(`{{${e.target.value}|`, '}}'); e.target.value = ''; }}>
              <option value="">Size</option>
              {[8, 9, 10, 11, 12, 14, 16, 18, 20, 24].map((s) => <option key={s} value={s}>{s} pt</option>)}
            </select>
            <TableBuilder onInsert={insertTable} />
          </div>
        </div>
        <textarea 
          ref={textareaRef}
          className="field h-56" 
          value={value.body} 
          onChange={(e) => set('body', e.target.value)} 
          maxLength={20000} 
          placeholder="Write the memo here. Leave a blank line between paragraphs." 
        />
      </div>
      
      <fieldset className="space-y-3 rounded-lg border border-surface-line bg-surface-soft p-4">
        <legend className="px-2 text-sm font-bold">Signature Block</legend>
        <label className="block text-sm font-bold">Name
          <input className="field mt-1" value={value.signature_name} readOnly disabled title="Auto-filled from your profile" /></label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm font-bold">Unit
            <select
              className="field mt-1"
              value={value.signature_unit_id}
              onChange={(e) => {
                const unitId = e.target.value;
                const unit = units.find((item) => item.id === Number(unitId));
                onChange({ ...value, signature_unit_id: unitId, signature_unit: unit?.name ?? '' });
              }}
              disabled={unitsLoading || !!unitsError}
              required
            >
              <option value="">{unitsLoading ? 'Loading units…' : 'Select a unit'}</option>
              {units.map((unit) => <option key={unit.id} value={unit.id}>{unit.name}</option>)}
            </select>
          </label>
        </div>
        {unitsError && <p role="alert" className="text-sm text-red-700">Could not load units: {unitsError}</p>}
      </fieldset>
      
      <p className="text-xs text-ink-soft">Department, logos, the university heading and the dividing lines are filled in automatically.</p>
    </div>
  );
}
