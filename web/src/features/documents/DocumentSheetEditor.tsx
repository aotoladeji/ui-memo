import { useState } from 'react';
import { Bold, Italic, Plus, Strikethrough, Trash2, Underline } from 'lucide-react';

export interface SheetCellObject {
  value: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  fontFamily?: string;
  fontSize?: number;
  color?: string;
  background?: string;
  align?: 'left' | 'center' | 'right';
}
export type SheetCell = string | SheetCellObject;
export type SheetRows = SheetCell[][];

const FONTS = ['Times New Roman', 'Arial', 'Calibri', 'Georgia', 'Courier New', 'Verdana', 'Tahoma', 'Trebuchet MS'];
const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32];
const FORMAT_KEYS = ['bold', 'italic', 'underline', 'strike', 'fontFamily', 'fontSize', 'color', 'background', 'align'] as const;
type FormatKey = typeof FORMAT_KEYS[number];

function parseSheet(content: string): SheetRows {
  try {
    const parsed = JSON.parse(content || '{"rows":[]}');
    const rows = Array.isArray(parsed?.rows) ? parsed.rows : [];
    const normalized = rows.map((row: unknown) => Array.isArray(row)
      ? row.map((cell) => normalizeCell(cell))
      : [normalizeCell(row)]);
    return normalized.length ? normalized : [['']];
  } catch { return [['']]; }
}

function normalizeCell(cell: unknown): SheetCell {
  if (cell && typeof cell === 'object' && !Array.isArray(cell)) {
    const source = cell as Record<string, unknown>;
    const value = String(source.value ?? source.text ?? '');
    const normalized: SheetCellObject = { value };
    if (source.bold === true) normalized.bold = true;
    if (source.italic === true) normalized.italic = true;
    if (source.underline === true) normalized.underline = true;
    if (source.strike === true || source.strikethrough === true) normalized.strike = true;
    if (typeof source.fontFamily === 'string') normalized.fontFamily = source.fontFamily;
    if (typeof source.font_family === 'string') normalized.fontFamily = source.font_family;
    if (typeof source.fontSize === 'number') normalized.fontSize = source.fontSize;
    if (typeof source.font_size === 'number') normalized.fontSize = source.font_size;
    if (typeof source.color === 'string') normalized.color = source.color;
    if (typeof source.background === 'string') normalized.background = source.background;
    if (typeof source.backgroundColor === 'string') normalized.background = source.backgroundColor;
    if (source.align === 'left' || source.align === 'center' || source.align === 'right') normalized.align = source.align;
    return hasFormatting(normalized) ? normalized : value;
  }
  return String(cell ?? '');
}

function cellObject(cell: SheetCell): SheetCellObject { return typeof cell === 'string' ? { value: cell } : { ...cell, value: cell.value ?? '' }; }
function cellValue(cell: SheetCell): string { return typeof cell === 'string' ? cell : cell.value ?? ''; }
function hasFormatting(cell: SheetCellObject): boolean {
  return FORMAT_KEYS.some((key) => cell[key] !== undefined && cell[key] !== false && cell[key] !== '');
}

export function DocumentSheetEditor({ value, onChange, readOnly }: { value: string; onChange: (json: string) => void; readOnly?: boolean }) {
  const rows = parseSheet(value);
  const columnCount = Math.max(1, ...rows.map((row) => row.length));
  const padded = rows.map((row) => Array.from({ length: columnCount }, (_, i) => row[i] ?? ''));
  const [selectedRow, setSelectedRow] = useState(0);
  const [selectedColumn, setSelectedColumn] = useState(0);
  const target = { row: Math.min(selectedRow, padded.length - 1), column: Math.min(selectedColumn, columnCount - 1) };
  const selected = padded[target.row]?.[target.column] ? cellObject(padded[target.row][target.column]) : { value: '' };

  const emit = (next: SheetRows) => onChange(JSON.stringify({ rows: next }, null, 2));
  const copyRows = () => padded.map((row) => [...row]);
  const updateCell = (rowIndex: number, columnIndex: number, value: string) => {
    const next = copyRows();
    const current = cellObject(next[rowIndex][columnIndex]);
    next[rowIndex][columnIndex] = hasFormatting({ ...current, value }) ? { ...current, value } : value;
    emit(next);
  };
  const updateFormatting = (key: FormatKey, value: string | number | boolean) => {
    const next = copyRows();
    const current = cellObject(next[target.row][target.column]);
    const updated = { ...current, [key]: value };
    next[target.row][target.column] = hasFormatting(updated) ? updated : updated.value;
    emit(next);
  };
  const clearFormatting = () => {
    const next = copyRows();
    next[target.row][target.column] = cellValue(next[target.row][target.column]);
    emit(next);
  };

  const addRow = () => emit([...copyRows(), Array.from({ length: columnCount }, () => '')]);
  const addColumn = () => emit(padded.map((row) => [...row, '']));
  const removeRow = () => emit(padded.length > 1 ? padded.slice(0, -1).map((row) => [...row]) : [['']]);
  const removeColumn = () => emit(padded.map((row) => (row.length > 1 ? row.slice(0, -1) : [''])));

  return (
    <div className="rounded-lg border border-surface-line bg-white p-4">
      {!readOnly && (
        <>
          <div className="mb-3 flex flex-wrap gap-2">
            <button type="button" className="btn btn-ghost" onClick={addRow}><Plus size={14} /> Add row</button>
            <button type="button" className="btn btn-ghost" onClick={addColumn}><Plus size={14} /> Add column</button>
            <button type="button" className="btn btn-ghost" onClick={removeRow}><Trash2 size={14} /> Remove row</button>
            <button type="button" className="btn btn-ghost" onClick={removeColumn}><Trash2 size={14} /> Remove column</button>
          </div>

          <section className="mb-3 flex flex-wrap items-end gap-2 border-y border-surface-line py-3" aria-label="Cell formatting">
            <p className="mr-1 self-center text-xs font-bold">Cell {target.row + 1},{target.column + 1}</p>
            <button type="button" className={`btn btn-ghost px-2 ${selected.bold ? 'bg-brand-100' : ''}`} aria-label="Bold cell" aria-pressed={!!selected.bold} onClick={() => updateFormatting('bold', !selected.bold)}><Bold size={14} /></button>
            <button type="button" className={`btn btn-ghost px-2 ${selected.italic ? 'bg-brand-100' : ''}`} aria-label="Italic cell" aria-pressed={!!selected.italic} onClick={() => updateFormatting('italic', !selected.italic)}><Italic size={14} /></button>
            <button type="button" className={`btn btn-ghost px-2 ${selected.underline ? 'bg-brand-100' : ''}`} aria-label="Underline cell" aria-pressed={!!selected.underline} onClick={() => updateFormatting('underline', !selected.underline)}><Underline size={14} /></button>
            <button type="button" className={`btn btn-ghost px-2 ${selected.strike ? 'bg-brand-100' : ''}`} aria-label="Strikethrough cell" aria-pressed={!!selected.strike} onClick={() => updateFormatting('strike', !selected.strike)}><Strikethrough size={14} /></button>
            <label className="text-xs font-bold">Font<select className="field mt-1 px-2 py-1" aria-label="Cell font" value={selected.fontFamily ?? ''} onChange={(e) => updateFormatting('fontFamily', e.target.value)}><option value="">Default</option>{FONTS.map((font) => <option key={font} value={font}>{font}</option>)}</select></label>
            <label className="text-xs font-bold">Size<select className="field mt-1 px-2 py-1" aria-label="Cell font size" value={selected.fontSize ?? ''} onChange={(e) => updateFormatting('fontSize', Number(e.target.value) || 12)}><option value="">Default</option>{SIZES.map((size) => <option key={size} value={size}>{size}</option>)}</select></label>
            <label className="text-xs font-bold">Text<input type="color" aria-label="Cell text color" className="mt-1 block h-8 w-9" value={selected.color ?? '#000000'} onChange={(e) => updateFormatting('color', e.target.value)} /></label>
            <label className="text-xs font-bold">Fill<input type="color" aria-label="Cell fill color" className="mt-1 block h-8 w-9" value={selected.background ?? '#ffffff'} onChange={(e) => updateFormatting('background', e.target.value)} /></label>
            <label className="text-xs font-bold">Align<select className="field mt-1 px-2 py-1" aria-label="Cell alignment" value={selected.align ?? ''} onChange={(e) => updateFormatting('align', e.target.value)}><option value="">Default</option><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></select></label>
            <button type="button" className="btn btn-ghost" onClick={clearFormatting}>Clear cell formatting</button>
          </section>
        </>
      )}

      <div className="overflow-auto">
        <table className="min-w-full border-collapse text-sm" aria-label="Spreadsheet cells">
          <tbody>
            {padded.map((row, rowIndex) => (
              <tr key={rowIndex}>
                <th className="sticky left-0 border border-surface-line bg-surface px-2 py-1 text-xs text-ink-soft">{rowIndex + 1}</th>
                {row.map((cell, columnIndex) => {
                  const formatted = cellObject(cell);
                  const decoration = `${formatted.underline ? 'underline' : ''} ${formatted.strike ? 'line-through' : ''}`.trim() || 'none';
                  return (
                    <td key={columnIndex} className="min-w-28 border border-surface-line p-0">
                      {rowIndex === 0 && <span className="sr-only">Cell row 1 column {columnIndex + 1}</span>}
                      <input
                        aria-label={`Cell row ${rowIndex + 1} column ${columnIndex + 1}`}
                        className="w-full px-2 py-1.5 outline-none focus:ring-2 focus:ring-brand-500"
                        style={{
                          fontWeight: formatted.bold ? 700 : 400,
                          fontStyle: formatted.italic ? 'italic' : 'normal',
                          textDecoration: decoration,
                          fontFamily: formatted.fontFamily || undefined,
                          fontSize: formatted.fontSize ? `${formatted.fontSize}pt` : undefined,
                          color: formatted.color || undefined,
                          backgroundColor: formatted.background || 'transparent',
                          textAlign: formatted.align || 'left',
                        }}
                        value={cellValue(cell)}
                        readOnly={readOnly}
                        onFocus={() => { setSelectedRow(rowIndex); setSelectedColumn(columnIndex); }}
                        onClick={() => { setSelectedRow(rowIndex); setSelectedColumn(columnIndex); }}
                        onChange={(e) => updateCell(rowIndex, columnIndex, e.target.value)}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-ink-soft">{padded.length} rows × {columnCount} columns · Per-cell bold, italic, underline, strikethrough, font, size, colour, fill, alignment · XLSX export preserves formatting; CSV contains values · Advanced formulas, charting and macros are not included.</p>
    </div>
  );
}
