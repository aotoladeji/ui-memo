import { FormEvent, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, errorText } from '@/shared/api';
import { useAuth } from '@/features/auth/authStore';
import { useDocumentTitle } from '@/shared/useDocumentTitle';
import { measureFile } from '@/features/memo-viewer/store/loadDocument';
import { MemoTemplate, TemplateConfig, pageDims, paginate, templatePageCount, todayIso } from '@/shared/memoTemplate';
import { TemplateFields, TemplateForm } from '@/features/memo-template/TemplateForm';
import { TemplateSheet } from '@/features/memo-template/TemplateSheet';
import { loadCustomPresets, loadSelectedPreset } from '@/shared/templatePresets';
import { resolveTemplateConfig } from '@/shared/templatePresetConfig';

type Mode = 'template' | 'upload';
interface UnitOption { id: number; name: string; department_id: number; department_name: string }

export default function ComposePage() {
  useDocumentTitle('New memo');
  const nav = useNavigate(); const me = useAuth((s) => s.me)!; const location = useLocation();
  const draftingRequestId = Number(new URLSearchParams(location.search).get('drafting_request_id')) || null;
  // Organization logins (faculty/department) have no personal unit, but must still
  // be able to prepare template memos and choose the signing unit.
  const canTemplate = !!draftingRequestId || !!(me.department_id || me.unit_id || me.is_org_account);
  const [mode, setMode] = useState<Mode>('template');
  const [routing, setRouting] = useState<'internal_unit' | 'peer' | 'global'>('peer'); 
  const [priority, setPriority] = useState('normal');
  const [f, setF] = useState<TemplateFields>({ 
    subject: '', 
    to: '', 
    thru: [],
    cc: [],
    date: todayIso(), 
    office_line: '', 
    body: '',
    from_name: me.name,
    from_staff_no: me.staff_no || '',
    from_type: 'name',
    signature_name: me.name,
    signature_title: '',
    signature_unit: me.unit_name || '',
    signature_unit_id: me.unit_id?.toString() || '',
  });
  const [referenceNumber, setReferenceNumber] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [attachments, setAttachments] = useState<File[]>([]);
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const canGlobal = me.role === 'super_admin' || me.can_send_global_broadcast;
  const { data: units = [], isLoading: unitsLoading, error: unitsError } = useQuery({
    queryKey: ['unit-directory'],
    queryFn: async () => (await api.get<UnitOption[]>('/units')).data,
  });
  const { data: draftingRequest } = useQuery({
    queryKey: ['drafting-request', draftingRequestId],
    queryFn: async () => (await api.get<{ instructions: string | null; title: string | null; principal: { name: string } | null }>(`/drafting-requests/${draftingRequestId}`)).data,
    enabled: !!draftingRequestId,
  });
  const signatureUnit = units.find((unit) => unit.id === Number(f.signature_unit_id));
  const departmentId = signatureUnit?.department_id ?? me.department_id;
  const departmentName = signatureUnit?.department_name || me.department_name || signatureUnit?.name || me.unit_name || me.faculty_name || 'University of Ibadan';
  const [departmentConfig, setDepartmentConfig] = useState<any>(null);
  const selectedPreset = loadSelectedPreset(me.id);
  const customPresets = loadCustomPresets(me.id);
  const selectedCustom = customPresets.find((p) => p.id === selectedPreset.customId);
  // Build base config from effective template, but don't force hide_department_name;
  // let the template config from the server decide whether to show department name.
  // Only add default values for fields not already in the effective config.
  const defaultBaseConfig: TemplateConfig = {
    university_name: 'UNIVERSITY OF IBADAN, IBADAN, NIGERIA',
    header_labels: { from: 'FROM', to: 'TO', thru: 'THRU', date: 'DATE', ref: 'REF', subject: 'SUBJECT' },
    fonts: {
      department_name: { family: 'Times New Roman', size: 16, weight: 'bold', color: '#000000' },
      university_name: { family: 'Times New Roman', size: 11, weight: 'bold', color: '#000000' },
      header_labels: { family: 'Times New Roman', size: 12, weight: 'bold', color: '#000000' },
      body: { family: 'Times New Roman', size: 12, weight: 'normal', color: '#000000' },
    },
    logo_config: { position: 'top-center', size: 50 },
    custom_lines: [],
  };
  // Start with effective template config, falling back to defaults; do NOT force hide_department_name
  const baseDeptConfig = departmentConfig ? { ...departmentConfig } : { ...defaultBaseConfig };
  // Ensure required fields exist if config is empty
  if (!baseDeptConfig.university_name) baseDeptConfig.university_name = 'UNIVERSITY OF IBADAN, IBADAN, NIGERIA';
  if (!baseDeptConfig.logo_config) baseDeptConfig.logo_config = { position: 'top-center', size: 50 };
  const activeTemplateConfig = selectedPreset.mode === 'default' ? baseDeptConfig as any : resolveTemplateConfig(selectedPreset.mode, baseDeptConfig, selectedCustom?.config);
  const signatureUnitId = signatureUnit?.id ?? null;

  // Resolve the configured template for the signing organization. Units inherit
  // their department, which inherits the faculty when not customised itself.
  const templateQuery = useMemo(() => {
    const params = new URLSearchParams();
    if (signatureUnitId) params.set('unit_id', String(signatureUnitId));
    else if (departmentId) params.set('department_id', String(departmentId));
    return params.toString();
  }, [signatureUnitId, departmentId]);

  useEffect(() => {
    let active = true;
    const url = templateQuery ? `/templates/effective?${templateQuery}` : '/templates/effective';

    api.get(url)
      .then((res) => { if (active) setDepartmentConfig(res.data.template_config); })
      .catch(() => { if (active) setDepartmentConfig(null); });
    return () => { active = false; };
  }, [templateQuery]);

  const preview: MemoTemplate = useMemo(() => ({
    v: 1, 
    department_id: departmentId ?? null,
    department_name: departmentName,
    office_line: f.office_line,
    from_name: f.from_name, 
    from_staff_no: f.from_staff_no, 
    from_type: f.from_type,
    to: f.to, 
    thru: f.thru,
    cc: f.cc,
    date: f.date, 
    subject: f.subject, 
    body: f.body,
    signature: { name: f.signature_name, title: f.signature_title, unit: f.signature_unit },
    reference_number: referenceNumber || undefined,
    template_config: activeTemplateConfig,
    template_preset: { mode: selectedPreset.mode, custom_id: selectedPreset.customId, custom_name: selectedCustom?.name },
  }), [f, me, referenceNumber, activeTemplateConfig, selectedPreset.mode, selectedPreset.customId, selectedCustom?.name]);
  const pages = paginate(f.body).length;

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      let id: number;
      if (mode === 'template') {
        const n = templatePageCount(f.body);
        id = (await api.post('/memos', { kind: 'template', subject: f.subject, routing_type: routing, priority, page_count: n, page_dims: pageDims(n),
          ...(draftingRequestId ? { drafting_request_id: draftingRequestId } : {}),
          template: { 
            department_id: departmentId ?? null,
            department_name: departmentName,
            to: f.to, 
            thru: f.thru,
            cc: f.cc,
            date: f.date, 
            office_line: f.office_line, 
            body: f.body,
            from_name: f.from_name,
            from_staff_no: f.from_staff_no,
            from_type: f.from_type,
            signature_name: f.signature_name,
            signature_title: '',
            signature_unit: f.signature_unit,
            signature_unit_id: Number(f.signature_unit_id),
            reference_number: referenceNumber || undefined,
            template_config: activeTemplateConfig,
            template_preset: { mode: selectedPreset.mode, custom_id: selectedPreset.customId, custom_name: selectedCustom?.name },
          } })).data.id;
      } else {
        if (!file) return;
        const allowedTypes = new Set(['application/pdf', 'image/png', 'image/jpeg']);
        if (!allowedTypes.has(file.type)) {
          setErr('Only PDF, PNG, and JPEG files are supported. Word documents (.doc, .docx) must be exported to PDF first.');
          setBusy(false);
          return;
        }
        const m = await measureFile(file);
        const fd = new FormData();
        fd.append('subject', f.subject);
        fd.append('routing_type', routing);
        fd.append('priority', priority);
        fd.append('file', file);
        if (draftingRequestId) fd.append('drafting_request_id', String(draftingRequestId));

        if (m) {
          fd.append('page_count', String(m.pageCount));
          m.dims.forEach((d, i) => {
            fd.append(`page_dims[${i}][w]`, String(d.w));
            fd.append(`page_dims[${i}][h]`, String(d.h));
          });
        }

        id = (await api.post('/memos', fd)).data.id;
      }

      await Promise.all(attachments.map(async (attachment) => {
        const attachmentForm = new FormData();
        attachmentForm.append('document', attachment);
        await api.post(`/memos/${id}/attachments`, attachmentForm);
      }));

      nav(`/memos/${id}`);
    } catch (x) { setErr(errorText(x)); } finally { setBusy(false); }
  };

  return (
    <form onSubmit={submit} className="mx-auto max-w-6xl p-4 sm:p-6">
      <h1 className="mb-4 text-xl font-bold">New memo</h1>
      {draftingRequest && (
        <div className="card mb-4 p-4 text-sm">
          <p className="font-bold">Drafting on behalf of {draftingRequest.principal?.name ?? 'the memo principal'}</p>
          {draftingRequest.title && <p className="mt-1">Assigned title: {draftingRequest.title}</p>}
          {draftingRequest.instructions && <p className="mt-1 whitespace-pre-wrap text-ink-soft">{draftingRequest.instructions}</p>}
          <p className="mt-1 text-xs text-ink-soft">The memo will carry the principal’s name, staff number, signature, unit and department—not yours.</p>
        </div>
      )}
      <div className="mb-5 max-w-xl">
        <label className="block text-sm font-bold">Memo format
          <select className="field mt-1" value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
            <option value="template">Create memo</option>
            <option value="upload">Upload document</option>
          </select>
        </label>
      </div>

      <div className={`grid gap-6 ${mode === 'template' ? 'lg:grid-cols-[minmax(0,1fr)_420px]' : 'max-w-xl'}`}>
        <div className="card space-y-4 p-5">
          {mode === 'template' ? (
            <>
              <label className="block text-sm font-bold">Reference Number
                <input className="field mt-1" value={referenceNumber} onChange={(e) => setReferenceNumber(e.target.value)} maxLength={50} placeholder="e.g. UI/CODE/2024/0001" />
                <span className="text-xs text-ink-soft">Auto-generated, but you can customize it</span>
              </label>
              <TemplateForm
                value={f}
                onChange={setF}
                units={units}
                unitsLoading={unitsLoading}
                unitsError={unitsError ? errorText(unitsError) : null}
              />
            </>
          ) : (
            <>
              <label className="block text-sm font-bold">Subject<input className="field mt-1" value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} required maxLength={255} /></label>
              <label className="block text-sm font-bold">Document (PDF, PNG, or JPG, up to 20 MB)
                <input className="field mt-1" type="file" accept="application/pdf,image/png,image/jpeg,.pdf,.png,.jpg,.jpeg" onChange={(e) => {
                  const chosen = e.target.files?.[0] ?? null;
                  if (chosen && !['application/pdf', 'image/png', 'image/jpeg'].includes(chosen.type)) {
                    setErr('Only PDF, PNG, and JPEG files are supported. Word documents (.doc, .docx) must be exported to PDF first.');
                    setFile(null);
                    e.target.value = '';
                    return;
                  }
                  setErr('');
                  setFile(chosen);
                }} required /></label>
              <p className="text-xs text-ink-soft">Word documents (.doc, .docx) are not supported directly — please export to PDF first.</p>
              <div className="rounded-lg border border-blue-200 bg-blue-50 p-4">
                <div className="flex items-start gap-3">
                  <div className="rounded-full bg-blue-600 px-2 py-1 text-xs font-bold text-white">
                    ✓ EDITABLE
                  </div>
                  <div className="flex-1">
                    <p className="text-sm font-bold text-blue-900">Document will be editable after upload</p>
                    <p className="text-xs text-blue-700 mt-1">You'll be able to annotate, mark up, and add notes directly on the document in the viewer.</p>
                  </div>
                </div>
              </div>
            </>
          )}
          <div>
            <label className="block text-sm font-bold">Attachments <span className="font-normal text-ink-soft">(optional documents)</span>
              <input
                className="field mt-1"
                type="file"
                multiple
                accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
                onChange={(e) => {
                  const chosen = Array.from(e.target.files ?? []);
                  const tooLarge = chosen.find((attachment) => attachment.size > 20 * 1024 * 1024);
                  if (tooLarge) {
                    setErr(`Attachment "${tooLarge.name}" is larger than 20 MB.`);
                    setAttachments(chosen.filter((attachment) => attachment.size <= 20 * 1024 * 1024));
                  } else {
                    setErr('');
                    setAttachments(chosen);
                  }
                }}
              />
            </label>
            {attachments.length > 0 && (
              <ul className="mt-2 space-y-1 text-xs text-ink-soft">
                {attachments.map((attachment) => <li key={`${attachment.name}-${attachment.size}`}>{attachment.name}</li>)}
              </ul>
            )}
            <p className="mt-1 text-xs text-ink-soft">PDF, Word, Excel, PowerPoint, image, text or CSV files; up to 20 MB each.</p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-sm font-bold">Delivery type
              <select className="field mt-1" value={routing} onChange={(e) => setRouting(e.target.value as typeof routing)}>
                <option value="peer">Specific people</option><option value="internal_unit">My unit only</option>
                <option value="global" disabled={!canGlobal}>All staff{canGlobal ? '' : ' (not permitted)'}</option>
              </select></label>
            <label className="block text-sm font-bold">Priority
              <select className="field mt-1" value={priority} onChange={(e) => setPriority(e.target.value)}><option value="normal">Normal</option><option value="urgent">Urgent</option></select></label>
          </div>
          <p className="text-xs text-ink-soft">Choose approvers and final recipients once, when you send the draft.</p>
          {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
          {/* Distribution/CC only available for template memos */}
          {mode === 'template' && (
            <>
              <div className="mt-4">
                <label className="block text-sm font-bold">CC (optional)</label>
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
              <div className="mt-4">
                <label className="block text-sm font-bold">Distribution (optional)</label>
                <p className="text-xs text-ink-soft">Available for template memos only - recipients are active members of the target faculty/unit.</p>
              </div>
            </>
          )}
          <button className="btn btn-primary w-full" disabled={busy || !f.subject.trim() || (mode === 'template' ? !f.to.trim() || (!draftingRequestId && !f.signature_unit) : !file)}>{busy ? 'Creating…' : 'Create draft and annotate'}</button>
        </div>

        {mode === 'template' && (
          <aside aria-label="Memo preview" className="space-y-3">
            <p className="text-sm font-bold">Preview{pages > 1 ? ` (${pages} pages)` : ''}</p>
            {Array.from({ length: pages }, (_, i) => <div key={i} className="overflow-hidden rounded-lg border border-surface-line shadow-sm"><TemplateSheet t={preview} page={i + 1} width={420} /></div>)}
          </aside>
        )}
      </div>
    </form>
  );
}
