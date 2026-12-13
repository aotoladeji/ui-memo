import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/shared/api';
import { SendDialog } from '@/features/memo-viewer/components/SendDialog';

vi.mock('@/shared/UserPicker', () => ({
  UserPicker: ({ value, onChange, placeholder }: {
    value: { id: number; name: string }[];
    onChange: (users: { id: number; name: string }[]) => void;
    placeholder?: string;
  }) => {
    const id = placeholder === 'Select people to CC...' ? 3
      : placeholder === 'Add a person to the distribution...' ? 4
        : 2;
    return (
      <button type="button" onClick={() => onChange([...value, { id, name: `User ${id}` }])}>
        {placeholder ?? 'Choose recipient'}
      </button>
    );
  },
}));

afterEach(() => vi.restoreAllMocks());

function renderDialog() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>
    <SendDialog open onClose={() => {}} memoId={1} routing="peer" isTemplate onSent={() => {}} />
  </QueryClientProvider>);
}

describe('SendDialog distribution', () => {
  it('sends CC recipients and faculty/unit/individual distribution targets with hidden flags', async () => {
    vi.spyOn(api, 'get').mockImplementation(async (url) => {
      if (url === '/units') return { data: [{ id: 10, name: 'Registry', department_name: 'Administration' }] };
      if (url === '/faculties') return { data: [{ id: 20, name: 'Science', code: 'SCI' }] };
      return { data: [] };
    });
    const post = vi.spyOn(api, 'post').mockResolvedValue({ data: {} });

    renderDialog();

    fireEvent.click(screen.getByRole('button', { name: 'Choose recipient' }));
    fireEvent.click(screen.getByRole('button', { name: 'Select people to CC...' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add a person to the distribution...' }));

    const distributionSection = screen.getByRole('heading', { name: 'Distribution list' }).closest('section')!;
    fireEvent.click(within(distributionSection).getByRole('checkbox', { name: 'Hide' }));
    fireEvent.click(await within(distributionSection).findByRole('checkbox', { name: /Science/ }));
    fireEvent.click(within(distributionSection).getByRole('checkbox', { name: /Registry/ }));

    fireEvent.click(screen.getByRole('button', { name: 'Send memo' }));

    await waitFor(() => expect(post).toHaveBeenCalledWith('/memos/1/send', {
      recipient_ids: [2],
      thru_user_ids: [],
      editor_ids: [],
      cc_user_ids: [3],
      distribution: [
        { target_type: 'faculty', target_id: 20, hidden: false },
        { target_type: 'unit', target_id: 10, hidden: false },
        { target_type: 'user', target_id: 4, hidden: true },
      ],
    }));
  });

  it('does not offer distribution or CC on non-template memos', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({ data: [] });
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <SendDialog open onClose={() => {}} memoId={1} routing="peer" isTemplate={false} onSent={() => {}} />
    </QueryClientProvider>);

    expect(screen.queryByRole('heading', { name: 'Distribution list' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Select people to CC...' })).toBeNull();
  });
});
