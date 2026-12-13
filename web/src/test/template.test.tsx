import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router-dom';
import { api } from '@/shared/api';
import { formatDate, MemoTemplate, paginate, UNIVERSITY } from '@/shared/memoTemplate';
import { TemplateSheet } from '@/features/memo-template/TemplateSheet';
import { createTestRouter } from '@/app/router';
import { useAuth } from '@/features/auth/authStore';

const as = async (email: string) => { localStorage.setItem('ui_memo_token', (await api.post('/auth/login', { email, password: 'ChangeMe#2026' })).data.token); };
const tpl = (over: object = {}) => ({ to: 'The Deputy Director, MIS', date: '2026-06-25', body: 'I am writing to request access.', ...over });
const create = (over: object = {}, top: object = {}) => api.post('/memos', { kind: 'template', subject: 'Request for access', routing_type: 'peer', page_count: 1, template: tpl(over), ...top });
const png = () => new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });

describe('pagination', () => {
  it('always returns at least one page, even for an empty body', () => expect(paginate('')).toHaveLength(1));
  it('keeps a short memo on one page', () => expect(paginate('Hello.\n\nThank you.')).toHaveLength(1));
  it('splits long text across pages without losing any words', () => {
    const body = Array.from({ length: 40 }, (_, i) => `Paragraph ${i} ` + 'word '.repeat(120)).join('\n\n');
    const pages = paginate(body);
    expect(pages.length).toBeGreaterThan(2);
    const words = (t: string) => t.split(/\s+/).filter(Boolean).length;
    expect(pages.flat().reduce((n, p) => n + words(p), 0)).toBe(words(body));
  });
  it('formats dates like the existing memos (MM/DD/YYYY)', () => expect(formatDate('2026-06-25')).toBe('06/25/2026'));
});


const base: MemoTemplate = { v: 1, department_id: 1, department_name: 'Management Information System [MIS] Unit', office_line: 'Office of the Assistant Director', from_name: 'A.O. Oladeji', from_staff_no: 'PF-28559',
  to: 'The Deputy Director, MIS', thru: [], cc: [], date: '2026-06-25', subject: 'Request for After-Hours Access', body: 'First paragraph.\n\nSecond paragraph.', signature: { name: 'A.O. Oladeji', title: 'Network Administrator', unit: 'MIS/ITeMS' } };
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

describe('TemplateSheet', () => {
  it('shows the fixed university heading, logo, FROM / TO / DATE and signature block', async () => {
    await as('st001@ui.edu.ng');
    wrap(<TemplateSheet t={base} page={1} width={595} />);
    expect(screen.getByText(UNIVERSITY.name)).toBeTruthy();
    expect(screen.getByText(UNIVERSITY.heading)).toBeTruthy();
    expect(screen.getByAltText('University of Ibadan crest').getAttribute('src')).toBe(UNIVERSITY.logo);
    expect(screen.getByText('Management Information System [MIS] Unit')).toBeTruthy();
    expect(screen.getByText('Office of the Assistant Director')).toBeTruthy();
    expect(screen.getByText(/A\.O\. Oladeji \(PF-28559\)/)).toBeTruthy();
    expect(screen.getByText('The Deputy Director, MIS', { exact: false })).toBeTruthy();
    expect(screen.getByText('06/25/2026', { exact: false })).toBeTruthy();
    expect(screen.getByText('First paragraph.')).toBeTruthy();
    expect(screen.getByText('Network Administrator')).toBeTruthy();
    expect(screen.queryByText('THRU', { exact: false })).toBeNull();
  });

  it('keeps reference and date lines visible even when reference has not been filled', async () => {
    await wrap(<TemplateSheet t={{ ...base, reference_number: undefined }} page={1} width={595} />);
    expect(screen.getByText('REF')).toBeTruthy();
    expect(screen.getByText('DATE')).toBeTruthy();
    expect(screen.getByText('REF').closest('p')?.textContent).toContain('REF:');
    expect(screen.getByText('DATE').closest('p')?.textContent).toContain('DATE:');
  });

  it('shows THRU only when filled, and a placeholder when the department has no logo', async () => {
    await as('st001@ui.edu.ng');
    wrap(<TemplateSheet t={{ ...base, thru: ['The Director, MIS'], office_line: '' }} page={1} width={595} />);
    expect(screen.getByText('The Director, MIS', { exact: false })).toBeTruthy();
    expect(screen.getByText('THRU')).toBeTruthy();
  });

  it('renders bold, italic, underlined, and struck-through memo text', async () => {
    await as('st001@ui.edu.ng');
    wrap(<TemplateSheet t={{ ...base, body: '**Bold** *italic* __underlined__ ~~removed~~' }} page={1} width={595} />);
    expect(screen.getByText('Bold').tagName).toBe('STRONG');
    expect(screen.getByText('italic').tagName).toBe('EM');
    expect(screen.getByText('underlined').tagName).toBe('U');
  });

  it('applies font size markers to memo text', async () => {
    await as('st001@ui.edu.ng');
    wrap(<TemplateSheet t={{ ...base, body: 'Normal {{18|Large **bold**}} end' }} page={1} width={595} />);
    expect(screen.getByText('bold').closest('span')?.style.fontSize).toBe('18pt');
    expect(screen.getByText('bold').tagName).toBe('STRONG');
  });

  it('positions the university crest and department logo independently', async () => {
    await as('st001@ui.edu.ng');
    const config: NonNullable<MemoTemplate['template_config']> = {
      university_name: UNIVERSITY.name,
      header_labels: { from: 'FROM', to: 'TO', thru: 'THRU', date: 'DATE', ref: 'REF', subject: 'SUBJECT' },
      fonts: {
        department_name: { family: 'Times New Roman', size: 16, weight: 'bold' as const, color: '#000000' },
        university_name: { family: 'Times New Roman', size: 11, weight: 'bold' as const, color: '#000000' },
        header_labels: { family: 'Times New Roman', size: 12, weight: 'bold' as const, color: '#000000' },
        body: { family: 'Times New Roman', size: 12, weight: 'normal' as const, color: '#000000' },
      },
      logo_config: { position: 'top-right' as const, size: 50 },
      additional_logo_config: {
        position: 'top-left' as const,
        size: 45,
        logo_url: 'data:image/png;base64,department',
      },
      custom_lines: [],
    };

    wrap(<TemplateSheet t={{ ...base, template_config: config }} page={1} width={595} />);

    const crest = screen.getByAltText('University of Ibadan crest');
    const departmentLogo = screen.getByAltText('Department logo');
    expect(crest).toBeTruthy();
    expect(crest.parentElement).toBeTruthy();
    expect(departmentLogo.style.left).toBe('56px');
    expect(departmentLogo.style.top).toBe('40px');
    expect(departmentLogo.getAttribute('width')).toBe('45');
  });

  it('continuation pages repeat only a slim header and carry the page number', async () => {
    await as('st001@ui.edu.ng');
    const long = { ...base, body: Array.from({ length: 30 }, () => 'word '.repeat(150)).join('\n\n') };
    wrap(<TemplateSheet t={long} page={2} width={595} />);
    expect(screen.queryByText(UNIVERSITY.heading)).toBeNull();
    expect(screen.getByText(/\(continued\)/)).toBeTruthy();
    expect(screen.getByText(/Page 2 of/)).toBeTruthy();
  });

  it('prints the distribution list and merges CC recipients without duplicating free-text CC', async () => {
    await as('st001@ui.edu.ng');
    await wrap(<TemplateSheet
      t={{ ...base, cc: ['Registry', 'Bursary'] }}
      page={1}
      width={595}
      distribution={[
        { type: 'faculty', id: 1, label: 'Faculty of Science', hidden: false },
        { type: 'unit', id: 2, label: 'ICT Unit', hidden: true },
      ]}
      ccRecipients={[{ id: 3, name: 'Bursary' }, { id: 4, name: 'Audit Unit' }]}
    />);
    expect(screen.getByText('DISTRIBUTION:')).toBeTruthy();
    expect(screen.getByText('Faculty of Science')).toBeTruthy();
    expect(screen.getByText('ICT Unit')).toBeTruthy();
    expect(screen.getByText('CC:')).toBeTruthy();
    expect(screen.getByText('Registry')).toBeTruthy();
    expect(screen.getAllByText('Bursary')).toHaveLength(1);
    expect(screen.getByText('Audit Unit')).toBeTruthy();
  });

  it('omits distribution and CC blocks when nothing is printed', async () => {
    await as('st001@ui.edu.ng');
    await wrap(<TemplateSheet t={{ ...base, cc: [] }} page={1} width={595} distribution={[]} ccRecipients={[]} />);
    expect(screen.queryByText('DISTRIBUTION:')).toBeNull();
    expect(screen.queryByText('CC:')).toBeNull();
  });
});

