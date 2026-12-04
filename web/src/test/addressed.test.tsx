import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AxiosResponse } from 'axios';
import { api } from '@/shared/api';
import type { Minute, Note } from '@/shared/types';
import { useAuth } from '@/features/auth/authStore';
import { useEditor } from '@/features/memo-viewer/store/editorStore';
import { NoteLayer } from '@/features/memo-viewer/components/layers/NoteLayer';
import { MinuteLayer } from '@/features/memo-viewer/components/layers/MinuteLayer';

const note: Note = {
  id: 1, memo_id: 1, page_number: 1, x: 0.5, y: 0.5, body: 'Note body',
  classification: 'standard', requires_action: false, status: 'open',
  author_id: 1, assigned_to: null, color: '#ffff00',
};
const minute: Minute = {
  id: 2, memo_id: 1, page_number: 1, x: 0.5, y: 0.5, body: 'Minute body',
  classification: 'standard', author_id: 1, created_at: '2026-01-01T00:00:00Z', color: '#ffffff',
};

afterEach(() => vi.restoreAllMocks());

describe('note and minute addressees', () => {
  it.each(['note', 'minute'] as const)('saves the %s addressee on Enter and shows the profile name', async (kind) => {
    useAuth.setState({ me: { id: 1, name: 'Oladeji Olumide', email: 'user@example.test', role: 'staff', unit_id: null, is_executive: false, can_send_global_broadcast: false }, ready: true });
    useEditor.getState().init({
      memoId: 1, routeId: 1, readOnly: false, annotations: [], notes: kind === 'note' ? [note] : [],
      replies: [], minutes: kind === 'minute' ? [minute] : [], minuteReplies: [], authors: {},
    });
    const item = kind === 'note' ? note : minute;
    const patch = vi.spyOn(api, 'patch').mockResolvedValue({ data: { ...item, addressed_to: 'The Registrar' } } as AxiosResponse);
    render(kind === 'note' ? <NoteLayer page={1} width={600} height={800} /> : <MinuteLayer page={1} width={600} height={800} />);

    expect(screen.getByText('From: Oladeji Olumide')).toBeTruthy();
    fireEvent.click(screen.getByText('Addressed to'));
    const input = screen.getByPlaceholderText('Addressed to');
    fireEvent.change(input, { target: { value: 'The Registrar' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(screen.getByText('The Registrar')).toBeTruthy());
    expect(patch).toHaveBeenCalledWith(`/${kind === 'note' ? 'notes/1' : 'minutes/2'}`, { addressed_to: 'The Registrar', route_id: 1 });
  });
});
