import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { matchRoutes, MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { routes } from '@/app/router';
import AppLayout from '@/app/layouts/AppLayout';
import { useAuth } from '@/features/auth/authStore';
import { DocumentRichTextEditor } from '@/features/documents/DocumentRichTextEditor';
import { DocumentSheetEditor } from '@/features/documents/DocumentSheetEditor';

describe('Documents workspace', () => {
  it('registers the Documents tab route', () => {
    expect(matchRoutes(routes, '/documents')).not.toBeNull();
  });

  it('shows the Documents navigation tab for every account role', () => {
    for (const role of ['super_admin', 'admin', 'unit_head', 'principal_officer', 'staff'] as const) {
      useAuth.setState({
        me: { id: 1, name: 'User', email: 'u@t.test', role, unit_id: null, is_executive: false, can_send_global_broadcast: false },
        ready: true,
      });
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const { unmount } = render(<QueryClientProvider client={client}><MemoryRouter><AppLayout /></MemoryRouter></QueryClientProvider>);
      expect(screen.getByRole('link', { name: /Documents/i })).toBeTruthy();
      unmount();
    }
  });

  it('provides Word-style formatting controls and read-only rendering', async () => {
    const user = userEvent.setup();
    const execCommand = vi.fn();
    Object.defineProperty(document, 'execCommand', { value: execCommand, configurable: true });
    const onChange = vi.fn();
    const { unmount } = render(<DocumentRichTextEditor value="<p>Hello</p>" onChange={onChange} />);

    expect(screen.getByRole('textbox', { name: 'Document content' })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Font' })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Font size' })).toBeTruthy();
    expect(screen.getByLabelText('Font color')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Bold' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Italic' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Underline' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Strikethrough' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Insert table' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Insert link' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Insert image' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Insert image URL' })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Insert shape' })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Bold' }));
    expect(execCommand).toHaveBeenCalledWith('bold', false, undefined);

    await user.selectOptions(screen.getByRole('combobox', { name: 'Insert shape' }), 'box');
    expect(execCommand).toHaveBeenCalledWith('insertHTML', false, expect.stringContaining('<rect'));
    expect(execCommand).toHaveBeenCalledWith('insertHTML', false, expect.stringContaining('stroke-width="2"'));

    await user.upload(screen.getByLabelText('Image file'), new File(['image'], 'pixel.png', { type: 'image/png' }));
    expect(execCommand).toHaveBeenCalledWith('insertHTML', false, expect.stringContaining('data:image/png;base64,'));
    unmount();

    render(<DocumentRichTextEditor value="<p><strong>Safe</strong></p>" onChange={onChange} readOnly />);
    expect(screen.queryByRole('toolbar', { name: 'Word formatting' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Bold' })).toBeNull();
  });

  it('resizes, rotates and moves document objects by click-and-drag handles', async () => {
    const { container } = render(<DocumentRichTextEditor value={'<div class="document-object" style="width:240px;height:120px;transform:rotate(0deg);margin:8px;display:inline-block;"></div>'} onChange={() => {}} />);
    const object = container.querySelector('.document-object')! as HTMLElement;
    object.getBoundingClientRect = () => ({ left: 0, top: 0, width: 240, height: 120, right: 240, bottom: 120, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;

    const sendPointer = (target: EventTarget, type: string, clientX: number, clientY: number) => {
      const event = new MouseEvent(type, { clientX, clientY, bubbles: true, cancelable: true });
      act(() => { target.dispatchEvent(event); });
    };

    // Select the object first.
    fireEvent.click(object);
    sendPointer(screen.getByRole('button', { name: 'Drag to resize' }), 'pointerdown', 240, 120);
    sendPointer(window, 'pointermove', 290, 150);
    sendPointer(window, 'pointerup', 290, 150);
    expect(object.style.width).toBe('290px');
    expect(object.style.height).toBe('150px');

    object.style.transform = 'rotate(0deg)';
    sendPointer(screen.getByRole('button', { name: 'Drag to rotate' }), 'pointerdown', 120, -20);
    sendPointer(window, 'pointermove', 236, 60);
    sendPointer(window, 'pointerup', 236, 60);
    expect(object.style.transform).toBe('rotate(90deg)');

    sendPointer(screen.getByRole('button', { name: 'Drag to move' }), 'pointerdown', 10, 10);
    sendPointer(window, 'pointermove', 40, 35);
    sendPointer(window, 'pointerup', 40, 35);
    expect(object.style.position).toBe('relative');
    expect(object.style.left).toBe('30px');
    expect(object.style.top).toBe('25px');
  });

  it('applies per-cell text formatting, fonts, size, colours, fill and alignment', async () => {
    const user = userEvent.setup();
    let value = JSON.stringify({ rows: [['Total', '12']] });
    const onChange = (next: string) => { value = next; rerender(<DocumentSheetEditor value={value} onChange={onChange} />); };
    const { rerender } = render(<DocumentSheetEditor value={value} onChange={onChange} />);

    await user.click(screen.getByRole('textbox', { name: 'Cell row 1 column 1' }));
    await user.click(screen.getByRole('button', { name: 'Bold cell' }));
    await user.click(screen.getByRole('button', { name: 'Italic cell' }));
    await user.click(screen.getByRole('button', { name: 'Underline cell' }));
    await user.click(screen.getByRole('button', { name: 'Strikethrough cell' }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Cell font' }), 'Arial');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Cell font size' }), '14');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Cell alignment' }), 'center');
    fireEvent.change(screen.getByLabelText('Cell text color'), { target: { value: '#ff0000' } });
    fireEvent.change(screen.getByLabelText('Cell fill color'), { target: { value: '#ffff00' } });

    const cell = JSON.parse(value).rows[0][0];
    expect(cell).toMatchObject({
      value: 'Total', bold: true, italic: true, underline: true, strike: true,
      fontFamily: 'Arial', fontSize: 14, color: '#ff0000', background: '#ffff00', align: 'center',
    });
    const renderedCell = screen.getByRole('textbox', { name: 'Cell row 1 column 1' }) as HTMLInputElement;
    expect(renderedCell.style.fontWeight).toBe('700');
    expect(renderedCell.style.fontStyle).toBe('italic');
    expect(renderedCell.style.textDecoration).toContain('underline');
    expect(renderedCell.style.textDecoration).toContain('line-through');
    expect(renderedCell.style.fontFamily).toContain('Arial');
    expect(renderedCell.style.textAlign).toBe('center');

    await user.click(screen.getByRole('button', { name: 'Clear cell formatting' }));
    expect(JSON.parse(value).rows[0][0]).toBe('Total');
  });

  it('selects inserted images/shapes and applies resize, rotation, wrapping, alignment and text beside', async () => {
    const user = userEvent.setup();
    const { container } = render(<DocumentRichTextEditor value={'<div class="document-object document-shape" style="width:240px;height:120px;transform:rotate(10deg);float:none;vertical-align:middle"><svg viewBox="0 0 240 120"></svg></div>'} onChange={() => {}} />);
    const object = container.querySelector('.document-object')!;
    await user.click(object);

    expect(screen.getByRole('region', { name: 'Image and shape tools' })).toBeTruthy();
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Width (px)' }), { target: { value: '320' } });
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Height (px)' }), { target: { value: '180' } });
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Rotation (°)' }), { target: { value: '45' } });
    await user.selectOptions(screen.getByRole('combobox', { name: 'Wrapping' }), 'left');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Vertical alignment' }), 'top');

    const style = (object as HTMLElement).style;
    expect(style.width).toBe('320px');
    expect(style.height).toBe('180px');
    expect(style.transform).toBe('rotate(45deg)');
    expect(style.float).toBe('left');
    expect(style.verticalAlign).toBe('top');

    const insertedText = container.querySelector('.document-object-text');
    await user.click(screen.getByRole('button', { name: 'Insert text beside' }));
    expect(object.nextSibling?.textContent).toContain('Text');
    expect(insertedText === null).toBe(true); // insertion creates text, not a pre-existing node
  });

  it('edits spreadsheet cells and supports adding rows and columns', async () => {
    const user = userEvent.setup();
    let value = JSON.stringify({ rows: [['Item', 'Cost'], ['Paper', '12']] });
    const onChange = (next: string) => { value = next; rerender(<DocumentSheetEditor value={value} onChange={onChange} />); };
    const { rerender } = render(<DocumentSheetEditor value={value} onChange={onChange} />);

    await user.clear(screen.getByRole('textbox', { name: 'Cell row 1 column 1' }));
    await user.type(screen.getByRole('textbox', { name: 'Cell row 1 column 1' }), 'Product');
    expect(JSON.parse(value).rows[0][0]).toBe('Product');

    await user.click(screen.getByRole('button', { name: 'Add row' }));
    expect(JSON.parse(value).rows).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: 'Add column' }));
    expect(JSON.parse(value).rows[0]).toHaveLength(3);
  });
});
