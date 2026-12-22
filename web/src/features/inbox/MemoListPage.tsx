import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { FilePlus2, Maximize2, SlidersHorizontal, Upload, X } from 'lucide-react';
import { TemplateSheet } from '@/features/memo-template/TemplateSheet';
import { A4, type MemoTemplate } from '@/shared/memoTemplate';
import { api, errorText } from '@/shared/api';
import { useDocumentTitle } from '@/shared/useDocumentTitle';
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useAuth } from '@/features/auth/authStore';
import { loadCustomPresets, loadSelectedPreset, makePresetId, saveCustomPresets, saveSelectedPreset, type CustomTemplatePreset, type TemplatePresetMode } from '@/shared/templatePresets';
import { BLANK_TEMPLATE_CONFIG, resolveTemplateConfig } from '@/shared/templatePresetConfig';
import { useDepartmentLogo } from '@/shared/useDepartmentLogo';
import { UserPicker } from '@/shared/UserPicker';
import type { UserLite } from '@/shared/types';

interface Row { id: number; ref_no: string; subject: string; priority: string; status: string; sent_at?: string | null; received_at?: string | null; unread?: boolean; awaiting_thru_forward?: boolean; contribution_status?: 'edit' | 'review' | null; delivery_report?: { user_id: number; name: string | null; delivered_at: string | null; read_at: string | null }[] | null; template_preset?: { mode?: string; custom_name?: string } | null; preview?: any; author: { name: string; department?: string | null } }
interface PaginationMeta { current_page: number; last_page: number; per_page: number; total: number; from: number | null; to: number | null; timezone?: string }
interface PaginatedMemos { data: Row[]; meta?: PaginationMeta }
export type Box = 'inbox' | 'sent' | 'drafts';

const PER_PAGE = 20;
interface UnitOption { id: number; name: string; department_name: string | null }

const COPY: Record<Box, { title: string; empty: string }> = {
  inbox: { title: 'Inbox', empty: 'No memos for you yet.' },
  sent: { title: 'Sent', empty: 'You have not sent any memos.' },
  drafts: { title: 'Drafts', empty: 'No drafts. Start a new memo.' },
};

type Category = 'all' | 'vc' | 'dvc' | 'dean' | 'hod' | 'units' | 'other';

const CATEGORIES: { value: Category; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'vc', label: "VC's Office" },
  { value: 'dvc', label: "DVC's Office" },
  { value: 'dean', label: "Dean's Office" },
  { value: 'hod', label: "HOD's Office" },
  { value: 'units', label: 'Units' },
  { value: 'other', label: 'Other' },
];

function categorizeRow(row: Row): Category {
  const dept = (row.author.department || '').toLowerCase();
  
  // Exact/preferred category matches first
  const categoryMap: Record<Category, RegExp> = {
    'vc': /vice.chancellor|vc\s+office/i,
    'dvc': /deputy.vice.chancellor|dvc\s+office/i,
    'dean': /dean/i,
    'hod': /head.of.department|hod/i,
    'units': /unit|centre|division/i,
  };
  
  for (const [cat, regex] of Object.entries(categoryMap)) {
    if (regex.test(dept)) return cat;
  }
  
  // Fallback: check for partial keywords
  if (dept.includes('vice-chancellor') || dept.includes('vc office')) return 'vc';
  if (dept.includes('deputy vice-chancellor') || dept.includes('dvc office')) return 'dvc';
  if (dept.includes('dean')) return 'dean';
  if (dept.includes('hod') || dept.includes('head of department')) return 'hod';
  if (dept.includes('unit') || dept.includes('centre') || dept.includes('division')) return 'units';
  
  return 'other';
}

function formatMemoTimestamp(value?: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}



const LOGO_PREVIEW_WIDTH = 520;
const MAX_LOGO_FILE = 1024 * 1024;

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

function getLogoBox(cfg: any) {
  if (!cfg || cfg.position === 'none') return null;
  const w = Number(cfg.size) || 50;
  const h = w * 1.2;
  if (typeof cfg.x === 'number' && typeof cfg.y === 'number') {
    return { x: cfg.x, y: cfg.y, w, h };
  }
  const pos = cfg.position;
  const edge = 56;
  const top = 40;
  if (pos === 'top-left') return { x: edge, y: top, w, h };
  if (pos === 'top-right') return { x: A4.w - edge - w, y: top, w, h };
  if (pos === 'bottom-left') return { x: edge, y: A4.h - edge - h, w, h };
  if (pos === 'bottom-right') return { x: A4.w - edge - w, y: A4.h - edge - h, w, h };
  return { x: (A4.w - w) / 2, y: top, w, h };
}

function loadLogoDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const max = 420;
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) { resolve(String(reader.result)); return; }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/png'));
      };
      img.onerror = () => reject(new Error('Could not read image.'));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(reader.error ?? new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

function DraftFormatPanel() {
  const me = useAuth((s) => s.me)!;
  const deptLogo = useDepartmentLogo(me.department_id ?? null);
  const [mode, setMode] = useState<TemplatePresetMode>(() => loadSelectedPreset(me.id).mode);
  const [customId, setCustomId] = useState<string | undefined>(() => loadSelectedPreset(me.id).customId);
  const [presets, setPresets] = useState<CustomTemplatePreset[]>(() => loadCustomPresets(me.id));
  const [name, setName] = useState('');
  const [draft, setDraft] = useState<MemoTemplate['template_config'] | null>(null);
  const [showEditor, setShowEditor] = useState(false);
  const [dragging, setDragging] = useState<'crest' | 'department' | null>(null);
  const [logoErr, setLogoErr] = useState('');
  const previewRef = useRef<HTMLDivElement | null>(null);
  const dragOffset = useRef({ x: 0, y: 0 });

  useEffect(() => { saveSelectedPreset(me.id, { mode, customId }); }, [me.id, mode, customId]);
  useEffect(() => { saveCustomPresets(me.id, presets); }, [me.id, presets]);

  const selected = presets.find((p) => p.id === customId);
  const activeConfig = resolveTemplateConfig(mode, null, selected?.config);

  const base: MemoTemplate = useMemo(() => ({
    v: 1, department_id: me.department_id ?? null, department_name: me.department_name || me.unit_name || 'Department', office_line: '',
    from_name: me.name, from_staff_no: me.staff_no || '', to: 'Recipient', thru: [], cc: [], date: new Date().toISOString().slice(0,10),
    subject: 'Sample memo', body: 'This preview shows the selected memo format.', signature: { name: me.name, title: '', unit: me.unit_name || '' },
  }), [me]);

  const defaultCfg = { university_name: 'UNIVERSITY OF IBADAN, IBADAN, NIGERIA', hide_department_name: true, header_labels: { from:'FROM',to:'TO',thru:'THRU',date:'DATE',ref:'REF',subject:'SUBJECT' }, fonts: { department_name:{family:'Times New Roman',size:16,weight:'bold',color:'#000000'}, university_name:{family:'Times New Roman',size:11,weight:'bold',color:'#000000'}, header_labels:{family:'Times New Roman',size:12,weight:'bold',color:'#000000'}, body:{family:'Times New Roman',size:12,weight:'normal',color:'#000000'} }, logo_config:{ position:'top-center', size:50, use_department_logo:false }, custom_lines:[] } as any;
  const resolved = mode === 'default' ? defaultCfg : mode === 'blank' ? BLANK_TEMPLATE_CONFIG : (draft ?? selected?.config ?? defaultCfg);
  const preview: MemoTemplate = { ...base, template_config: resolved };
  const editCfg: any = draft ?? selected?.config ?? defaultCfg;
  const legacyAdditional = editCfg.logo_config.logo_url || editCfg.logo_config.use_department_logo
    ? {
        position: editCfg.logo_config.position,
        size: editCfg.logo_config.size,
        x: editCfg.logo_config.x,
        y: editCfg.logo_config.y,
        logo_url: editCfg.logo_config.logo_url,
        use_department_logo: editCfg.logo_config.use_department_logo,
      }
    : null;
  const additionalCfg = editCfg.additional_logo_config ?? legacyAdditional;
  const crestBox = mode === 'custom' ? getLogoBox(editCfg.logo_config) : null;
  const departmentBox = mode === 'custom' ? getLogoBox(additionalCfg) : null;

  const startEdit = (cfg?: any, presetName?: string) => {
    setMode('custom');
    setDraft(JSON.parse(JSON.stringify(cfg ?? defaultCfg)));
    setName(presetName ?? '');
  };

  const savePreset = () => {
    const cfg = draft ?? defaultCfg;
    if (customId && presets.some((p) => p.id === customId)) {
      setPresets(presets.map((p) => p.id === customId ? { ...p, name: name.trim() || p.name, config: cfg } : p));
    } else {
      const preset: CustomTemplatePreset = { id: makePresetId(), name: name.trim() || `Custom ${presets.length + 1}`, config: cfg };
      setPresets([...presets, preset]); setCustomId(preset.id);
    }
    setDraft(null);
  };

  const updateLogo = (patch: Record<string, unknown>) => {
    setDraft({ ...editCfg, logo_config: { ...editCfg.logo_config, ...patch } });
  };

  const updateAdditionalLogo = (patch: Record<string, unknown>) => {
    setDraft({
      ...editCfg,
      additional_logo_config: {
        position: 'top-left',
        size: 50,
        ...additionalCfg,
        ...patch,
      },
    });
  };

  const setLogoSource = (source: 'none' | 'department') => {
    updateAdditionalLogo({
      logo_url: undefined,
      use_department_logo: source === 'department',
      position: source === 'none' ? 'none' : (additionalCfg?.position === 'none' ? 'top-left' : additionalCfg?.position ?? 'top-left'),
    });
  };

  const handleLogoUpload = async (file?: File | null) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) { setLogoErr('Choose an image file.'); return; }
    if (file.size > MAX_LOGO_FILE) { setLogoErr('Logo must be under 1 MB.'); return; }
    setLogoErr('');
    try {
      const url = await loadLogoDataUrl(file);
      const current = additionalCfg?.position;
      updateAdditionalLogo({
        logo_url: url,
        use_department_logo: false,
        position: current === 'none' ? 'top-left' : current ?? 'top-left',
      });
    } catch (e) {
      setLogoErr(e instanceof Error ? e.message : 'Could not load logo.');
    }
  };

  const pagePoint = (e: ReactPointerEvent<HTMLElement>) => {
    const rect = previewRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return { x: (e.clientX - rect.left) * A4.w / rect.width, y: (e.clientY - rect.top) * A4.h / rect.height };
  };

  const startLogoDrag = (e: ReactPointerEvent<HTMLDivElement>, target: 'crest' | 'department') => {
    const box = target === 'crest' ? crestBox : departmentBox;
    if (!box) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = pagePoint(e);
    dragOffset.current = { x: p.x - box.x, y: p.y - box.y };
    setDragging(target);
  };

  const moveLogo = (e: ReactPointerEvent<HTMLDivElement>) => {
    const box = dragging === 'crest' ? crestBox : dragging === 'department' ? departmentBox : null;
    if (!dragging || !box) return;
    const p = pagePoint(e);
    const patch = {
      x: Math.round(clamp(p.x - dragOffset.current.x, 0, A4.w - box.w)),
      y: Math.round(clamp(p.y - dragOffset.current.y, 0, A4.h - box.h)),
    };
    if (dragging === 'crest') updateLogo(patch);
    else updateAdditionalLogo(patch);
  };

  const endLogoDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    setDragging(null);
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch {}
  };

  return (
    <div className="mb-4 card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-bold">Memo format for New memo</p>
          <p className="text-sm text-ink-soft">Default unless changed. Selection is remembered.</p>
        </div>
        <div className="flex gap-2">
          {(['blank','default','custom'] as const).map((m) => (
            <button key={m} type="button" onClick={() => { setMode(m); if (m==='custom') { if (customId && presets.find(p=>p.id===customId)) startEdit(presets.find(p=>p.id===customId)?.config, presets.find(p=>p.id===customId)?.name); else startEdit(defaultCfg,''); } else setDraft(null); }} className={`rounded-lg border px-3 py-2 text-sm font-bold ${mode===m ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-surface-line bg-white'}`}>{m==='blank'?'Blank':m==='default'?'Default':'Customised'}</button>
          ))}
        </div>
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-3">
          {mode === 'custom' && (
            <>
              <div className="flex gap-2">
                <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="Custom preset name" />
                <button type="button" className="btn btn-primary" onClick={savePreset}>Save draft</button>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="text-sm font-bold">Department/Unit header<input className="field mt-1" value={editCfg.department_name ?? ''} onChange={(e)=>setDraft({ ...editCfg, hide_department_name: !e.target.value, department_name: e.target.value })} placeholder="e.g. Computer Science" /></label>
                <label className="text-sm font-bold">Memo heading<input className="field mt-1" value={editCfg.heading_text ?? 'INTERNAL MEMORANDUM'} onChange={(e)=>setDraft({ ...editCfg, heading_text: e.target.value })} /></label>
                <label className="text-sm font-bold">University name<input className="field mt-1" value={editCfg.university_name} onChange={(e)=>setDraft({ ...editCfg, university_name: e.target.value })} /></label>
                <label className="text-sm font-bold">Additional header text<input className="field mt-1" value={editCfg.custom_lines?.[0]?.text ?? ''} onChange={(e)=>{ const lines=[...(editCfg.custom_lines||[])]; lines[0]={ ...(lines[0]||{position:'after_heading',font_family:'Times New Roman',font_size:11,font_weight:'normal',font_color:'#000000'}), text:e.target.value }; setDraft({ ...editCfg, custom_lines: lines.filter(l=>l.text) }); }} placeholder="Optional text under heading" /></label>
                <label className="text-sm font-bold">University crest position<select className="field mt-1" value={editCfg.logo_config.position} onChange={(e)=>setDraft({ ...editCfg, logo_config: { ...editCfg.logo_config, position: e.target.value as any, x: undefined, y: undefined } })}><option value="none">None</option><option value="top-left">Top left</option><option value="top-center">Top center</option><option value="top-right">Top right</option><option value="bottom-left">Bottom left</option><option value="bottom-right">Bottom right</option></select></label>
                <label className="text-sm font-bold">University crest size<input className="field mt-1" type="number" min={30} max={100} value={editCfg.logo_config.size} onChange={(e)=>setDraft({ ...editCfg, logo_config: { ...editCfg.logo_config, size: Number(e.target.value||50) } })} /></label>
                <label className="text-sm font-bold">Department logo position<select className="field mt-1" value={additionalCfg?.position ?? 'none'} onChange={(e)=>updateAdditionalLogo({ position: e.target.value as any, x: undefined, y: undefined, use_department_logo: !!additionalCfg?.logo_url ? false : additionalCfg?.use_department_logo ?? !!deptLogo })}><option value="none">None</option><option value="top-left">Top left</option><option value="top-center">Top center</option><option value="top-right">Top right</option><option value="bottom-left">Bottom left</option><option value="bottom-right">Bottom right</option></select></label>
                <label className="text-sm font-bold">Department logo size<input className="field mt-1" type="number" min={30} max={100} disabled={!additionalCfg || additionalCfg.position === 'none'} value={additionalCfg?.size ?? 50} onChange={(e)=>updateAdditionalLogo({ size: Number(e.target.value||50) })} /></label>
                <label className="text-sm font-bold">Body font size<input className="field mt-1" type="number" value={editCfg.fonts.body.size} onChange={(e)=>setDraft({ ...editCfg, fonts: { ...editCfg.fonts, body: { ...editCfg.fonts.body, size: Number(e.target.value||12) } } })} /></label>
              </div>
              <div className="rounded-lg border border-surface-line bg-surface/40 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold">Department logo</p>
                    <p className="text-xs text-ink-soft">Use the logo uploaded by super admin, or upload one for this preset.</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => setLogoSource('none')} className={`rounded-lg border px-2 py-1 text-xs font-bold ${!additionalCfg || additionalCfg.position === 'none' ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-surface-line bg-white'}`}>None</button>
                    <button type="button" disabled={!me.department_id} onClick={() => setLogoSource('department')} className={`rounded-lg border px-2 py-1 text-xs font-bold disabled:opacity-50 ${additionalCfg?.use_department_logo && additionalCfg.position !== 'none' ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-surface-line bg-white'}`}>Super admin logo</button>
                    <label className="btn btn-ghost cursor-pointer px-2 text-xs"><Upload size={14} /> Upload<input type="file" accept="image/*" className="hidden" onChange={(e) => { void handleLogoUpload(e.target.files?.[0]); e.target.value = ''; }} /></label>
                  </div>
                </div>
                <p className="mt-2 text-xs text-ink-soft">
                  {additionalCfg?.logo_url ? 'Using uploaded logo.' : additionalCfg?.use_department_logo && additionalCfg.position !== 'none' ? (deptLogo ? 'Using super-admin department logo.' : 'No department logo uploaded yet.') : 'Department logo hidden.'}
                </p>
                {logoErr && <p className="mt-1 text-xs text-red-700">{logoErr}</p>}
                <button type="button" className="btn btn-ghost mt-2 px-2 text-xs" onClick={() => setShowEditor(true)} disabled={!crestBox && !departmentBox}><Maximize2 size={14} /> Adjust logos in large preview</button>
              </div>
              <p className="text-xs text-ink-soft">Drag the highlighted logo in the large preview. Click Save draft to save.</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {presets.map((p) => (
                  <div key={p.id} className={`rounded-lg border p-3 ${customId===p.id ? 'border-brand-600 bg-brand-50' : 'border-surface-line bg-white'}`}>
                    <div className="flex items-center justify-between gap-2">
                      <button type="button" className="font-bold text-left" onClick={() => { setMode('custom'); setCustomId(p.id); startEdit(p.config, p.name); }}>{p.name}</button>
                      <button type="button" className="text-xs text-red-700" onClick={() => { const next = presets.filter((x) => x.id !== p.id); setPresets(next); if (customId===p.id) { setCustomId(next[0]?.id); if (!next.length) { setMode('default'); setDraft(null); } else startEdit(next[0].config,next[0].name); } }}>Delete</button>
                    </div>
                    <div className="mt-2 overflow-hidden rounded border border-surface-line"><TemplateSheet t={{ ...base, template_config: p.config }} page={1} width={220} /></div>
                  </div>
                ))}
                {!presets.length && <p className="text-sm text-ink-soft">No customised presets yet. Edit and click Save draft.</p>}
              </div>
            </>
          )}
          {mode !== 'custom' && <p className="text-sm text-ink-soft">New memo will use the <span className="font-bold">{mode}</span> format until changed.</p>}
        </div>
        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-sm font-bold">Preview</p>
            {mode === 'custom' && <button type="button" className="btn btn-ghost px-2 text-xs" onClick={() => setShowEditor(true)} disabled={!crestBox && !departmentBox}><Maximize2 size={14} /> Adjust logos</button>}
          </div>
          <div className="overflow-hidden rounded border border-surface-line"><TemplateSheet t={preview} page={1} width={320} /></div>
        </div>
      </div>
      {showEditor && mode === 'custom' && (
        <div className="fixed inset-0 z-50 overflow-auto bg-black/60 p-4">
          <div className="mx-auto w-max max-w-full rounded-xl bg-white p-4 shadow-xl">
            <div className="mb-3 flex items-start justify-between gap-6">
              <div>
                <p className="font-bold">Logo placement</p>
                <p className="text-xs text-ink-soft">Drag the highlighted logo area to place it. Save draft when done.</p>
              </div>
              <button type="button" className="rounded p-1 hover:bg-surface" onClick={() => { setShowEditor(false); setDragging(null); }} aria-label="Close logo editor"><X size={18} /></button>
            </div>
            <div ref={previewRef} className="relative overflow-hidden border border-surface-line" style={{ width: LOGO_PREVIEW_WIDTH, height: (A4.h / A4.w) * LOGO_PREVIEW_WIDTH }}>
              <TemplateSheet t={preview} page={1} width={LOGO_PREVIEW_WIDTH} />
              {crestBox && (
                <div
                  role="button"
                  aria-label="Drag university crest"
                  title="Drag university crest"
                  onPointerDown={(e) => startLogoDrag(e, 'crest')}
                  onPointerMove={moveLogo}
                  onPointerUp={endLogoDrag}
                  onPointerCancel={endLogoDrag}
                  style={{
                    position: 'absolute',
                    left: `${(crestBox.x / A4.w) * 100}%`,
                    top: `${(crestBox.y / A4.h) * 100}%`,
                    width: `${(crestBox.w / A4.w) * 100}%`,
                    height: `${(crestBox.h / A4.h) * 100}%`,
                    border: '2px dashed #2563eb',
                    background: dragging === 'crest' ? 'rgba(37,99,235,0.12)' : 'transparent',
                    cursor: dragging === 'crest' ? 'grabbing' : 'grab',
                    touchAction: 'none',
                  }}
                />
              )}
              {departmentBox && (
                <div
                  role="button"
                  aria-label="Drag department logo"
                  title="Drag department logo"
                  onPointerDown={(e) => startLogoDrag(e, 'department')}
                  onPointerMove={moveLogo}
                  onPointerUp={endLogoDrag}
                  onPointerCancel={endLogoDrag}
                  style={{
                    position: 'absolute',
                    left: `${(departmentBox.x / A4.w) * 100}%`,
                    top: `${(departmentBox.y / A4.h) * 100}%`,
                    width: `${(departmentBox.w / A4.w) * 100}%`,
                    height: `${(departmentBox.h / A4.h) * 100}%`,
                    border: '2px dashed #16a34a',
                    background: dragging === 'department' ? 'rgba(22,163,74,0.12)' : 'transparent',
                    cursor: dragging === 'department' ? 'grabbing' : 'grab',
                    touchAction: 'none',
                  }}
                />
              )}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-sm font-bold">Crest size <input type="range" min={30} max={100} value={editCfg.logo_config.size} onChange={(e)=>updateLogo({ size: Number(e.target.value) })} /></label>
              <span className="text-sm text-ink-soft">{editCfg.logo_config.size}px</span>
              <label className="flex items-center gap-2 text-sm font-bold">Department size <input type="range" min={30} max={100} disabled={!departmentBox} value={additionalCfg?.size ?? 50} onChange={(e)=>updateAdditionalLogo({ size: Number(e.target.value) })} /></label>
              <span className="text-sm text-ink-soft">{additionalCfg?.size ?? 50}px</span>
              <button type="button" className="btn btn-ghost text-xs" onClick={() => setDraft({
                ...editCfg,
                logo_config: { ...editCfg.logo_config, x: undefined, y: undefined },
                additional_logo_config: additionalCfg
                  ? { ...additionalCfg, x: undefined, y: undefined }
                  : editCfg.additional_logo_config,
              })}>Reset positions</button>
              <button type="button" className="btn btn-primary text-xs" onClick={() => setShowEditor(false)}>Done</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function MemoListPage({ box }: { box: Box }) {
  useDocumentTitle(COPY[box].title);
  const [activeCategory, setActiveCategory] = useState<Category>('all');
  const [page, setPage] = useState(1);
  const [period, setPeriod] = useState('');
  const [date, setDate] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  });
  const [person, setPerson] = useState<UserLite[]>([]);
  const [unitId, setUnitId] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const [counterparty, setCounterparty] = useState<'all' | 'person' | 'unit'>('all');

  useEffect(() => {
    setPage(1);
    setActiveCategory('all');
    setPeriod('');
    setPerson([]);
    setUnitId('');
    setCounterparty('all');
    setFilterOpen(false);
  }, [box]);

  const { data: units = [], error: unitsError } = useQuery({
    queryKey: ['unit-directory'],
    queryFn: async () => (await api.get<UnitOption[]>('/units')).data,
    enabled: box !== 'drafts',
  });
  const { data: res, isLoading, error } = useQuery({
    queryKey: ['memos', box, page, period, date, person[0]?.id, unitId],
    queryFn: async () => (await api.get<PaginatedMemos>('/memos', { params: {
      box, page, per_page: PER_PAGE,
      ...(box !== 'drafts' && period ? { period, date } : {}),
      ...(box !== 'drafts' && person[0] ? { user_id: person[0].id } : {}),
      ...(box !== 'drafts' && unitId ? { unit_id: unitId } : {}),
    } })).data,
    enabled: box === 'drafts' || !period || !!date,
  });

  const data = res?.data;
  const meta = res?.meta;
  const activeFilters = [period && `${period[0].toUpperCase()}${period.slice(1)}: ${date}`, person[0]?.name, unitId && units.find((unit) => String(unit.id) === unitId)?.name].filter(Boolean);
  const clearFilters = () => {
    setPeriod('');
    setPerson([]);
    setUnitId('');
    setCounterparty('all');
    setPage(1);
  };

  const filteredData = data?.filter((m) => {
    if (activeCategory === 'all') return true;
    return categorizeRow(m) === activeCategory;
  });

  return (
    <div className="mx-auto max-w-4xl p-4 sm:p-6">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-xl font-bold">{COPY[box].title}</h1>
        <Link to="/memos/new" className="btn btn-primary"><FilePlus2 size={16} /> New memo</Link>
      </div>
      {box === 'drafts' && <DraftFormatPanel />}
      {box !== 'drafts' && (
        <section className="mb-4 rounded-lg border border-surface-line bg-white" aria-label="Filter memos">
          <div className="flex flex-wrap items-center gap-2 px-3 py-2">
            <button type="button" className="btn btn-ghost" aria-expanded={filterOpen} aria-controls="memo-filters" onClick={() => setFilterOpen((open) => !open)}>
              <SlidersHorizontal size={16} /> Filters{activeFilters.length > 0 && ` (${activeFilters.length})`}
            </button>
            <span role="status" className="text-sm font-bold text-ink-soft" title="Distinct memos across all pages, before category tabs">
              {isLoading ? 'Counting…' : meta ? `${meta.total} ${meta.total === 1 ? 'memo' : 'memos'} total` : ''}
            </span>
            {activeFilters.length > 0 && <>
              <span className="min-w-0 flex-1 truncate text-xs text-ink-soft" aria-label="Active filters">{activeFilters.join(' · ')}</span>
              <button type="button" className="text-xs font-bold text-brand-700 hover:underline" onClick={clearFilters}>Clear</button>
            </>}
          </div>
          {filterOpen && <div id="memo-filters" className="space-y-2 border-t border-surface-line px-3 py-3">
            <div className="flex flex-wrap items-end gap-3">
              <label className="min-w-[8rem] flex-1 text-xs font-bold">Period
                <select className="field mt-1" value={period} onChange={(e) => { setPeriod(e.target.value); setPage(1); }}>
                  <option value="">All time</option><option value="week">Week</option><option value="month">Month</option><option value="year">Year</option>
                </select>
              </label>
              {period && <label className="min-w-[9rem] flex-1 text-xs font-bold">Date in selected period
                <input className="field mt-1" type="date" required value={date} onChange={(e) => { setDate(e.target.value); setPage(1); }} />
              </label>}
              <label className="min-w-[8rem] flex-1 text-xs font-bold">Filter by
                <select className="field mt-1" value={counterparty} onChange={(e) => {
                  const value = e.target.value;
                  if (value !== 'all' && value !== 'person' && value !== 'unit') return;
                  setCounterparty(value);
                  setPerson([]); setUnitId(''); setPage(1);
                }}>
                  <option value="all">{box === 'sent' ? 'All recipients' : 'All senders'}</option>
                  <option value="person">Person</option><option value="unit">Unit</option>
                </select>
              </label>
              {counterparty === 'unit' && <label className="min-w-[10rem] flex-1 text-xs font-bold">{box === 'sent' ? 'Recipient unit' : 'Sender unit'}
                <select className="field mt-1" value={unitId} onChange={(e) => { setUnitId(e.target.value); setPage(1); }}>
                  <option value="">All units</option>
                  {units.map((unit) => <option key={unit.id} value={unit.id}>{unit.name}{unit.department_name ? ` — ${unit.department_name}` : ''}</option>)}
                </select>
              </label>}
              {counterparty === 'person' && <div className="min-w-[12rem] flex-1 text-xs font-bold">
                <span>{box === 'sent' ? 'Recipient' : 'Sender'}</span>
                <UserPicker value={person} single onChange={(people) => { setPerson(people); setPage(1); }} />
              </div>}
            </div>
            {counterparty === 'unit' && unitsError && <p role="alert" className="text-sm text-red-700">Could not load units: {errorText(unitsError)}</p>}
            <p className="text-xs text-ink-soft">Counts are across all pages, before category tabs.{period && meta?.timezone && ` Calendar periods use ${meta.timezone} time; weeks start on Monday.`}</p>
          </div>}
        </section>
      )}
      
      {/* Category Tabs */}
      {box !== 'drafts' && (
        <div className="mb-4 flex flex-wrap gap-2 border-b border-surface-line pb-2">
          {CATEGORIES.map((cat) => (
            <button
              key={cat.value}
              onClick={() => setActiveCategory(cat.value)}
              className={`px-3 py-1.5 text-sm font-medium rounded-md transition-colors ${
                activeCategory === cat.value
                  ? 'bg-brand-600 text-white'
                  : 'bg-surface text-ink-soft hover:bg-surface-raised'
              }`}
            >
              {cat.label}
              {data && cat.value !== 'all' && (
                <span className="ml-1.5 text-xs opacity-75">
                  ({data.filter(m => categorizeRow(m) === cat.value).length})
                </span>
              )}
            </button>
          ))}
        </div>
      )}
      
      {isLoading ? <p className="text-ink-soft">Loading…</p> : error ? <p role="alert" className="text-red-700">{errorText(error)}</p> : filteredData?.length === 0 ? (
        <p className="card p-8 text-center text-ink-soft">{activeCategory === 'all' ? COPY[box].empty : `No memos in this category.`}</p>
      ) : (
        <ul className="space-y-2">
          {filteredData?.map((m) => {
            const timestamp = formatMemoTimestamp(box === 'inbox' ? m.received_at : m.sent_at);
            return (
              <li key={m.id}><Link to={box === 'sent' ? `/memos/${m.id}?view=sent` : `/memos/${m.id}`} className="card flex items-center justify-between gap-4 p-4 hover:border-brand-400">
                <span className="flex min-w-0 items-center gap-3">
                  {box === 'drafts' && m.preview && (
                    <span className="hidden shrink-0 overflow-hidden rounded border border-surface-line sm:block">
                      <TemplateSheet t={{ v:1, department_id: m.preview.department_id ?? null, department_name: m.preview.department_name || '', office_line: m.preview.office_line || '', from_name: m.preview.from_name || '', from_staff_no: m.preview.from_staff_no || '', to: m.preview.to || '', thru: m.preview.thru || [], cc: m.preview.cc || [], date: m.preview.date || '', subject: m.subject, body: m.preview.body || '', signature: m.preview.signature || { name: m.author.name, title: '', unit: '' }, reference_number: m.preview.reference_number, template_config: m.preview.template_config } as MemoTemplate} page={1} width={96} />
                    </span>
                  )}
                  <span className="min-w-0">
                    <span className={`block truncate ${m.unread ? 'font-bold' : ''}`}>{m.unread && <span className="mr-2 inline-block h-2 w-2 rounded-full bg-brand-600 align-middle" aria-label="Unread" />}{m.subject}</span>
                    <span className="text-sm text-ink-soft">{m.author.name} · {m.ref_no}</span>
                    {box !== 'drafts' && timestamp && (
                      <span className="mt-1 block text-xs text-ink-soft">
                        {box === 'inbox' ? 'Received' : 'Sent'}: {timestamp}
                      </span>
                    )}
                    {box === 'sent' && (
                      <span className="mt-1 block text-xs text-ink-soft">
                        {m.delivery_report?.length
                          ? m.delivery_report.map((recipient) => `${recipient.name || 'Unknown user'}: ${recipient.read_at ? 'Read' : recipient.delivered_at ? 'Delivered' : 'Awaiting delivery'}`).join(' · ')
                          : 'Delivery report not yet available'}
                      </span>
                    )}
                    {box === 'drafts' && m.template_preset?.mode && (
                      <span className="mt-1 block text-xs text-ink-soft">Format: {m.template_preset.mode === 'custom' ? (m.template_preset.custom_name || 'Customised') : m.template_preset.mode === 'blank' ? 'Blank' : 'Default'}</span>
                    )}
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  {m.awaiting_thru_forward && <span className="rounded-full bg-orange-500 px-3 py-0.5 text-xs font-bold text-white">Awaiting Your Forward</span>}
                  {m.contribution_status && <span className="rounded-full bg-blue-600 px-3 py-0.5 text-xs font-bold text-white">{m.contribution_status === 'review' ? 'Contribution to review' : 'Editing requested'}</span>}
                  {m.priority === 'urgent' && <span className="rounded-full bg-brand-600 px-3 py-0.5 text-xs font-bold text-white">Urgent</span>}
                </span>
              </Link></li>
            );
          })}
        </ul>
      )}

      {meta && meta.last_page > 1 && (
        <nav aria-label="Memo pagination" className="mt-4 flex items-center justify-between border-t border-surface-line pt-3 text-sm">
          <span className="text-ink-soft">
            Page {meta.current_page} of {meta.last_page} ({meta.total} total)
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              className="btn btn-ghost"
              disabled={meta.current_page <= 1 || isLoading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={meta.current_page >= meta.last_page || isLoading}
              onClick={() => setPage((p) => Math.min(meta.last_page, p + 1))}
            >
              Next
            </button>
          </div>
        </nav>
      )}
    </div>
  );
}
