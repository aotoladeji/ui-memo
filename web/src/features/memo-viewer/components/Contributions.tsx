import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { api, errorText } from '@/shared/api';
import { pageDims, templatePageCount } from '@/shared/memoTemplate';
import { Dialog } from '@/shared/ui';

interface Contribution {
  id: number;
  editor_id: number;
  editor_name: string | null;
  status: 'draft' | 'submitted' | 'accepted';
  subject: string | null;
  body: string | null;
  revised_memo_id: number | null;
}

function ContributionForm({ memoId, row, review, onDone }: {
  memoId: number; row: Contribution; review: boolean; onDone: () => void;
}) {
  const [subject, setSubject] = useState(row.subject ?? '');
  const [body, setBody] = useState(row.body ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const navigate = useNavigate();

  const save = async (submit: boolean) => {
    if (!subject.trim()) { setError('Enter a subject.'); return; }
    setBusy(true); setError(''); setMessage('');
    try {
      if (review) {
        const pages = templatePageCount(body);
        const { data } = await api.post<{ id: number }>(`/memos/${memoId}/contributions/${row.id}/accept`, {
          subject, body, page_count: pages, page_dims: pageDims(pages),
        });
        onDone();
        navigate(`/memos/${data.id}`);
      } else {
        const { data } = await api.put<{ message: string }>(`/memos/${memoId}/contributions/${row.id}`, { subject, body, submit });
        setMessage(data.message);
        if (submit) onDone();
      }
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };

  return <div className="space-y-3">
    <label className="block text-sm font-bold">Subject
      <input className="field mt-1" value={subject} maxLength={255} onChange={(e) => setSubject(e.target.value)} />
    </label>
    <label className="block text-sm font-bold">Memo body
      <textarea className="field mt-1 min-h-48" value={body} maxLength={250000} onChange={(e) => setBody(e.target.value)} />
    </label>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {message && <p role="status" className="text-sm">{message}</p>}
    <div className="flex flex-wrap gap-2">
      {!review && <button className="btn btn-ghost" disabled={busy} onClick={() => void save(false)}>Save working draft</button>}
      <button className="btn btn-primary" disabled={busy} onClick={() => void save(true)}>
        {review ? 'Create revised draft' : 'Send back for review'}
      </button>
    </div>
  </div>;
}

export function Contributions({ memoId, userId }: { memoId: number; userId: number }) {
  const [open, setOpen] = useState(false);
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['memo-contributions', memoId],
    queryFn: async () => (await api.get<Contribution[]>(`/memos/${memoId}/contributions`)).data,
    enabled: open,
  });
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ['memo-contributions', memoId] });
    void client.invalidateQueries({ queryKey: ['memos'] });
  };

  return <>
    <button className="btn btn-ghost" onClick={() => setOpen(true)}>Contributions</button>
    <Dialog open={open} onClose={() => setOpen(false)} title="Memo contributions" wide>
      {query.isLoading && <p role="status">Loading contributions…</p>}
      {query.error && <p role="alert" className="text-red-700">{errorText(query.error)}</p>}
      {query.data?.length === 0 && <p className="text-sm text-ink-soft">No editing permission was granted for this memo.</p>}
      <div className="space-y-5">
        {query.data?.map((row) => {
          const own = row.editor_id === userId;
          const canEdit = own && row.status === 'draft';
          const canReview = !own && row.status === 'submitted';
          return <section key={`${row.id}-${row.status}`} className="space-y-3 rounded border border-surface-line p-3">
            <p className="font-bold">{own ? 'Your contribution' : row.editor_name || 'Recipient'} · {row.status === 'draft' ? 'Working draft' : row.status === 'submitted' ? 'Awaiting review' : 'Reviewed'}</p>
            {!own && row.status === 'draft' && <p className="text-sm text-ink-soft">Waiting for the recipient to send their contribution back.</p>}
            {(canEdit || canReview) && <ContributionForm memoId={memoId} row={row} review={canReview} onDone={refresh} />}
            {own && row.status !== 'draft' && <p className="text-sm text-ink-soft">Your contribution has been sent back and can no longer be changed.</p>}
            {!own && row.revised_memo_id && <Link className="text-sm text-brand-700 underline" to={`/memos/${row.revised_memo_id}`}>Open revised draft</Link>}
          </section>;
        })}
      </div>
    </Dialog>
  </>;
}
