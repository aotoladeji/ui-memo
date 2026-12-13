import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/shared/api';
import MemoListPage from '@/features/inbox/MemoListPage';
import { SendDialog } from '@/features/memo-viewer/components/SendDialog';
import { Contributions } from '@/features/memo-viewer/components/Contributions';

vi.mock('@/shared/UserPicker', () => ({
  UserPicker: ({ onChange }: { onChange: (users: { id: number; name: string }[]) => void }) =>
    <button type="button" onClick={() => onChange([{ id: 2, name: 'Recipient' }])}>Choose recipient</button>,
}));

afterEach(() => vi.restoreAllMocks());

function renderWithProviders(element: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><MemoryRouter>{element}</MemoryRouter></QueryClientProvider>);
}

describe('memo filtering and contributions', () => {
  it('sends calendar and unit filters to the server and displays the total', async () => {
    const get = vi.spyOn(api, 'get').mockImplementation(async (url) => ({
      data: url === '/units' ? [{ id: 7, name: 'Registry', department_name: 'Administration' }] :
        { data: [], meta: { current_page: 1, last_page: 2, per_page: 20, total: 25, from: 1, to: 20 } },
    }));
    renderWithProviders(<MemoListPage box="sent" />);
    await screen.findByText('25 memos total');
    expect(screen.queryByLabelText('Period')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    fireEvent.change(screen.getByLabelText('Period'), { target: { value: 'month' } });
    fireEvent.change(screen.getByLabelText('Date in selected period'), { target: { value: '2026-06-15' } });
    fireEvent.change(screen.getByLabelText('Filter by'), { target: { value: 'unit' } });
    fireEvent.change(screen.getByLabelText('Recipient unit'), { target: { value: '7' } });
    await waitFor(() => expect(get).toHaveBeenCalledWith('/memos', expect.objectContaining({
      params: expect.objectContaining({ box: 'sent', period: 'month', date: '2026-06-15', unit_id: '7' }),
    })));
    fireEvent.click(screen.getByRole('button', { name: 'Filters (2)' }));
    expect(screen.getByLabelText('Active filters').textContent).toContain('Registry');
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(get).toHaveBeenLastCalledWith('/memos', { params: { box: 'sent', page: 1, per_page: 20 } }));
  });

  it('filters inbox by a sender and clears that selection when switching to units', async () => {
    const get = vi.spyOn(api, 'get').mockImplementation(async (url) => ({
      data: url === '/units' ? [{ id: 7, name: 'Registry', department_name: 'Administration' }] :
        { data: [], meta: { current_page: 1, last_page: 1, per_page: 20, total: 0, from: null, to: null } },
    }));
    renderWithProviders(<MemoListPage box="inbox" />);
    await screen.findByText('0 memos total');
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    fireEvent.change(screen.getByLabelText('Filter by'), { target: { value: 'person' } });
    fireEvent.click(screen.getByText('Choose recipient'));
    await waitFor(() => expect(get).toHaveBeenLastCalledWith('/memos', { params: { box: 'inbox', page: 1, per_page: 20, user_id: 2 } }));
    fireEvent.change(screen.getByLabelText('Filter by'), { target: { value: 'unit' } });
    fireEvent.change(screen.getByLabelText('Sender unit'), { target: { value: '7' } });
    await waitFor(() => expect(get).toHaveBeenLastCalledWith('/memos', { params: { box: 'inbox', page: 1, per_page: 20, unit_id: '7' } }));
  });

  it('grants editing only to explicitly selected recipients when sending', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({ data: {} });
    renderWithProviders(<SendDialog open onClose={() => {}} memoId={1} routing="peer" isTemplate onSent={() => {}} />);
    fireEvent.click(screen.getAllByText('Choose recipient')[1]);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Recipient' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send memo' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/memos/1/send', {
      recipient_ids: [2], thru_user_ids: [], editor_ids: [2], cc_user_ids: [], distribution: [],
    }));
  });

  it('submits a separate working draft for review', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({ data: [{ id: 9, editor_id: 2, editor_name: 'Recipient', status: 'draft', subject: 'Original', body: 'Original body', revised_memo_id: null }] });
    const put = vi.spyOn(api, 'put').mockResolvedValue({ data: { message: 'Contribution sent back for review.' } });
    renderWithProviders(<Contributions memoId={1} userId={2} />);
    fireEvent.click(screen.getByRole('button', { name: 'Contributions' }));
    const body = await screen.findByLabelText('Memo body');
    fireEvent.change(body, { target: { value: 'New contribution' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send back for review' }));
    await waitFor(() => expect(put).toHaveBeenCalledWith('/memos/1/contributions/9', {
      subject: 'Original', body: 'New contribution', submit: true,
    }));
  });

  it('lets the sender refine a returned contribution before creating a new draft', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({ data: [{ id: 9, editor_id: 2, editor_name: 'Recipient', status: 'submitted', subject: 'Proposed', body: 'Draft body', revised_memo_id: null }] });
    const post = vi.spyOn(api, 'post').mockResolvedValue({ data: { id: 12 } });
    renderWithProviders(<Contributions memoId={1} userId={1} />);
    fireEvent.click(screen.getByRole('button', { name: 'Contributions' }));
    fireEvent.change(await screen.findByLabelText('Memo body'), { target: { value: 'Reviewed body' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create revised draft' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/memos/1/contributions/9/accept', expect.objectContaining({
      subject: 'Proposed', body: 'Reviewed body', page_count: 1,
    })));
  });
});
