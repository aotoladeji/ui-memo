import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FilePlus2, FileSpreadsheet, FileText, Send, Shield, Upload } from 'lucide-react';
import { api, errorText } from '@/shared/api';
import type { DocumentActivity, DocumentSendMode, ManagedDocument, ManagedDocumentKind, ManagedDocumentSummary, UserLite } from '@/shared/types';
import { UserPicker } from '@/shared/UserPicker';
import { useAuth } from '@/features/auth/authStore';
import { useDocumentTitle } from '@/shared/useDocumentTitle';
import { DocumentRichTextEditor } from './DocumentRichTextEditor';
import { DocumentSheetEditor } from './DocumentSheetEditor';

type SubTab = 'documents' | 'sending' | 'tracking';

const blankSheet = () => JSON.stringify({ rows: Array.from({ length: 10 }, () => Array.from({ length: 6 }, () => '')) });
const blankContent = (kind: ManagedDocumentKind) => kind === 'sheet' ? blankSheet() : '<p></p>';
const formatDate = (value: string | null | undefined) => value ? new Date(value).toLocaleString() : '—';
const safeName = (value: string) => value.replace(/[^A-Za-z0-9._-]+/g, '-') || 'document';

type DocumentDownloadFormat = 'docx' | 'html' | 'xlsx' | 'csv';

async function downloadDocument(document: ManagedDocumentSummary, format: DocumentDownloadFormat): Promise<void> {
  const { data } = await api.get<Blob>(`/documents/${document.id}/download`, { params: { format }, responseType: 'blob' });
  const objectUrl = URL.createObjectURL(data);
  const link = window.document.createElement('a');
  link.href = objectUrl;
  link.download = `${safeName(document.title)}.${format}`;
  window.document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

function DocumentList({ documents, selectedId, onSelect }: { documents: ManagedDocumentSummary[]; selectedId: number | null; onSelect: (id: number) => void }) {
  return (
    <ul className="space-y-2">
      {documents.map((document) => (
        <li key={document.id}>
          <button type="button" onClick={() => onSelect(document.id)} className={`w-full rounded-lg border p-3 text-left ${selectedId === document.id ? 'border-brand-500 bg-brand-50' : 'border-surface-line bg-white hover:border-brand-400'}`}>
            <span className="flex items-center gap-2 font-bold">{document.kind === 'sheet' ? <FileSpreadsheet size={17} /> : <FileText size={17} />}{document.title}</span>
            <span className="mt-1 block text-xs text-ink-soft">
              {document.kind === 'sheet' ? 'Spreadsheet' : 'Word-style document'} · v{document.version} · {document.status === 'sent' ? (document.send_mode === 'editable' ? 'Sent editable' : 'Sent read-only') : 'Draft'}
            </span>
            <span className="mt-1 block text-xs text-ink-soft">Owner: {document.owner_name || 'Unknown'} · Updated {formatDate(document.updated_at)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function DocumentSending({ documents, onSent }: { documents: ManagedDocumentSummary[]; onSent: () => void }) {
  const me = useAuth((s) => s.me)!;
  const [documentId, setDocumentId] = useState<number | null>(null);
  const [recipients, setRecipients] = useState<UserLite[]>([]);
  const [mode, setMode] = useState<DocumentSendMode>('read_only');
  const [message, setMessage] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const selected = documents.find((d) => d.id === documentId) ?? documents[0] ?? null;

  const send = async () => {
    if (!selected || recipients.length === 0) return;
    setBusy(true); setErr(''); setMessage('');
    try {
      await api.post(`/documents/${selected.id}/send`, { recipient_ids: recipients.map((r) => r.id), mode });
      setMessage(`Sent “${selected.title}” as ${mode === 'editable' ? 'editable' : 'read-only'}.`);
      setRecipients([]); onSent();
    } catch (e) { setErr(errorText(e)); } finally { setBusy(false); }
  };

  return (
    <section className="card space-y-4 p-5" aria-label="Document sending">
      <div><h2 className="font-bold">Document sending</h2><p className="mt-1 text-sm text-ink-soft">Send a document to active staff as read-only or editable. Recipients see it in Documents.</p></div>
      <label className="block text-sm font-bold">Document
        <select className="field mt-1" value={selected?.id ?? ''} onChange={(e) => setDocumentId(Number(e.target.value) || null)}>
          {documents.length === 0 && <option value="">No documents available</option>}
          {documents.map((d) => <option key={d.id} value={d.id}>{d.title}{d.status === 'sent' ? ' (already sent)' : ''}</option>)}
        </select>
      </label>
      <div>
        <label className="mb-1 block text-sm font-bold">Recipients</label>
        <UserPicker value={recipients} onChange={setRecipients} excludeIds={[me.id]} placeholder="Select recipients..." />
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-bold">Access</legend>
        <label className="flex items-center gap-2 text-sm"><input type="radio" checked={mode === 'read_only'} onChange={() => setMode('read_only')} /><Shield size={15} /> Read only — view/download, no changes</label>
        <label className="flex items-center gap-2 text-sm"><input type="radio" checked={mode === 'editable'} onChange={() => setMode('editable')} /><FilePenIcon /> Editable — recipients can change; every change is versioned and logged</label>
      </fieldset>
      {message && <p role="status" className="text-sm text-green-700">{message}</p>}
      {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
      <div className="flex justify-end"><button type="button" className="btn btn-primary" disabled={!selected || !recipients.length || busy} onClick={send}><Send size={15} /> {busy ? 'Sending…' : 'Send document'}</button></div>
    </section>
  );
}

function FilePenIcon() { return <FileText size={15} />; }

function ChangeDetails({ activity }: { activity: DocumentActivity }) {
  const meta = activity.meta ?? {};
  const previous = typeof meta.previous_excerpt === 'string' ? meta.previous_excerpt : '';
  const current = typeof meta.new_excerpt === 'string' ? meta.new_excerpt : '';
  return (
    <li className="rounded-lg border border-surface-line p-3 text-sm">
      <div className="flex flex-wrap justify-between gap-2"><p className="font-bold">{activity.summary || activity.action}</p><span className="text-xs text-ink-soft">{formatDate(activity.created_at)}</span></div>
      <p className="mt-1 text-xs text-ink-soft">By {activity.actor_name || 'Unknown'}{typeof meta.version === 'number' ? ` · version ${meta.version}` : ''}</p>
      {(previous || current) && <div className="mt-2 grid gap-2 md:grid-cols-2"><div><p className="text-xs font-bold">Before</p><pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap rounded bg-surface p-2 text-xs">{previous || '—'}</pre></div><div><p className="text-xs font-bold">After</p><pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap rounded bg-surface p-2 text-xs">{current || '—'}</pre></div></div>}
    </li>
  );
}

function DocumentTracking({ documents }: { documents: ManagedDocumentSummary[] }) {
  const [documentId, setDocumentId] = useState<number | null>(null);
  const selected = documents.find((d) => d.id === documentId) ?? documents[0] ?? null;
  const query = useQuery({
    queryKey: ['document-tracking', selected?.id],
    queryFn: async () => (await api.get<import('@/shared/types').DocumentTracking>(`/documents/${selected!.id}/tracking`)).data,
    enabled: !!selected,
  });
  const data = query.data;

  return (
    <section className="space-y-4" aria-label="Document tracking">
      <div className="card p-5">
        <h2 className="font-bold">Document tracking</h2><p className="mt-1 text-sm text-ink-soft">Delivery, reading, versions, who changed what, and when.</p>
        <label className="mt-3 block text-sm font-bold">Document
          <select className="field mt-1" value={selected?.id ?? ''} onChange={(e) => setDocumentId(Number(e.target.value) || null)}>
            {documents.length === 0 && <option value="">No documents</option>}
            {documents.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
          </select>
        </label>
      </div>
      {query.error && <p role="alert" className="text-sm text-red-700">{errorText(query.error)}</p>}
      {query.isLoading && <p className="text-ink-soft">Loading tracking…</p>}
      {data && <>
        <section className="card p-5">
          <h3 className="font-bold">Document status</h3>
          <div className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
            <p><span className="block text-xs text-ink-soft">Sent</span>{formatDate(data.document.sent_at)}</p>
            <p><span className="block text-xs text-ink-soft">Sending mode</span>{data.document.send_mode === 'editable' ? 'Editable' : data.document.send_mode === 'read_only' ? 'Read only' : 'Not sent'}</p>
            <p><span className="block text-xs text-ink-soft">Current version</span>v{data.document.version}</p>
          </div>
        </section>
        <section className="card p-5">
          <h3 className="mb-3 font-bold">Recipients</h3>
          {data.recipients.length === 0 ? <p className="text-sm text-ink-soft">No recipients.</p> : <ul className="space-y-2">{data.recipients.map((r) => <li key={r.id} className="flex flex-wrap justify-between gap-2 rounded-lg border border-surface-line p-3 text-sm"><span><b>{r.name || 'Unknown'}</b>{r.staff_no ? ` · ${r.staff_no}` : ''}</span><span className="text-ink-soft">{r.status === 'read' ? 'Read' : 'Delivered'} · Delivered {formatDate(r.delivered_at)}{r.read_at ? ` · Read ${formatDate(r.read_at)}` : ''}</span></li>)}</ul>}
        </section>
        <section className="card p-5">
          <h3 className="mb-3 font-bold">Change log</h3>
          {data.changes.length === 0 ? <p className="text-sm text-ink-soft">No content changes. Every subsequent edit will create a version and log entry.</p> : <ul className="space-y-2">{data.changes.map((a) => <ChangeDetails key={a.id} activity={a} />)}</ul>}
        </section>
        <section className="card p-5">
          <h3 className="mb-3 font-bold">All activity</h3>
          <ul className="space-y-2">{data.activity.map((a) => <li key={a.id} className="rounded-lg border border-surface-line p-3 text-sm"><p className="font-semibold">{a.action.replace(/_/g, ' ')}</p><p className="text-ink-soft">{a.summary || '—'}</p><p className="mt-1 text-xs text-ink-soft">{a.actor_name || 'System'} · {formatDate(a.created_at)}</p></li>)}</ul>
        </section>
        <section className="card p-5">
          <h3 className="mb-3 font-bold">Version history</h3>
          {data.versions.map((v) => <details key={v.id} className="mb-2 rounded-lg border border-surface-line p-3 text-sm"><summary className="cursor-pointer font-semibold">Version {v.version} · {formatDate(v.created_at)} · {v.changed_by || 'Unknown'}</summary><p className="mt-2 text-xs text-ink-soft">{v.summary}</p>{data.document.kind === 'sheet' ? <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap bg-surface p-2 text-xs">{v.content}</pre> : <div className="document-rich-text mt-3 max-h-64 overflow-auto rounded border border-surface-line p-3" dangerouslySetInnerHTML={{ __html: v.content }} />}</details>)}
        </section>
      </>}
    </section>
  );
}

export default function DocumentsPage() {
  useDocumentTitle('Documents');
  const me = useAuth((s) => s.me)!;
  const qc = useQueryClient();
  const [tab, setTab] = useState<SubTab>('documents');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [createKind, setCreateKind] = useState<ManagedDocumentKind>('word');
  const [uploadKind, setUploadKind] = useState<ManagedDocumentKind>('word');
  const [createOpen, setCreateOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [err, setErr] = useState('');
  const fileRef = useRef<HTMLInputElement | null>(null);

  const listQuery = useQuery({
    queryKey: ['documents'],
    queryFn: async () => (await api.get<ManagedDocumentSummary[]>('/documents')).data,
  });
  const documents = listQuery.data ?? [];
  const visibleDocuments = documents.filter((d) => !search || d.title.toLowerCase().includes(search.toLowerCase()));
  const owned = documents.filter((d) => d.owner_id === me.id || me.role === 'super_admin');

  const selected = selectedId ? documents.find((d) => d.id === selectedId) : null;
  const detailQuery = useQuery({
    queryKey: ['document', selected?.id],
    queryFn: async () => (await api.get<ManagedDocument>(`/documents/${selected!.id}`)).data,
    enabled: !!selected,
  });
  const active = detailQuery.data;
  const canEdit = active?.can_edit ?? false;

  useEffect(() => {
    if (!active) { setTitle(''); setContent(''); return; }
    setTitle(active.title);
    setContent(active.content);
  }, [active?.id, active?.content, active?.title, active?.version]);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['documents'] });
    if (selectedId) void qc.invalidateQueries({ queryKey: ['document', selectedId] });
    if (selectedId) void qc.invalidateQueries({ queryKey: ['document-tracking', selectedId] });
  };

  const createMutation = useMutation({
    mutationFn: async () => (await api.post<ManagedDocument>('/documents', { title: title || 'Untitled document', kind: createKind, content: blankContent(createKind) })).data,
    onSuccess: (document) => { setSelectedId(document.id); setCreateOpen(false); setTitle(document.title); setErr(''); refresh(); },
    onError: (e) => setErr(errorText(e)),
  });
  const uploadMutation = useMutation({
    mutationFn: async (file: File) => {
      const form = new FormData(); form.append('document', file); form.append('kind', uploadKind); form.append('title', file.name.replace(/\.[^.]+$/, ''));
      return (await api.post<ManagedDocument>('/documents/upload', form)).data;
    },
    onSuccess: (document) => { setSelectedId(document.id); setErr(''); refresh(); },
    onError: (e) => setErr(errorText(e)),
  });
  const saveMutation = useMutation({
    mutationFn: async () => api.patch(`/documents/${active!.id}`, { title, content }),
    onSuccess: () => { setErr(''); refresh(); },
    onError: (e) => setErr(errorText(e)),
  });

  const startCreate = () => { setSelectedId(null); setTitle('Untitled document'); setCreateOpen(true); };
  const selectTab = (next: SubTab) => { setTab(next); setErr(''); };

  return (
    <div className="mx-auto max-w-7xl p-4 sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h1 className="text-xl font-bold">Documents</h1><span className="text-xs text-ink-soft">Word-style + spreadsheet · versions + change tracking</span></div>

      <div className="mb-5 flex flex-wrap gap-2 border-b border-surface-line pb-2" role="tablist" aria-label="Document sections">
        {([['documents', 'Documents'], ['sending', 'Document sending'], ['tracking', 'Document tracking']] as const).map(([value, label]) => <button key={value} type="button" role="tab" aria-selected={tab === value} className={`rounded-md px-4 py-2 text-sm font-bold ${tab === value ? 'bg-brand-600 text-white' : 'bg-surface text-ink-soft hover:bg-surface-raised'}`} onClick={() => selectTab(value)}>{label}</button>)}
      </div>

      {err && <p role="alert" className="mb-4 text-sm text-red-700">{err}</p>}

      {tab === 'documents' && <div className="grid gap-5 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <aside className="space-y-4">
          <div className="flex gap-2"><button type="button" className="btn btn-primary flex-1" onClick={startCreate}><FilePlus2 size={15} /> New</button><button type="button" className="btn btn-ghost px-3" title="Upload document" onClick={() => fileRef.current?.click()}><Upload size={15} /></button></div>
          <div className="card space-y-3 p-3">
            <label className="block text-xs font-bold">New document type<select className="field mt-1" value={createKind} onChange={(e) => setCreateKind(e.target.value as ManagedDocumentKind)}><option value="word">Word-style document</option><option value="sheet">Spreadsheet</option></select></label>
            <label className="block text-xs font-bold">Upload type<select className="field mt-1" value={uploadKind} onChange={(e) => setUploadKind(e.target.value as ManagedDocumentKind)}><option value="word">Word / HTML / text</option><option value="sheet">Excel / CSV</option></select></label>
            <input ref={fileRef} type="file" className="hidden" accept={uploadKind === 'word' ? '.docx,.txt,.html,.htm' : '.xlsx,.xls,.csv'} onChange={(e) => { const file = e.target.files?.[0]; if (file) uploadMutation.mutate(file); e.target.value = ''; }} />
            {uploadMutation.isPending && <p className="text-xs text-ink-soft">Converting upload…</p>}
          </div>
          {createOpen && <div className="card space-y-3 p-3"><label className="block text-xs font-bold">Title<input className="field mt-1" value={title} onChange={(e) => setTitle(e.target.value)} /></label><div className="flex gap-2"><button type="button" className="btn btn-primary" disabled={createMutation.isPending} onClick={() => createMutation.mutate()}>Create</button><button type="button" className="btn btn-ghost" onClick={() => setCreateOpen(false)}>Cancel</button></div></div>}
          <input className="field" aria-label="Search documents" placeholder="Search documents…" value={search} onChange={(e) => setSearch(e.target.value)} />
          <DocumentList documents={visibleDocuments} selectedId={selected?.id ?? null} onSelect={setSelectedId} />
        </aside>

        <main className="min-w-0 space-y-4">
          {!selected ? <div className="card p-10 text-center text-ink-soft">Create or upload a document, or choose one you were sent.</div> : !active ? <p className="text-ink-soft">Loading document…</p> : <>
            <section className="card space-y-3 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <input className="field max-w-xl flex-1 text-lg font-bold" aria-label="Document title" value={title} readOnly={!canEdit} onChange={(e) => setTitle(e.target.value)} />
                <span className="rounded-full bg-brand-100 px-3 py-1 text-xs font-bold">v{active.version}</span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-ink-soft">{active.kind === 'sheet' ? 'Spreadsheet' : 'Word-style rich text'} · {active.status === 'sent' ? (active.send_mode === 'editable' ? 'Sent editable' : 'Sent read-only') : 'Draft'}{!canEdit ? ' · You can view only' : ''}</p><div className="flex flex-wrap gap-2">
                {active.kind === 'sheet' ? <>
                  <button type="button" className="btn btn-ghost" onClick={async () => { try { await downloadDocument(active, 'xlsx'); } catch (e) { setErr(errorText(e)); } }}><Download size={14} /> Download Excel (.xlsx)</button>
                  <button type="button" className="btn btn-ghost" onClick={async () => { try { await downloadDocument(active, 'csv'); } catch (e) { setErr(errorText(e)); } }}><Download size={14} /> Download CSV</button>
                </> : <>
                  <button type="button" className="btn btn-ghost" onClick={async () => { try { await downloadDocument(active, 'docx'); } catch (e) { setErr(errorText(e)); } }}><Download size={14} /> Download Word (.docx)</button>
                  <button type="button" className="btn btn-ghost" onClick={async () => { try { await downloadDocument(active, 'html'); } catch (e) { setErr(errorText(e)); } }}><Download size={14} /> Download HTML</button>
                </>}
                {canEdit && <button type="button" className="btn btn-primary" disabled={saveMutation.isPending} onClick={() => saveMutation.mutate()}>{saveMutation.isPending ? 'Saving…' : 'Save changes'}</button>}
              </div></div>
            </section>
            {active.kind === 'sheet' ? <DocumentSheetEditor value={content} onChange={setContent} readOnly={!canEdit} /> : <DocumentRichTextEditor value={content} onChange={setContent} readOnly={!canEdit} />}
          </>}
        </main>
      </div>}

      {tab === 'sending' && <DocumentSending documents={owned} onSent={refresh} />}
      {tab === 'tracking' && <DocumentTracking documents={documents} />}
    </div>
  );
}
