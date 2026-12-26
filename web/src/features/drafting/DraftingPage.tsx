import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, CheckCircle2, FilePlus2, Send, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/features/auth/authStore';
import { api, errorText } from '@/shared/api';
import type { UserLite } from '@/shared/types';
import { UserPicker } from '@/shared/UserPicker';
import { useDocumentTitle } from '@/shared/useDocumentTitle';

type DraftingStatus = 'assigned' | 'submitted' | 'approved' | 'rejected';

interface DraftingRequest {
  id: number;
  status: DraftingStatus;
  send_authorized: boolean;
  title: string | null;
  instructions: string | null;
  created_at: string;
  principal: { id: number; name: string; staff_no: string | null } | null;
  drafter: { id: number; name: string; staff_no: string | null } | null;
  memo: { id: number; ref_no: string; subject: string; status: string; created_by: number } | null;
}

export default function DraftingPage() {
  useDocumentTitle('On-behalf drafting');
  const me = useAuth((s) => s.me)!;
  const qc = useQueryClient();
  const [drafter, setDrafter] = useState<UserLite[]>([]);
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [err, setErr] = useState('');

  const query = useQuery({
    queryKey: ['drafting-requests'],
    queryFn: async () => (await api.get<DraftingRequest[]>('/drafting-requests')).data,
  });

  const refresh = () => qc.invalidateQueries({ queryKey: ['drafting-requests'] });
  const onError = (e: unknown) => setErr(errorText(e));

  const create = useMutation({
    mutationFn: async () => api.post('/drafting-requests', {
      drafter_id: drafter[0]?.id,
      title: title.trim() || undefined,
      instructions: instructions.trim() || undefined,
    }),
    onSuccess: () => { setDrafter([]); setTitle(''); setInstructions(''); setErr(''); void refresh(); },
    onError,
  });
  const approve = useMutation({
    mutationFn: async ({ id, sendAuthorized }: { id: number; sendAuthorized: boolean }) =>
      api.post(`/drafting-requests/${id}/approve`, { send_authorized: sendAuthorized }),
    onSuccess: () => { setErr(''); void refresh(); },
    onError,
  });
  const reject = useMutation({
    mutationFn: async (id: number) => api.post(`/drafting-requests/${id}/reject`),
    onSuccess: () => { setErr(''); void refresh(); },
    onError,
  });

  const canAssign = me.role === 'super_admin' || me.role === 'unit_head' || me.role === 'principal_officer' || me.role === 'org_account';

  return (
    <div className="mx-auto max-w-5xl p-4 sm:p-6">
      <div className="mb-5">
        <h1 className="text-xl font-bold">{canAssign ? 'Drafting on my behalf' : 'Assigned to me'}</h1>
        <p className="mt-1 text-sm text-ink-soft">
          {canAssign
            ? 'Assign a person or secretary to prepare a memo or document. Review the draft, approve it, and separately authorise it to be sent. Memo identity, FROM, staff number, signature and unit always remain yours.'
            : 'Prepare memo or document drafts assigned to you. Submit them for approval. Rendered identity, FROM, staff number, signature and unit always remain those of the unit head or principal officer, not yours.'}
        </p>
      </div>

      {canAssign && (
        <section className="card mb-6 space-y-4 p-5" aria-label="Assign drafter">
          <h2 className="font-bold">Assign a person or secretary</h2>
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-bold">Person or secretary</label>
              <UserPicker value={drafter} single onChange={setDrafter} excludeIds={[me.id]} placeholder="Select person or secretary..." />
            </div>
            <label className="block text-sm font-bold">Subject / title
              <input className="field mt-1" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={255} placeholder="Optional memo title" />
            </label>
          </div>
          <label className="block text-sm font-bold">Instructions
            <textarea className="field mt-1 min-h-24" value={instructions} onChange={(e) => setInstructions(e.target.value)} maxLength={5000} placeholder="What should be drafted, and any deadlines or formatting requirements?" />
          </label>
          <div className="flex justify-end">
            <button type="button" className="btn btn-primary" disabled={!drafter[0] || create.isPending} onClick={() => create.mutate()}>
              <FilePlus2 size={16} /> Assign drafting
            </button>
          </div>
        </section>
      )}

      {err && <p role="alert" className="mb-4 text-sm text-red-700">{err}</p>}
      {query.error && <p role="alert" className="mb-4 text-sm text-red-700">{errorText(query.error)}</p>}

      <section aria-label="Drafting assignments">
        <h2 className="mb-3 font-bold">Assignments</h2>
        {query.isLoading ? <p className="text-ink-soft">Loading…</p> : null}
        {!query.isLoading && (query.data?.length ?? 0) === 0 ? <p className="card p-8 text-center text-ink-soft">No drafting assignments.</p> : null}
        <ul className="space-y-3">
          {(query.data ?? []).map((request) => {
            const isPrincipal = request.principal?.id === me.id;
            const isDrafter = request.drafter?.id === me.id;
            const canReview = canAssign && (isPrincipal || me.role === 'super_admin');
            return (
              <li key={request.id} className="card p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-bold">{request.title || request.memo?.subject || `Drafting request #${request.id}`}</p>
                    <p className="mt-1 text-sm text-ink-soft">
                      {request.principal?.name ?? 'Principal'} → {request.drafter?.name ?? 'Drafter'}
                    </p>
                    {request.instructions && <p className="mt-2 whitespace-pre-wrap text-sm">{request.instructions}</p>}
                    {request.memo && (
                      <p className="mt-2 text-xs text-ink-soft">{request.memo.ref_no} · {request.memo.subject}</p>
                    )}
                  </div>
                  <span className="rounded-full bg-brand-100 px-3 py-1 text-xs font-bold text-brand-700">{request.status}</span>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {isDrafter && request.status === 'assigned' && !request.memo && (
                    <Link className="btn btn-primary" to={`/memos/new?drafting_request_id=${request.id}`}>Draft memo or document</Link>
                  )}
                  {isDrafter && (request.status === 'assigned' || request.status === 'rejected') && request.memo && (
                    <button type="button" className="btn btn-primary" onClick={() => api.post(`/drafting-requests/${request.id}/submit`).then(() => refresh()).catch(onError)}>
                      <Send size={14} /> Submit for approval
                    </button>
                  )}
                  {request.memo && (
                    <Link className="btn btn-ghost" to={`/memos/${request.memo.id}`}><CheckCircle2 size={14} /> View memo</Link>
                  )}
                  {canReview && request.status === 'submitted' && (
                    <>
                      <button type="button" className="btn btn-primary" disabled={approve.isPending} onClick={() => approve.mutate({ id: request.id, sendAuthorized: false })}>
                        <Check size={14} /> Approve
                      </button>
                      <button type="button" className="btn btn-primary" disabled={approve.isPending} onClick={() => approve.mutate({ id: request.id, sendAuthorized: true })}>
                        <Send size={14} /> Approve + authorise sending
                      </button>
                      <button type="button" className="btn btn-ghost text-red-700" disabled={reject.isPending} onClick={() => reject.mutate(request.id)}>
                        <X size={14} /> Reject
                      </button>
                    </>
                  )}
                  {canReview && request.status === 'approved' && (
                    <>
                      <label className="flex items-center gap-2 text-sm font-bold">
                        <input
                          type="checkbox"
                          checked={request.send_authorized}
                          onChange={(e) => approve.mutate({ id: request.id, sendAuthorized: e.target.checked })}
                        />
                        Authorise {request.drafter?.name ?? 'person'} to send on my behalf
                      </label>
                      <button type="button" className="btn btn-ghost text-red-700" disabled={reject.isPending} onClick={() => reject.mutate(request.id)}>
                        <X size={14} /> Reject
                      </button>
                    </>
                  )}
                  {isDrafter && request.status === 'approved' && request.send_authorized && request.memo?.status === 'draft' && (
                    <span className="text-sm font-semibold text-green-700">Approved — you may send on their behalf.</span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
