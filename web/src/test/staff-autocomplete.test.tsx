import { useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/shared/api';
import { StaffAutocomplete } from '@/features/memo-template/StaffAutocomplete';

function Harness() {
  const [value, setValue] = useState('');
  return <StaffAutocomplete label="Addressed to" value={value} onChange={setValue} />;
}

function renderHarness() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><Harness /></QueryClientProvider>);
}

afterEach(() => vi.restoreAllMocks());

const suggestion = (extra: Record<string, unknown> = {}) => ({
  id: 2, name: 'Tunde Bello', unit_id: 2, title: 'Mr', position: null, designation: 'Network Administrator', ...extra,
});

describe('StaffAutocomplete designation', () => {
  it('inserts the real designation instead of the honorific title', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({ data: [suggestion()] });
    renderHarness();

    const input = screen.getByLabelText('Addressed to') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Tunde' } });

    fireEvent.click(await screen.findByRole('button', { name: 'Insert designation' }));

    await waitFor(() => expect(input.value).toBe('Network Administrator'));
    expect(input.value).not.toBe('Mr');
  });

  it('does not offer a designation when only an honorific title is available', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({ data: [suggestion({ designation: null, title: 'Mrs' })] });
    renderHarness();

    fireEvent.change(screen.getByLabelText('Addressed to'), { target: { value: 'Tunde' } });

    await screen.findByText('Tunde Bello');
    expect(screen.queryByRole('button', { name: 'Insert designation' })).toBeNull();
  });
});
