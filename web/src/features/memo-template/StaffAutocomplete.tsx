import { useState, useRef, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/shared/api';

interface UserLite {
  id: number;
  name: string;
  unit_id: number | null;
  title?: string | null;
  position?: string | null;
  designation?: string | null;
  unit_name?: string | null;
}

interface StaffAutocompleteProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  label: string;
  required?: boolean;
}

const POSITION_LABELS: Record<string, string> = { HOD: 'Head of Department', Dean: 'Dean', VC: 'Vice-Chancellor', DVC: 'Deputy Vice-Chancellor', Registrar: 'Registrar', Bursar: 'Bursar', Director: 'Director' };
const designationOf = (user: UserLite): string => (user.position ? (POSITION_LABELS[user.position] ?? user.position) : '') || user.designation || '';

export function StaffAutocomplete({ value, onChange, placeholder, label, required }: StaffAutocompleteProps) {
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [inputValue, setInputValue] = useState(value);
  const wrapperRef = useRef<HTMLDivElement>(null);

  // Search for users when typing
  const { data: suggestions = [] } = useQuery({
    queryKey: ['user-search', inputValue],
    enabled: inputValue.length >= 2 && showSuggestions,
    queryFn: async () => (await api.get<UserLite[]>('/users/search', { params: { q: inputValue } })).data,
  });

  // Sync external value changes
  useEffect(() => {
    setInputValue(value);
  }, [value]);

  // Close suggestions when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleInputChange = (val: string) => {
    setInputValue(val);
    onChange(val);
    setShowSuggestions(val.length >= 2);
  };

  const selectSuggestion = (user: UserLite, insertion: 'name' | 'designation') => {
    const formatted = insertion === 'designation' ? (designationOf(user) || user.name) : user.name;
    setInputValue(formatted);
    onChange(formatted);
    setShowSuggestions(false);
  };

  return (
    <div ref={wrapperRef} className="relative">
      <label className="block text-sm font-bold">
        {label}
        <input
          className="field mt-1"
          value={inputValue}
          onChange={(e) => handleInputChange(e.target.value)}
          onFocus={() => inputValue.length >= 2 && setShowSuggestions(true)}
          placeholder={placeholder}
          required={required}
          maxLength={255}
          autoComplete="off"
        />
      </label>

      {showSuggestions && suggestions.length > 0 && (
        <ul className="absolute z-10 mt-1 max-h-60 w-full overflow-auto rounded-lg border border-surface-line bg-white shadow-lg">
          {suggestions.map((user) => {
            const designation = designationOf(user);
            return (
              <li key={user.id} className="border-b border-surface-line last:border-0">
                <div className="px-4 pt-2 text-sm"><span className="font-bold">{user.name}</span>{designation ? <span className="block text-xs text-ink-soft">{designation}</span> : null}</div>
                <div className="flex flex-wrap gap-1 px-2 pb-2">
                  <button type="button" className="rounded px-2 py-1 text-left text-xs font-bold hover:bg-brand-50" onClick={() => selectSuggestion(user, 'name')}>Insert individual name</button>
                  {designation && <button type="button" className="rounded px-2 py-1 text-left text-xs font-bold hover:bg-brand-50" onClick={() => selectSuggestion(user, 'designation')}>Insert designation</button>}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {showSuggestions && inputValue.length >= 2 && suggestions.length === 0 && (
        <div className="absolute z-10 mt-1 w-full rounded-lg border border-surface-line bg-white px-4 py-2 text-sm text-ink-soft shadow-lg">
          No staff members found. You can still type manually.
        </div>
      )}
    </div>
  );
}
