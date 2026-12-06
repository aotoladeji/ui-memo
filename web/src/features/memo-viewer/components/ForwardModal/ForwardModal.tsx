import { useMemo, useState } from 'react';
import { api, errorText } from '@/shared/api';
import { Dialog } from '@/shared/ui';
import { UserPicker } from '@/shared/UserPicker';
import { useEditor, useEditorShallow } from '../../store/editorStore';
import { useAuth } from '@/features/auth/authStore';
import type { ForwardPayload, Note, UserLite } from '@/shared/types';

export interface ForwardModalProps {
  open: boolean;
  onClose: () => void;
  onForwarded: (forwardId: number) => void;
  mode?: 'forward' | 'thru';
  isTemplate?: boolean;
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

export function ForwardModal({ open, onClose, onForwarded, mode = 'forward', isTemplate = false }: ForwardModalProps) {
  const me = useAuth((s) => s.me)!;
  const memoId = useEditor((s) => s.memoId);
  const routeId = useEditor((s) => s.routeId);
  const authors = useEditor((s) => s.authors);
  const notes = useEditor((s) => s.notes);
  const replies = useEditor((s) => s.replies);
  const minutes = useEditor((s) => s.minutes);
  const minuteList = useMemo(() => Object.values(minutes).sort((a, b) => a.page_number - b.page_number), [minutes]);
  const noteList = useMemo(() => Object.values(notes).sort((a, b) => a.page_number - b.page_number), [notes]);
  const replyCounts = useMemo(() => Object.fromEntries(Object.entries(replies).map(([k, v]) => [Number(k), v.length])), [replies]);

  const annotations = useEditor((s) => s.annotations);
  const annList = useMemo(() => Object.values(annotations).filter((a) => a.serverId).sort((a, b) => a.page - b.page), [annotations]);
  const [to, setTo] = useState<UserLite[]>([]); const [message, setMessage] = useState('');
  const [editors, setEditors] = useState<number[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  // Every item is shown by default (executive items start hidden); the sender toggles each one individually.
  const [noteHidden, setNoteHidden] = useState<Record<number, boolean>>({});
  const [minuteHidden, setMinuteHidden] = useState<Record<number, boolean>>({});
  const [annHidden, setAnnHidden] = useState<Record<number, boolean>>({});

  const noteShown = (n: Note) => !(noteHidden[n.id] ?? n.classification === 'executive');
  const minuteShown = (m: { id: number; classification?: string }) => !(minuteHidden[m.id] ?? m.classification === 'executive');
  const annShown = (id: number) => !annHidden[id];

  const visibilityPayload = () => ({
    message: message || undefined, include_annotations: true, note_mode: 'all' as const,
    hidden_classifications: [] as 'executive'[],
    rules: [
      ...noteList.map((n) => ({ target_type: 'sticky_note' as const, target_id: n.id, effect: noteShown(n) ? 'include' as const : 'exclude' as const })),
      ...minuteList.map((m) => ({ target_type: 'minute' as const, target_id: m.id, effect: minuteShown(m) ? 'include' as const : 'exclude' as const })),
      ...annList.map((a) => ({ target_type: 'annotation' as const, target_id: a.serverId!, effect: annShown(a.serverId!) ? 'include' as const : 'exclude' as const })),
    ],
  });
  const payload = (): ForwardPayload => ({ ...visibilityPayload(), recipient_ids: to.map((u) => u.id), editor_ids: isTemplate ? editors.filter((id) => to.some((user) => user.id === id)) : [] });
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
          <section><h3 className="mb-2 text-sm font-bold">To</h3><UserPicker value={to} onChange={(v) => { setTo(v); setEditors((ids) => ids.filter((id) => v.some((user) => user.id === id))); setPreview(null); }} />
            {isTemplate && to.length > 0 && <fieldset className="mt-3 space-y-2">
              <legend className="text-sm font-bold">Allow selected recipients to contribute</legend>
              <p className="text-xs text-ink-soft">Recipients prepare private drafts and return them for your review. The sent memo remains unchanged.</p>
              {to.map((user) => <label key={user.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={editors.includes(user.id)} onChange={(e) => setEditors(e.target.checked ? [...editors, user.id] : editors.filter((id) => id !== user.id))} /> {user.name}
              </label>)}
            </fieldset>}
          </section>
        )}
        <section><label className="text-sm font-bold" htmlFor="fwd-msg">Message</label>
          <textarea id="fwd-msg" className="field mt-1 h-16 resize-none" value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Optional instruction for the recipient" /></section>

        <p className="text-sm text-ink-soft">Tick what this recipient may see. Untick any note, minute or drawing/text to hide it from them and from anyone they forward to.</p>
        <VisItems title="Notes" empty="This memo has no notes." items={noteList.map((n) => ({
          key: n.id, shown: noteShown(n), label: `${authors[n.author_id]?.name ?? 'Unknown user'}${n.addressed_to ? ` to ${n.addressed_to}` : ''}`, text: n.body, meta: `Page ${n.page_number}${replyCounts[n.id] ? ` · ${replyCounts[n.id]} repl${replyCounts[n.id] === 1 ? 'y' : 'ies'}` : ''}`,
          onChange: (v) => { setPreview(null); setNoteHidden((o) => ({ ...o, [n.id]: !v })); } }))} />
        <VisItems title="Minutes" empty="This memo has no minutes." items={minuteList.map((m) => ({
          key: m.id, shown: minuteShown(m), label: `${authors[m.author_id]?.name ?? 'Unknown user'}${m.addressed_to ? ` to ${m.addressed_to}` : ''}`, text: m.body, meta: `Page ${m.page_number}`,
          onChange: (v) => { setPreview(null); setMinuteHidden((o) => ({ ...o, [m.id]: !v })); } }))} />
        <VisItems title="Drawings and text on the document" empty="No saved drawings or text." items={annList.map((a) => ({
          key: a.serverId!, shown: annShown(a.serverId!), label: a.tool, text: `By ${authors[a.authorId]?.name ?? 'Unknown user'}`, meta: `Page ${a.page}`,
          onChange: (v) => { setPreview(null); setAnnHidden((o) => ({ ...o, [a.serverId!]: !v })); } }))} />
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
          <button className="btn btn-primary" disabled={(mode === 'forward' && !to.length) || busy} onClick={() => run('send')}>{busy ? 'Workingâ€¦' : mode === 'thru' ? 'Forward to next' : 'Forward'}</button>
        </div>
      </div>
    </Dialog>
  );
}


interface VisItem { key: number; shown: boolean; label: string; text: string; meta: string; onChange: (show: boolean) => void }

function VisItems({ title, empty, items }: { title: string; empty: string; items: VisItem[] }) {
  return (
    <section>
      <h3 className="mb-2 text-sm font-bold">{title}</h3>
      {items.length === 0 ? <p className="text-sm text-ink-soft">{empty}</p> : (
        <ul className="max-h-48 space-y-2 overflow-y-auto" aria-label={`${title} visibility`}>
          {items.map((i) => (
            <li key={i.key} className="flex items-start gap-3 rounded-lg border border-surface-line p-3 text-sm">
              <input type="checkbox" className="mt-1" checked={i.shown} aria-label={`Show ${title.toLowerCase()} item by ${i.label}`} onChange={(e) => i.onChange(e.target.checked)} />
              <div className="min-w-0 flex-1"><p className="font-bold">{i.label}</p><p className="truncate">{i.text}</p><p className="text-xs text-ink-soft">{i.meta}</p></div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}