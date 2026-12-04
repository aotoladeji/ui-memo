import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { X } from 'lucide-react';
import { api } from './api';
import type { UserLite } from './types';

/** Search-as-you-type staff picker. value = selected users (kept as objects so chips can show names). */
export function UserPicker({ value, onChange, single, placeholder = 'Search name or staff no.', excludeIds = [] }:
  { value: UserLite[]; onChange: (v: UserLite[]) => void; single?: boolean; placeholder?: string; excludeIds?: number[] }) {
  const [q, setQ] = useState('');
  const { data = [] } = useQuery({
    queryKey: ['user-search', q], enabled: q.length >= 2,
    queryFn: async () => (await api.get<UserLite[]>('/users/search', { params: { q } })).data,
  });
  const selectedIds = new Set([...value.map((user) => user.id), ...excludeIds]);
  const available = data.filter((user) => !selectedIds.has(user.id));
  const pick = (u: UserLite) => {
    if (selectedIds.has(u.id)) return;
    onChange(single ? [u] : [...value, u]);
    setQ('');
  };
  return (
    <div>
      <div className="mb-2 flex flex-wrap gap-2">
        {value.map((u) => (
          <span key={u.id} className="inline-flex items-center gap-1 rounded-full bg-brand-100 px-3 py-1 text-sm">
            {u.name}
            <button type="button" aria-label={`Remove ${u.name}`} onClick={() => onChange(value.filter((v) => v.id !== u.id))}><X size={14} /></button>
          </span>
        ))}
      </div>
      <input className="field" value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} aria-label="Find staff" />
      {q.length >= 2 && (
        <ul className="mt-1 max-h-48 overflow-auto rounded-lg border border-surface-line bg-white">
          {available.length === 0 && <li className="px-3 py-2 text-sm text-ink-soft">No unselected staff match “{q}”.</li>}
          {available.map((u) => (
            <li key={u.id}>
              <button type="button" className="flex w-full flex-col px-3 py-2 text-left text-sm hover:bg-brand-50" onClick={() => pick(u)}>
                <span className="font-bold">{u.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
