import { useState } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { api, errorText } from '@/shared/api';
import { Dialog } from '@/shared/ui';
import { UserPicker } from '@/shared/UserPicker';
import type { UserLite } from '@/shared/types';

interface UnitRecipient { id: number; name: string; department_name?: string | null }
interface FacultyRecipient { id: number; name: string; code?: string | null }

const COPY = {
  peer: 'Choose individual people, whole units, or both.',
  internal_unit: 'Leave empty to send to everyone in your unit, or choose specific unit members.',
  global: 'This memo goes to all active staff. This cannot be undone.',
} as const;

const targetKey = (type: 'faculty' | 'unit' | 'user', id: number) => `${type}:${id}`;

export function SendDialog({ open, onClose, memoId, routing, isTemplate, onSent }: { open: boolean; onClose: () => void; memoId: number; routing: keyof typeof COPY; isTemplate: boolean; onSent: () => void }) {
  const [to, setTo] = useState<UserLite[]>([]);
  const [recipientUnitIds, setRecipientUnitIds] = useState<number[]>([]);
  const [thru, setThru] = useState<UserLite[]>([]);
  const [editors, setEditors] = useState<number[]>([]);
  const [cc, setCc] = useState<UserLite[]>([]);
  const [distributionIndividuals, setDistributionIndividuals] = useState<UserLite[]>([]);
  const [distributionFacultyIds, setDistributionFacultyIds] = useState<number[]>([]);
  const [distributionUnitIds, setDistributionUnitIds] = useState<number[]>([]);
  const [hiddenTargets, setHiddenTargets] = useState<string[]>([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const showDistribution = isTemplate && routing === 'peer';

  const { data: units = [], error: unitsError } = useQuery({
    queryKey: ['unit-directory'],
    queryFn: async () => (await api.get<UnitRecipient[]>('/units')).data,
    enabled: open && routing === 'peer',
  });
  const { data: faculties = [], error: facultiesError } = useQuery({
    queryKey: ['faculty-directory'],
    queryFn: async () => (await api.get<FacultyRecipient[]>('/faculties')).data,
    enabled: open && showDistribution,
  });

  const toggleHidden = (type: 'faculty' | 'unit' | 'user', id: number) => {
    const key = targetKey(type, id);
    setHiddenTargets((keys) => keys.includes(key) ? keys.filter((item) => item !== key) : [...keys, key]);
  };
  const isHidden = (type: 'faculty' | 'unit' | 'user', id: number) => hiddenTargets.includes(targetKey(type, id));

  const move = (idx: number, dir: -1 | 1) => {
    const next = [...thru];
    const target = idx + dir;
    if (target < 0 || target >= next.length) return;
    [next[idx], next[target]] = [next[target], next[idx]];
    setThru(next);
  };

  const distribution = showDistribution
    ? [
        ...faculties
          .filter((faculty) => distributionFacultyIds.includes(faculty.id))
          .map((faculty) => ({ target_type: 'faculty', target_id: faculty.id, hidden: isHidden('faculty', faculty.id) })),
        ...units
          .filter((unit) => distributionUnitIds.includes(unit.id))
          .map((unit) => ({ target_type: 'unit', target_id: unit.id, hidden: isHidden('unit', unit.id) })),
        ...distributionIndividuals.map((person) => ({ target_type: 'user', target_id: person.id, hidden: isHidden('user', person.id) })),
      ]
    : [];

  const hasFinalAudience = to.length > 0 || recipientUnitIds.length > 0 || distribution.length > 0;
  
  const send = async () => {
    setBusy(true); setErr('');
    try { 
      await api.post(`/memos/${memoId}/send`, { 
        recipient_ids: to.map((u) => u.id),
        ...(routing === 'peer' && recipientUnitIds.length ? { recipient_unit_ids: recipientUnitIds } : {}),
        thru_user_ids: thru.map((u) => u.id),
        editor_ids: isTemplate ? editors.filter((id) => to.some((user) => user.id === id)) : [],
        ...(showDistribution ? {
          cc_user_ids: cc.map((u) => u.id),
          distribution,
        } : {}),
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
            <label className="mb-1 block text-sm font-bold">Final recipients (people)</label>
            <UserPicker value={to} onChange={(users) => { setTo(users); setEditors((ids) => ids.filter((id) => users.some((user) => user.id === id))); }} excludeIds={thru.map((user) => user.id)} />
          </div>

          {routing === 'peer' && (
            <fieldset className="mt-4">
              <legend className="mb-2 text-sm font-bold">Final recipients (whole units)</legend>
              <p className="mb-2 text-xs text-ink-soft">Send to a unit such as Registry; you do not need to choose its individual staff. Active unit members are delivered the memo, and the unit head can coordinate its own staff.</p>
              {units.length === 0 ? <p className="text-xs text-ink-soft">No units available.</p> : (
                <div className="max-h-48 space-y-1 overflow-auto rounded-lg border border-surface-line p-2">
                  {units.map((unit) => (
                    <label key={unit.id} className="flex items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-surface">
                      <input
                        type="checkbox"
                        checked={recipientUnitIds.includes(unit.id)}
                        onChange={(e) => setRecipientUnitIds((ids) => e.target.checked ? [...ids, unit.id] : ids.filter((id) => id !== unit.id))}
                      />
                      <span><b>{unit.name}</b>{unit.department_name ? <span className="text-ink-soft"> — {unit.department_name}</span> : null}</span>
                    </label>
                  ))}
                </div>
              )}
              {unitsError && <p role="alert" className="mt-2 text-sm text-red-700">Could not load units: {errorText(unitsError)}</p>}
            </fieldset>
          )}

          {showDistribution && (
            <section className="mt-5 space-y-4 rounded-lg border border-surface-line p-3">
              <div>
                <h3 className="text-sm font-bold">CC</h3>
                <p className="mb-2 text-xs text-ink-soft">CC recipients receive the memo and appear on its printed CC list.</p>
                <UserPicker value={cc} onChange={setCc} excludeIds={[...thru, ...to].map((user) => user.id)} placeholder="Select people to CC..." />
              </div>

              <div>
                <h3 className="text-sm font-bold">Distribution list</h3>
                <p className="mb-3 text-xs text-ink-soft">Distribution is delivered to every active member and printed on the memo. Tick “Hide” to keep a target off other recipients’ copies; the sender and SuperAdmins still see the full list.</p>

                <div className="space-y-3">
                  <div>
                    <h4 className="mb-1 text-xs font-bold uppercase tracking-wide text-ink-soft">Individuals</h4>
                    <UserPicker
                      value={distributionIndividuals}
                      onChange={setDistributionIndividuals}
                      excludeIds={[...thru, ...to, ...cc].map((user) => user.id)}
                      placeholder="Add a person to the distribution..."
                    />
                    {distributionIndividuals.length > 0 && (
                      <ul className="mt-2 space-y-1">
                        {distributionIndividuals.map((person) => (
                          <li key={person.id} className="flex items-center gap-2 rounded border border-surface-line bg-surface px-2 py-1 text-sm">
                            <span className="flex-1">{person.name}</span>
                            <label className="flex items-center gap-1 text-xs text-ink-soft">
                              <input type="checkbox" checked={isHidden('user', person.id)} onChange={() => toggleHidden('user', person.id)} />
                              Hide
                            </label>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div>
                    <h4 className="mb-1 text-xs font-bold uppercase tracking-wide text-ink-soft">Faculties</h4>
                    {faculties.length === 0 ? <p className="text-xs text-ink-soft">No faculties available.</p> : (
                      <div className="max-h-44 space-y-1 overflow-auto rounded-lg border border-surface-line p-2">
                        {faculties.map((faculty) => (
                          <div key={faculty.id} className="flex items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-surface">
                            <label className="flex flex-1 items-center gap-2">
                              <input
                                type="checkbox"
                                checked={distributionFacultyIds.includes(faculty.id)}
                                onChange={(e) => setDistributionFacultyIds((ids) => e.target.checked ? [...ids, faculty.id] : ids.filter((id) => id !== faculty.id))}
                              />
                              <span><b>{faculty.name}</b>{faculty.code ? <span className="text-ink-soft"> ({faculty.code})</span> : null}</span>
                            </label>
                            {distributionFacultyIds.includes(faculty.id) && (
                              <label className="flex items-center gap-1 text-xs text-ink-soft">
                                <input type="checkbox" checked={isHidden('faculty', faculty.id)} onChange={() => toggleHidden('faculty', faculty.id)} />
                                Hide
                              </label>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                    {facultiesError && <p role="alert" className="mt-2 text-sm text-red-700">Could not load faculties: {errorText(facultiesError)}</p>}
                  </div>

                  <div>
                    <h4 className="mb-1 text-xs font-bold uppercase tracking-wide text-ink-soft">Units</h4>
                    {units.length === 0 ? <p className="text-xs text-ink-soft">No units available.</p> : (
                      <div className="max-h-44 space-y-1 overflow-auto rounded-lg border border-surface-line p-2">
                        {units.map((unit) => (
                          <div key={unit.id} className="flex items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-surface">
                            <label className="flex flex-1 items-center gap-2">
                              <input
                                type="checkbox"
                                checked={distributionUnitIds.includes(unit.id)}
                                onChange={(e) => setDistributionUnitIds((ids) => e.target.checked ? [...ids, unit.id] : ids.filter((id) => id !== unit.id))}
                              />
                              <span><b>{unit.name}</b>{unit.department_name ? <span className="text-ink-soft"> — {unit.department_name}</span> : null}</span>
                            </label>
                            {distributionUnitIds.includes(unit.id) && (
                              <label className="flex items-center gap-1 text-xs text-ink-soft">
                                <input type="checkbox" checked={isHidden('unit', unit.id)} onChange={() => toggleHidden('unit', unit.id)} />
                                Hide
                              </label>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </section>
          )}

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
        <button className="btn btn-primary" disabled={busy || (routing === 'peer' && !hasFinalAudience)} onClick={send}>{routing === 'global' ? 'Send to all staff' : 'Send memo'}</button>
      </div>
    </Dialog>
  );
}
