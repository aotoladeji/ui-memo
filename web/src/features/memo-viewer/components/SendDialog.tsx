import { useState } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { api, errorText } from '@/shared/api';
import { Dialog } from '@/shared/ui';
import { UserPicker } from '@/shared/UserPicker';
import type { UserLite } from '@/shared/types';

const COPY = {
  peer: 'Choose who receives this memo.',
  internal_unit: 'Leave empty to send to everyone in your unit, or choose specific unit members.',
  global: 'This memo goes to all active staff. This cannot be undone.',
} as const;

export function SendDialog({ open, onClose, memoId, routing, isTemplate, onSent }: { open: boolean; onClose: () => void; memoId: number; routing: keyof typeof COPY; isTemplate: boolean; onSent: () => void }) {
  const [to, setTo] = useState<UserLite[]>([]);
  const [thru, setThru] = useState<UserLite[]>([]);
  const [editors, setEditors] = useState<number[]>([]);
  const [err, setErr] = useState(''); 
  const [busy, setBusy] = useState(false);

  const move = (idx: number, dir: -1 | 1) => {
    const next = [...thru];
    const target = idx + dir;
    if (target < 0 || target >= next.length) return;
    [next[idx], next[target]] = [next[target], next[idx]];
    setThru(next);
  };
  
  const send = async () => {
    setBusy(true); setErr('');
    try { 
      await api.post(`/memos/${memoId}/send`, { 
        recipient_ids: to.map((u) => u.id),
        thru_user_ids: thru.map((u) => u.id),
        editor_ids: isTemplate ? editors.filter((id) => to.some((user) => user.id === id)) : [],
      }); 
      onSent(); 
      onClose(); 
    }
    catch (e) { setErr(errorText(e)); } 
    finally { setBusy(false); }
  };
  
  return (
    <Dialog open={open} onClose={onClose} title="Send memo">
      <p className="mb-3 text-sm text-ink-soft">{COPY[routing]}</p>
      
      {routing !== 'global' && (
        <>
          <div className="mb-4">
            <label className="mb-1 block text-sm font-bold">Approval chain (THRU, optional)</label>
            <UserPicker value={thru} onChange={setThru} excludeIds={to.map((user) => user.id)} placeholder="Select approvers..." />
            {thru.length > 0 && (
              <div className="mt-2 space-y-1">
                {thru.map((u, idx) => (
                  <div key={u.id} className="flex items-center gap-2 rounded border border-surface-line bg-surface px-2 py-1 text-sm">
                    <span className="font-mono text-xs text-ink-soft">#{idx + 1}</span>
                    <span className="flex-1">{u.name}</span>
                    {idx === 0 && <span className="rounded bg-brand-600 px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">First</span>}
                    <button type="button" disabled={idx === 0} onClick={() => move(idx, -1)} className="text-ink-soft hover:text-ink disabled:opacity-30" title="Move earlier" aria-label={`Move ${u.name} earlier`}>
                      <ArrowUp size={14} />
                    </button>
                    <button type="button" disabled={idx === thru.length - 1} onClick={() => move(idx, 1)} className="text-ink-soft hover:text-ink disabled:opacity-30" title="Move later" aria-label={`Move ${u.name} later`}>
                      <ArrowDown size={14} />
                    </button>
                    <button type="button" onClick={() => setThru(thru.filter((_, i) => i !== idx))} className="text-ink-soft hover:text-ink" title="Remove" aria-label={`Remove ${u.name}`}>×</button>
                  </div>
                ))}
              </div>
            )}
            <p className="mt-1 text-xs text-ink-soft">The numbered list is the order approvers receive the memo. Use the arrows to reorder only selected approvers; final recipients receive it after the chain completes.</p>
          </div>
          
          <div>
            <label className="mb-1 block text-sm font-bold">Final recipients (TO)</label>
            <UserPicker value={to} onChange={(users) => { setTo(users); setEditors((ids) => ids.filter((id) => users.some((user) => user.id === id))); }} excludeIds={thru.map((user) => user.id)} />
          </div>
          {isTemplate && to.length > 0 && (
            <fieldset className="mt-4 space-y-2">
              <legend className="text-sm font-bold">Allow selected recipients to contribute</legend>
              <p className="text-xs text-ink-soft">Each selected recipient can edit a private working draft and send it back for your review. The sent memo stays unchanged.</p>
              {to.map((user) => <label key={user.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={editors.includes(user.id)} onChange={(e) => setEditors(e.target.checked ? [...editors, user.id] : editors.filter((id) => id !== user.id))} />
                {user.name}
              </label>)}
            </fieldset>
          )}
        </>
      )}
      
      {err && <p role="alert" className="mt-3 text-sm text-red-700">{err}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" disabled={busy || (routing === 'peer' && !to.length)} onClick={send}>{routing === 'global' ? 'Send to all staff' : 'Send memo'}</button>
      </div>
    </Dialog>
  );
}
