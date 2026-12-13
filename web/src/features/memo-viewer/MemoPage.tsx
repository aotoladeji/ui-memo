import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCheck, Forward, Send, ArrowRight } from 'lucide-react';
import { api, errorText } from '@/shared/api';
import { useAuth } from '@/features/auth/authStore';
import type { Ann, MemoAttachment, MemoView, TrackingStatus } from '@/shared/types';
import { useEditor } from './store/editorStore';
import { loadDocument, LoadedDoc } from './store/loadDocument';
import { useAutosave } from './hooks';
import { Toolbar } from './components/Toolbar';
import { DocumentStage } from './components/DocumentStage';
import { TemplateStage } from './components/TemplateStage';
import { NotesAndMinutesPanel } from './components/NotesAndMinutesPanel';
import { ForwardModal } from './components/ForwardModal/ForwardModal';
import { SendDialog } from './components/SendDialog';
import { TrackingTimeline } from './components/TrackingTimeline';
import { Contributions } from './components/Contributions';
import { MemoTemplate, A4 } from '@/shared/memoTemplate';

function formatAttachmentSize(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

async function downloadAttachment(attachment: MemoAttachment): Promise<void> {
  const requestUrl = attachment.url.replace(/^\/api\/v1/, '');
  const { data } = await api.get<Blob>(requestUrl, { responseType: 'blob' });
  const objectUrl = URL.createObjectURL(data);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = attachment.name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

export default function MemoPage() {
  const { id } = useParams(); const nav = useNavigate(); const qc = useQueryClient(); const location = useLocation();
  const me = useAuth((s) => s.me)!;
  const sentView = new URLSearchParams(location.search).get('view') === 'sent';
  const { data, error, refetch } = useQuery({ queryKey: ['memo', id, sentView ? 'sent' : 'inbox'], queryFn: async () => {
    const result = (await api.get<MemoView>(`/memos/${id}`, { params: sentView ? { view: 'sent' } : {} })).data;
    void qc.invalidateQueries({ queryKey: ['inbox-unread-count', me.id] });
    void qc.invalidateQueries({ queryKey: ['memos', 'inbox'] });
    return result;
  } });
  const { data: tracking, error: trackingError, isFetching: trackingLoading, refetch: refetchTracking } = useQuery({
    queryKey: ['memo-tracking', id], 
    queryFn: async () => (await api.get<TrackingStatus>(`/memos/${id}/tracking`)).data,
    enabled: !!data && data.memo.status !== 'draft'
  });
  const [doc, setDoc] = useState<LoadedDoc | null>(null);
  const [fwd, setFwd] = useState(false); const [thruForwardOpen, setThruForwardOpen] = useState(false);
  const [sendOpen, setSendOpen] = useState(false); const [msg, setMsg] = useState('');
  const [trackingTab, setTrackingTab] = useState(false);

  // Reconstruct full MemoTemplate from stored template data
  const templatePreview: MemoTemplate | null = useMemo(() => {
    if (!data || data.document.kind !== 'template' || !data.document.template) return null;
    const t = data.document.template;
    
    // Find the memo creator to get their department info
    const creator = data.authors[data.memo.created_by];
    
    return {
      v: 1,
      department_id: t.department_id ?? 1,
      department_name: t.department_name ?? 'Department',
      office_line: t.office_line || '',
      from_name: t.from_name || '',
      from_staff_no: t.from_staff_no || '',
      from_type: t.from_type === 'designation' ? 'designation' : 'name',
      to: t.to || '',
      thru: t.thru || [],
      cc: t.cc || [],
      date: t.date || '',
      subject: data.memo.subject,
      body: t.body || '',
      signature: {
        name: t.signature_name || '',
        title: '',
        unit: t.signature_unit || ''
      },
      reference_number: t.reference_number,
      template_config: t.template_config,
      template_preset: t.template_preset,
    };
  }, [data, me]);

  useEffect(() => {
    if (!data) return;
    const canEditDraft = data.memo.can_edit ?? data.memo.created_by === me.id;
    const anns: Ann[] = data.annotations.map((a) => ({ id: `s-${a.id}`, serverId: a.id, page: a.page_number, tool: a.tool, authorId: a.author_id, geometry: a.geometry, style: a.style, classification: a.classification }));
    useEditor.getState().init({ 
      memoId: data.memo.id, 
      routeId: data.route.id, 
      readOnly: sentView || data.memo.status === 'closed' || (data.memo.status === 'draft' && !canEditDraft),
      annotations: anns, 
      notes: data.notes, 
      replies: data.replies, 
      minutes: data.minutes || [],
      minuteReplies: data.minuteReplies || [],
      authors: { ...data.authors, [me.id]: { id: me.id, name: me.name, is_executive: me.is_executive } }
    });
    
    // Handle template memos differently - they have A4 dimensions
    if (data.document.kind === 'template') {
      // Create virtual page dimensions for template (A4 size in points)
      const pageCount = data.document.page_count || 1;
      const dims = Array(pageCount).fill({ w: A4.w, h: A4.h });
      setDoc({ 
        pageCount, 
        dims,
        render: async () => {},
      });
    } else if (data.document.url) {
      loadDocument(data.document.url, data.document.mime, data.document.page_dims).then(setDoc);
    }
  }, [data, me.id, sentView]);

  useAutosave();

  if (error) return <p role="alert" className="p-8 text-red-700">This memo is not available to you. {errorText(error)}</p>;
  if (!data) return (
    <div className="flex h-full items-center justify-center">
      <div className="text-center">
        <div className="mb-3 inline-block h-8 w-8 animate-spin rounded-full border-4 border-brand-200 border-t-brand-600"></div>
        <p className="text-ink-soft">Loading memo...</p>
      </div>
    </div>
  );
  if (!doc) return (
    <div className="flex h-full items-center justify-center">
      <div className="text-center">
        <div className="mb-3 inline-block h-8 w-8 animate-spin rounded-full border-4 border-brand-200 border-t-brand-600"></div>
        <p className="text-ink-soft">Loading document...</p>
      </div>
    </div>
  );

  const isDraft = data.memo.status === 'draft';
  const isAuthor = data.memo.created_by === me.id;
  const canSendDraft = isDraft && (data.memo.can_send ?? isAuthor);
  const isTemplate = data.document.kind === 'template';
  const isThruChainActive = !!data.memo.thru_chain?.length && !data.memo.thru_completed_at;

  // Check if current user is the active THRU person who needs to forward
  const isCurrentThruPerson = tracking && tracking.memo.has_thru_chain && 
    tracking.thru_chain.some(r => r.user.id === me.id && r.is_current && !r.forwarded_at);

  const complete = async () => { try { await api.post(`/memos/${data.memo.id}/complete`); setMsg('Marked as done.'); } catch (e) { setMsg(errorText(e)); } };

  return (
    <div className="flex h-full flex-col">
      {/* Print metadata - hidden in normal view */}
      <div className="hidden print:block mb-4">
        <h1 className="text-2xl font-bold">{data.memo.subject}</h1>
        <p className="text-sm text-gray-600">
          Reference: {data.memo.ref_no} • 
          Date: {new Date().toLocaleString()} •
          Status: {data.memo.status} •
          Priority: {data.memo.priority}
        </p>
      </div>

      <header className="flex flex-wrap items-center gap-3 border-b border-surface-line bg-white px-4 py-3">
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg font-bold">{data.memo.subject}</h1>
          <p className="text-xs text-ink-soft">{data.memo.ref_no}{data.memo.priority === 'urgent' ? ' · Urgent' : ''}{isDraft ? ' · Draft' : ''}</p>
        </div>
        {msg && <p role="status" className="text-sm">{msg}</p>}
        {isCurrentThruPerson && (
          <button className="btn btn-primary" onClick={() => setThruForwardOpen(true)}>
            <ArrowRight size={16} /> Forward to Next in Chain
          </button>
        )}
        {!isDraft && (
          <button 
            className={`btn ${trackingTab ? 'btn-primary' : 'btn-ghost'}`} 
            onClick={() => {
              setTrackingTab(!trackingTab);
              if (trackingError) void refetchTracking();
            }}
            title="View tracking status"
          >
            <CheckCheck size={16} /> Tracking{trackingLoading ? '…' : ''}
          </button>
        )}
        {!isDraft && isTemplate && !sentView && <Contributions memoId={data.memo.id} userId={me.id} />}
        <button className="btn btn-ghost" onClick={() => window.print()} title="Print memo">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="6 9 6 2 18 2 18 9"></polyline>
            <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path>
            <rect x="6" y="14" width="12" height="8"></rect>
          </svg>
          Print
        </button>
        {isDraft
          ? canSendDraft && <button className="btn btn-primary" onClick={() => setSendOpen(true)}><Send size={16} /> Send</button>
          : <>
              {!isAuthor && !isThruChainActive && <button className="btn btn-ghost" onClick={complete}><CheckCheck size={16} /> Mark done</button>}
              {!isThruChainActive && <button className="btn btn-primary" onClick={() => setFwd(true)}><Forward size={16} /> Forward</button>}
            </>}
      </header>
      {(data.attachments?.length ?? 0) > 0 && (
        <section aria-label="Memo attachments" className="border-b border-surface-line bg-white px-4 py-3">
          <h2 className="mb-2 text-sm font-bold">Attachments</h2>
          <ul className="space-y-1">
            {(data.attachments ?? []).map((attachment) => (
              <li key={attachment.id}>
                <button
                  type="button"
                  className="text-sm font-semibold text-brand-700 hover:underline"
                  onClick={async () => {
                    try { await downloadAttachment(attachment); }
                    catch (e) { setMsg(errorText(e)); }
                  }}
                >
                  {attachment.name}
                </button>
                <span className="ml-2 text-xs text-ink-soft">
                  {attachment.mime || 'Document'}{attachment.size ? ` · ${formatAttachmentSize(attachment.size)}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <Toolbar />
      <div className="flex min-h-0 flex-1" data-memo-ref={data.memo.ref_no} data-memo-timestamp={new Date().toLocaleString()}>
        {isTemplate && templatePreview ? (
          <TemplateStage template={templatePreview} refNo={data.memo.ref_no} viewerUnitName={me.unit_name} distribution={data.distribution} ccRecipients={data.cc_recipients} />
        ) : (
          <DocumentStage doc={doc} refNo={data.memo.ref_no} />
        )}
        {trackingTab ? (
          <aside className="flex h-full w-96 shrink-0 flex-col border-l border-surface-line bg-white overflow-y-auto" aria-label="Tracking Timeline">
            <div className="border-b border-surface-line px-4 py-3">
              <h2 className="text-lg font-bold">Tracking</h2>
              <p className="text-xs text-ink-soft">View delivery and read status</p>
            </div>
            {trackingError ? (
              <p role="alert" className="p-4 text-sm text-red-700">Could not load tracking: {errorText(trackingError)}</p>
            ) : tracking ? (
              <TrackingTimeline tracking={tracking} />
            ) : (
              <p role="status" className="p-4 text-sm text-ink-soft">Loading tracking…</p>
            )}
          </aside>
        ) : (
          <NotesAndMinutesPanel />
        )}
      </div>

      <ForwardModal open={fwd} isTemplate={isTemplate} onClose={() => setFwd(false)} onForwarded={() => { setMsg('Forwarded.'); qc.invalidateQueries({ queryKey: ['memos'] }); }} />
      <ForwardModal
        open={thruForwardOpen}
        onClose={() => setThruForwardOpen(false)}
        mode="thru"
        onForwarded={() => {
          setMsg('Forwarded to the next person in the chain.');
          void refetchTracking();
          qc.invalidateQueries({ queryKey: ['memos'] });
        }}
      />
      <SendDialog open={sendOpen} onClose={() => setSendOpen(false)} memoId={data.memo.id} routing={data.memo.routing_type} isTemplate={isTemplate}
        onSent={() => { qc.invalidateQueries({ queryKey: ['memos'] }); refetch(); nav('/sent'); }} />
    </div>
  );
}
