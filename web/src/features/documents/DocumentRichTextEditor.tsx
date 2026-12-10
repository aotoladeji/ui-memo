import { useEffect, useRef, useState } from 'react';
import {
  AlignCenter, AlignLeft, AlignRight, Bold, ChevronDown, Code, Eraser, Image as ImageIcon,
  Italic, Link, List, ListOrdered, Minus, Printer, Redo2, Strikethrough, Table, Underline, Undo2,
} from 'lucide-react';

const FONTS = ['Times New Roman', 'Arial', 'Calibri', 'Georgia', 'Courier New', 'Verdana', 'Tahoma', 'Trebuchet MS'];
const SIZES = ['1', '2', '3', '4', '5', '6', '7'];

const attributeEscape = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

interface ObjectMetrics { width: number; height: number; rotation: number; float: string; verticalAlign: string }

const objectStyle = (width: number, height: number) =>
  `width:${width}px;height:${height}px;display:inline-block;margin:8px;transform:rotate(0deg);transform-origin:center;vertical-align:middle;max-width:none;`;

const findDocumentObject = (target: EventTarget | null): HTMLElement | null => {
  if (!(target instanceof Element)) return null;
  return target.closest('.document-object, img, svg') as HTMLElement | null;
};

const readRotation = (value: string): number => {
  const match = /rotate\((-?\d+(?:\.\d+)?)deg\)/.exec(value);
  return match ? Number(match[1]) : 0;
};

export function DocumentRichTextEditor({ value, onChange, readOnly }: { value: string; onChange: (html: string) => void; readOnly?: boolean }) {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedObject, setSelectedObject] = useState<HTMLElement | null>(null);
  const [metrics, setMetrics] = useState<ObjectMetrics>({ width: 240, height: 120, rotation: 0, float: 'none', verticalAlign: 'middle' });
  const [overlayRect, setOverlayRect] = useState<{ left: number; top: number; width: number; height: number } | null>(null);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    if (editor.innerHTML !== value) editor.innerHTML = value || '<p></p>';
  }, [value]);

  useEffect(() => {
    if (!selectedObject?.isConnected) return;
    const sync = () => syncObjectMetrics(selectedObject);
    window.addEventListener('resize', sync);
    window.addEventListener('scroll', sync, true);
    return () => { window.removeEventListener('resize', sync); window.removeEventListener('scroll', sync, true); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedObject]);

  const emit = () => onChange(editorRef.current?.innerHTML ?? '');

  const syncObjectMetrics = (object: HTMLElement) => {
    const rect = object.getBoundingClientRect();
    setMetrics({
      width: Math.max(1, Math.round(parseFloat(object.style.width) || rect.width || 1)),
      height: Math.max(1, Math.round(parseFloat(object.style.height) || rect.height || 1)),
      rotation: readRotation(object.style.transform || object.getAttribute('transform') || ''),
      float: object.style.float || 'none',
      verticalAlign: object.style.verticalAlign || 'middle',
    });
    setOverlayRect({ left: rect.left, top: rect.top, width: rect.width, height: rect.height });
  };

  const selectObject = (object: HTMLElement | null) => {
    setSelectedObject(object);
    if (object) syncObjectMetrics(object);
  };

  const updateObject = (key: keyof ObjectMetrics, value: string | number) => {
    if (!selectedObject?.isConnected) return;
    if (key === 'width') selectedObject.style.width = `${Math.max(1, Number(value) || 1)}px`;
    if (key === 'height') selectedObject.style.height = `${Math.max(1, Number(value) || 1)}px`;
    if (key === 'rotation') selectedObject.style.transform = `rotate(${Number(value) || 0}deg)`;
    if (key === 'float') selectedObject.style.float = String(value);
    if (key === 'verticalAlign') selectedObject.style.verticalAlign = String(value);
    if (key === 'float' && value !== 'none') selectedObject.style.display = 'inline-block';
    selectedObject.style.maxWidth = 'none';
    selectedObject.style.maxHeight = 'none';
    syncObjectMetrics(selectedObject);
    emit();
  };

  const insertTextBeside = () => {
    if (!selectedObject?.isConnected) return;
    selectedObject.insertAdjacentHTML('afterend', '&nbsp;Text&nbsp;');
    emit();
  };

  const startObjectDrag = (mode: 'resize' | 'rotate' | 'move', event: React.PointerEvent<HTMLButtonElement>) => {
    const object = selectedObject;
    if (!object?.isConnected) return;
    event.preventDefault(); event.stopPropagation();

    const rect = object.getBoundingClientRect();
    const startX = event.clientX;
    const startY = event.clientY;
    const startWidth = Math.max(1, parseFloat(object.style.width) || rect.width || 1);
    const startHeight = Math.max(1, parseFloat(object.style.height) || rect.height || 1);
    const startLeft = parseFloat(object.style.left) || 0;
    const startTop = parseFloat(object.style.top) || 0;
    const startRotation = readRotation(object.style.transform);
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const startAngle = Math.atan2(startY - centerY, startX - centerX) * 180 / Math.PI;

    const onMove = (moveEvent: PointerEvent) => {
      if (!object.isConnected) return;
      if (mode === 'resize') {
        const rotation = readRotation(object.style.transform) * Math.PI / 180;
        const dx = moveEvent.clientX - startX;
        const dy = moveEvent.clientY - startY;
        const localDx = dx * Math.cos(rotation) + dy * Math.sin(rotation);
        const localDy = -dx * Math.sin(rotation) + dy * Math.cos(rotation);
        object.style.width = `${Math.max(1, startWidth + localDx)}px`;
        object.style.height = `${Math.max(1, startHeight + localDy)}px`;
        object.style.maxWidth = 'none'; object.style.maxHeight = 'none';
      } else if (mode === 'rotate') {
        const angle = Math.atan2(moveEvent.clientY - centerY, moveEvent.clientX - centerX) * 180 / Math.PI;
        object.style.transform = `rotate(${startRotation + angle - startAngle}deg)`;
      } else {
        object.style.position = 'relative';
        object.style.left = `${startLeft + moveEvent.clientX - startX}px`;
        object.style.top = `${startTop + moveEvent.clientY - startY}px`;
      }
      syncObjectMetrics(object);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (object.isConnected) { syncObjectMetrics(object); emit(); }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const exec = (command: string, argument?: string) => {
    if (readOnly) return;
    editorRef.current?.focus();
    window.document.execCommand(command, false, argument);
    emit();
  };
  const insertHtml = (html: string) => exec('insertHTML', html);
  const insertTable = () => insertHtml(
    '<table><tbody>' + Array.from({ length: 3 }, () => '<tr>' + Array.from({ length: 3 }, () => '<td>&nbsp;</td>').join('') + '</tr>').join('') + '</tbody></table><p><br></p>',
  );

  const insertShape = (shape: string) => {
    const stroke = '#1f2937';
    const shapes: Record<string, { width: number; height: number; svg?: string; html?: string }> = {
      line: { width: 240, height: 40, svg: `<line x1="4" y1="20" x2="236" y2="20" stroke="${stroke}" stroke-width="2"/>` },
      box: { width: 240, height: 120, svg: `<rect x="4" y="4" width="232" height="112" fill="#dbeafe" stroke="${stroke}" stroke-width="2"/>` },
      rectangle: { width: 240, height: 120, svg: `<rect x="4" y="4" width="232" height="112" fill="none" stroke="${stroke}" stroke-width="2"/>` },
      ellipse: { width: 240, height: 120, svg: `<ellipse cx="120" cy="60" rx="112" ry="52" fill="none" stroke="${stroke}" stroke-width="2"/>` },
      circle: { width: 120, height: 120, svg: `<circle cx="60" cy="60" r="52" fill="none" stroke="${stroke}" stroke-width="2"/>` },
      arrow: { width: 240, height: 80, svg: `<line x1="4" y1="40" x2="216" y2="40" stroke="${stroke}" stroke-width="2"/><polygon points="216,32 236,40 216,48" fill="${stroke}"/>` },
      'text-box': { width: 240, height: 100, html: `<div style="width:100%;height:100%;box-sizing:border-box;padding:12px;border:2px solid ${stroke};">Text</div>` },
    };
    const chosen = shapes[shape];
    if (!chosen) return;
    const inner = chosen.svg
      ? `<svg width="100%" height="100%" viewBox="0 0 ${chosen.width} ${chosen.height}" xmlns="http://www.w3.org/2000/svg">${chosen.svg}</svg>`
      : chosen.html ?? '';
    insertHtml(`<div class="document-object document-shape document-shape-${attributeEscape(shape)}" style="${objectStyle(chosen.width, chosen.height)}">${inner}</div>&nbsp;`);
  };

  const insertImage = (source: string, alt: string) => {
    insertHtml(`<div class="document-object document-image" style="${objectStyle(240, 180)}"><img src="${attributeEscape(source)}" alt="${attributeEscape(alt)}" style="width:100%;height:100%;object-fit:contain;display:block;max-width:none;max-height:none;" /></div>&nbsp;`);
  };

  const insertImageFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const source = String(reader.result ?? '');
      if (source) insertImage(source, file.name);
    };
    reader.readAsDataURL(file);
  };

  const insertImageUrl = () => {
    const url = window.prompt('Image URL', 'https://');
    if (url) insertImage(url, 'Image');
  };

  if (readOnly) {
    return <div className="min-h-[55vh] bg-white p-8 text-sm leading-6" dangerouslySetInnerHTML={{ __html: value || '<p></p>' }} />;
  }

  return (
    <div className="overflow-hidden rounded-lg border border-surface-line bg-white">
      <div className="flex flex-wrap items-center gap-1 border-b border-surface-line bg-surface p-2" role="toolbar" aria-label="Word formatting">
        <button type="button" className="btn btn-ghost px-2" aria-label="Undo" title="Undo" onClick={() => exec('undo')}><Undo2 size={15} /></button>
        <button type="button" className="btn btn-ghost px-2" aria-label="Redo" title="Redo" onClick={() => exec('redo')}><Redo2 size={15} /></button>
        <span className="mx-1 h-6 w-px bg-surface-line" />

        <label className="sr-only" htmlFor="document-font-family">Font</label>
        <select id="document-font-family" className="field px-2 py-1 text-xs" aria-label="Font" onChange={(e) => exec('fontName', e.target.value)}>
          <option value="">Font</option>
          {FONTS.map((font) => <option key={font} value={font}>{font}</option>)}
        </select>
        <label className="sr-only" htmlFor="document-font-size">Font size</label>
        <select id="document-font-size" className="field px-2 py-1 text-xs" aria-label="Font size" onChange={(e) => exec('fontSize', e.target.value)}>
          <option value="">Size</option>
          {SIZES.map((size) => <option key={size} value={size}>{size}</option>)}
        </select>
        <label className="sr-only" htmlFor="document-block-style">Paragraph style</label>
        <select id="document-block-style" className="field px-2 py-1 text-xs" aria-label="Paragraph style" onChange={(e) => exec('formatBlock', e.target.value)}>
          <option value="p">Paragraph</option>
          <option value="h1">Heading 1</option>
          <option value="h2">Heading 2</option>
          <option value="h3">Heading 3</option>
          <option value="h4">Heading 4</option>
          <option value="blockquote">Quote</option>
          <option value="pre">Preformatted</option>
        </select>

        <button type="button" className="btn btn-ghost px-2" aria-label="Bold" title="Bold (Ctrl+B)" onClick={() => exec('bold')}><Bold size={15} /></button>
        <button type="button" className="btn btn-ghost px-2" aria-label="Italic" title="Italic (Ctrl+I)" onClick={() => exec('italic')}><Italic size={15} /></button>
        <button type="button" className="btn btn-ghost px-2" aria-label="Underline" title="Underline (Ctrl+U)" onClick={() => exec('underline')}><Underline size={15} /></button>
        <button type="button" className="btn btn-ghost px-2" aria-label="Strikethrough" title="Strikethrough" onClick={() => exec('strikeThrough')}><Strikethrough size={15} /></button>
        <button type="button" className="btn btn-ghost px-2" aria-label="Subscript" title="Subscript" onClick={() => exec('subscript')}><ChevronDown size={15} /></button>
        <button type="button" className="btn btn-ghost px-2" aria-label="Superscript" title="Superscript" onClick={() => exec('superscript')}><ChevronDown size={15} className="rotate-180" /></button>

        <label className="flex items-center gap-1 px-1 text-xs font-bold" title="Font color">
          Font <input type="color" aria-label="Font color" className="h-6 w-7" onChange={(e) => exec('foreColor', e.target.value)} />
        </label>
        <label className="flex items-center gap-1 px-1 text-xs font-bold" title="Highlight color">
          Highlight <input type="color" aria-label="Highlight color" className="h-6 w-7" onChange={(e) => exec('hiliteColor', e.target.value)} />
        </label>

        <button type="button" className="btn btn-ghost px-2" aria-label="Align left" onClick={() => exec('justifyLeft')}><AlignLeft size={15} /></button>
        <button type="button" className="btn btn-ghost px-2" aria-label="Align center" onClick={() => exec('justifyCenter')}><AlignCenter size={15} /></button>
        <button type="button" className="btn btn-ghost px-2" aria-label="Align right" onClick={() => exec('justifyRight')}><AlignRight size={15} /></button>
        <button type="button" className="btn btn-ghost px-2" aria-label="Justify" onClick={() => exec('justifyFull')}>Justify</button>
        <button type="button" className="btn btn-ghost px-2" aria-label="Bulleted list" onClick={() => exec('insertUnorderedList')}><List size={15} /></button>
        <button type="button" className="btn btn-ghost px-2" aria-label="Numbered list" onClick={() => exec('insertOrderedList')}><ListOrdered size={15} /></button>
        <button type="button" className="btn btn-ghost px-2" aria-label="Insert link" onClick={() => { const url = window.prompt('Link URL', 'https://'); if (url) exec('createLink', url); }}><Link size={15} /></button>
        <button type="button" className="btn btn-ghost px-2" aria-label="Insert table" onClick={insertTable}><Table size={15} /></button>
        <button type="button" className="btn btn-ghost px-2" aria-label="Insert image" title="Insert image from file" onClick={() => imageInputRef.current?.click()}><ImageIcon size={15} /></button>
        <button type="button" className="btn btn-ghost px-2" aria-label="Insert image URL" title="Insert image from URL" onClick={insertImageUrl}><ImageIcon size={15} /></button>
        <label className="sr-only" htmlFor="document-insert-shape">Insert shape</label>
        <select id="document-insert-shape" className="field px-2 py-1 text-xs" aria-label="Insert shape" value="" onChange={(e) => insertShape(e.target.value)}>
          <option value="">Shapes</option>
          <option value="line">Line</option>
          <option value="box">Box</option>
          <option value="rectangle">Rectangle</option>
          <option value="ellipse">Ellipse</option>
          <option value="circle">Circle</option>
          <option value="arrow">Arrow</option>
          <option value="text-box">Text box</option>
        </select>
        <button type="button" className="btn btn-ghost px-2" aria-label="Insert horizontal rule" onClick={() => exec('insertHorizontalRule')}><Minus size={15} /></button>
        <button type="button" className="btn btn-ghost px-2" aria-label="Insert code" onClick={() => insertHtml('<pre><code>Code</code></pre>')}><Code size={15} /></button>
        <button type="button" className="btn btn-ghost px-2" aria-label="Clear formatting" onClick={() => { exec('removeFormat'); exec('unlink'); }}><Eraser size={15} /></button>
        <button type="button" className="btn btn-ghost px-2" aria-label="Print" onClick={() => window.print()}><Printer size={15} /></button>
      </div>

      {overlayRect && selectedObject?.isConnected && (
        <div className="document-object-drag-overlay" aria-label="Object drag handles" style={{ left: overlayRect.left, top: overlayRect.top, width: overlayRect.width, height: overlayRect.height }}>
          <button type="button" className="document-object-handle document-object-handle-move" aria-label="Drag to move" title="Drag to move" onPointerDown={(e) => startObjectDrag('move', e)} />
          <button type="button" className="document-object-handle document-object-handle-resize" aria-label="Drag to resize" title="Drag to resize" onPointerDown={(e) => startObjectDrag('resize', e)} />
          <button type="button" className="document-object-handle document-object-handle-rotate" aria-label="Drag to rotate" title="Drag to rotate" onPointerDown={(e) => startObjectDrag('rotate', e)} />
        </div>
      )}

      {selectedObject?.isConnected && (
        <section className="border-b border-surface-line bg-brand-50 px-3 py-3" aria-label="Image and shape tools">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-bold uppercase tracking-wide text-brand-700">Selected image / shape</p><button type="button" className="text-xs font-bold" onClick={() => setSelectedObject(null)}>Clear selection</button></div>
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-xs font-bold">Width (px)<input type="number" min={1} className="field mt-1 w-24" value={metrics.width} onChange={(e) => updateObject('width', Number(e.target.value))} /></label>
            <label className="text-xs font-bold">Height (px)<input type="number" min={1} className="field mt-1 w-24" value={metrics.height} onChange={(e) => updateObject('height', Number(e.target.value))} /></label>
            <label className="text-xs font-bold">Rotation (°)<input type="number" className="field mt-1 w-24" value={metrics.rotation} onChange={(e) => updateObject('rotation', Number(e.target.value))} /></label>
            <label className="text-xs font-bold">Rotation slider<input type="range" min={-180} max={180} value={metrics.rotation} onChange={(e) => updateObject('rotation', Number(e.target.value))} className="mt-2 w-32" /></label>
            <label className="text-xs font-bold">Wrapping
              <select className="field mt-1" value={metrics.float} onChange={(e) => updateObject('float', e.target.value)}>
                <option value="none">In line</option><option value="left">Float left — text beside</option><option value="right">Float right — text beside</option>
              </select>
            </label>
            <label className="text-xs font-bold">Vertical alignment
              <select className="field mt-1" value={metrics.verticalAlign} onChange={(e) => updateObject('verticalAlign', e.target.value)}>
                <option value="baseline">Baseline</option><option value="top">Top</option><option value="middle">Middle</option><option value="bottom">Bottom</option><option value="text-top">Text top</option><option value="text-bottom">Text bottom</option>
              </select>
            </label>
            <button type="button" className="btn btn-ghost" onClick={insertTextBeside}>Insert text beside</button>
          </div>
        </section>
      )}

      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        className="hidden"
        aria-label="Image file"
        onChange={(e) => { const file = e.target.files?.[0]; if (file) insertImageFile(file); e.target.value = ''; }}
      />
      <div
        ref={editorRef}
        className="document-rich-text min-h-[55vh] p-8 text-sm leading-6 outline-none"
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-label="Document content"
        aria-multiline="true"
        onInput={emit}
        onBlur={emit}
        onKeyUp={emit}
        onClick={(e) => selectObject(findDocumentObject(e.target))}
      />
    </div>
  );
}
