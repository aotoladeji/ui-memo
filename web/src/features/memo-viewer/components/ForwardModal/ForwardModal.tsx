import { useMemo, useState } from 'react';
import { api, errorText } from '@/shared/api';
import { Dialog } from '@/shared/ui';
import { UserPicker } from '@/shared/UserPicker';
import { useEditor, useEditorShallow } from '../../store/editorStore';
import { useAuth } from '@/features/auth/authStore';
import type { ForwardPayload, Note, UserLite } from '@/shared/types';
import { NoteVisibilityList } from './NoteVisibilityList';
import { VisibilityFilter } from './VisibilityFilter';

export interface ForwardModalProps {
  open: boolean;
  onClose: () => void;
  onForwarded: (forwardId: number) => void;
  mode?: 'forward' | 'thru';
}

interface RecipientPreview {
  recipient_id: number;
  recipient?: { id: number; name: string };
  notes: { id: number }[];
  annotations: { id: number }[];
  replies: { id: number }[];
  minutes?: { id: number }[];
  minute_replies?: { id: number }[];
}

interface Preview {
  notes: { id: number }[];
  annotations: { id: number }[];
  replies: { id: number }[];
  minutes?: { id: number }[];
  minute_replies?: { id: number }[];
  recipients?: RecipientPreview[];
}

export function ForwardModal({ open, onClose, onForwarded, mode = 'forward' }: ForwardModalProps) {
  const me = useAuth((s) => s.me)!;
  const memoId = useEditor((s) => s.memoId);
  const routeId = useEditor((s) => s.routeId);
  const authors = useEditor((s) => s.authors);
  const notes = useEditor((s) => s.notes);
  const replies = useEditor((s) => s.replies);
  const minutes = useEditor((s) => s.minutes);
  const minuteList = useMemo(() => Object.values(minutes).sort((a, b) => a.page_number - b.page_number), [minutes]);
  const [minuteOverrides, setMinuteOverrides] = useState<Record<number, 'include' | 'exclude'>>({});
  const annCount = useEditor((s) => Object.keys(s.annotations).length);
  const noteList = useMemo(() => Object.values(notes).sort((a, b) => a.page_number - b.page_number), [notes]);
  const replyCounts = useMemo(() => Object.fromEntries(Object.entries(replies).map(([k, v]) => [Number(k), v.length])), [replies]);
  const execCount = noteList.filter((n) => n.classification === 'executive').length;

  const [to, setTo] = useState<UserLite[]>([]); const [message, setMessage] = useState('');
  const [includeAnn, setIncludeAnn] = useState(true); const [noteMode, setNoteMode] = useState<'all' | 'none'>('all');
  const [hideExec, setHideExec] = useState(me.is_executive || execCount > 0);
  const [overrides, setOverrides] = useState<Record<number, 'include' | 'exclude'>>({});
  const [preview, setPreview] = useState<Preview | null>(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);

  /** Same precedence as the server: explicit override > mode > classification mask. */
  const isVisible = (n: Note) =>
    overrides[n.id] ? overrides[n.id] === 'include' : noteMode === 'none' ? false : !(hideExec && n.classification === 'executive');

  const toggle = (id: number, show: boolean) => { setPreview(null); setOverrides((o) => ({ ...o, [id]: show ? 'include' : 'exclude' })); };

  const visibilityPayload = () => ({
    message: message || undefined, include_annotations: includeAnn, note_mode: noteMode,
    hidden_classifications: hideExec && noteMode === 'all' ? ['executive' as const] : [],
    rules: [
      ...Object.entries(overrides).map(([id, effect]) => ({ target_type: 'sticky_note' as const, target_id: Number(id), effect })),
      ...Object.entries(minuteOverrides).map(([id, effect]) => ({ target_type: 'minute' as const, target_id: Number(id), effect })),
    ],
  });
  const payload = (): ForwardPayload => ({ ...visibilityPayload(), recipient_ids: to.map((u) => u.id) });

  const run = async (kind: 'preview' | 'send') => {
    setBusy(true); setErr('');
    try {
      const body = { ...(mode === 'thru' ? visibilityPayload() : payload()), from_route_id: routeId };
      const endpoint = mode === 'thru' ? 'forward-thru' : 'forward';
      if (kind === 'preview') {
        const previewEndpoint = mode === 'thru' ? 'forward-thru-preview' : 'forward-preview';
        setPreview((await api.post<Preview>(`/memos/${memoId}/${previewEndpoint}`, body)).data);
      } else {
        const { data } = await api.post(`/memos/${memoId}/${endpoint}`, body);
        onForwarded(mode === 'thru' ? data.data.route_id : data.forward_id);
        onClose();
      }
    } catch (e) { setErr(errorText(e)); } finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onClose={onClose} title={mode === 'thru' ? 'Forward to next approver' : 'Forward memo'} wide>
      <div className="space-y-5">
        {mode === 'thru' ? (
          <p className="text-sm text-ink-soft">This forwards the memo to the next person in the THRU chain, or to the final recipients if you are last.</p>
        ) : (
          <section><h3 className="mb-2 text-sm font-bold">To</h3><UserPicker value={to} onChange={(v) => { setTo(v); setPreview(null); }} /></section>
        )}
        <section><label className="text-sm font-bold" htmlFor="fwd-msg">Message</label>
          <textarea id="fwd-msg" className="field mt-1 h-16 resize-none" value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Optional instruction for the recipient" /></section>

        <VisibilityFilter includeAnnotations={includeAnn} onIncludeAnnotations={(v) => { setIncludeAnn(v); setPreview(null); }} annotationCount={annCount}
          noteMode={noteMode} onNoteMode={(m) => { setNoteMode(m); setPreview(null); }} hideExecutive={hideExec} onHideExecutive={(v) => { setHideExec(v); setPreview(null); }} executiveCount={execCount} />

        <section>
          <h3 className="mb-2 text-sm font-bold">Choose note by note</h3>
          <NoteVisibilityList notes={noteList} authors={authors} replyCounts={replyCounts} isVisible={isVisible} onToggle={toggle} />
        </section>

        {minuteList.length > 0 && (
          <section>
            <h3 className="mb-2 text-sm font-bold">Choose minute by minute</h3>
            <ul className="max-h-48 space-y-2 overflow-y-auto" aria-label="Minute visibility">
              {minuteList.map((m) => {
                const show = minuteOverrides[m.id] ? minuteOverrides[m.id] === 'include' : !(hideExec && m.classification === 'executive');
                return (
                  <li key={m.id} className="flex items-start gap-3 rounded-lg border border-surface-line p-3 text-sm">
                    <input type="checkbox" className="mt-1" checked={show} aria-label={`Show minute by ${authors[m.author_id]?.name ?? 'author'} to recipient`} onChange={(e) => { setPreview(null); setMinuteOverrides((o) => ({ ...o, [m.id]: e.target.checked ? 'include' : 'exclude' })); }} />
                    <div className="min-w-0 flex-1"><p className="font-bold">{authors[m.author_id]?.name ?? 'Unknown user'}{m.addressed_to ? `  to ${m.addressed_to}` : ''}</p><p className="truncate">{m.body}</p></div>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        <p className="rounded-lg bg-brand-50 p-3 text-sm">Hidden items stay in the permanent record. The recipient, and anyone they forward to, will not see them.</p>
        {preview && (() => {
          const entries = preview.recipients?.length
            ? preview.recipients
            : [{ recipient_id: to[0]?.id ?? 0, recipient: to[0], notes: preview.notes, annotations: preview.annotations, replies: preview.replies, minutes: preview.minutes, minute_replies: preview.minute_replies }];
          return (
            <div role="status" className="space-y-1.5 rounded-lg border border-surface-line bg-surface p-3 text-sm">
              {entries.map((entry) => {
                const name = entry.recipient?.name || to.find((u) => u.id === entry.recipient_id)?.name || `User #${entry.recipient_id}`;
                const minuteCount = entry.minutes?.length ?? 0;
                const totalReplies = entry.replies.length + (entry.minute_replies?.length ?? 0);
                return (
                  <p key={entry.recipient_id}>
                    <b>{name}</b> will see {entry.notes.length} note{entry.notes.length === 1 ? '' : 's'}, {totalReplies} repl{totalReplies === 1 ? 'y' : 'ies'}, {minuteCount} minute{minuteCount === 1 ? '' : 's'} and {entry.annotations.length} drawing{entry.annotations.length === 1 ? '' : 's'}.
                  </p>
                );
              })}
            </div>
          );
        })()}
        {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
        <div className="flex justify-end gap-2">
          <button className="btn btn-ghost" disabled={(mode === 'forward' && !to.length) || busy} onClick={() => run('preview')}>Preview as recipient</button>
          <button className="btn btn-primary" disabled={(mode === 'forward' && !to.length) || busy} onClick={() => run('send')}>{busy ? 'Working…' : mode === 'thru' ? 'Forward to next' : 'Forward'}</button>
        </div>
      </div>
    </Dialog>
  );
}
