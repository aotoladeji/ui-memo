/** The University of Ibadan memo template: fixed wording, fixed logo, deterministic pagination. */

export const UNIVERSITY = { name: 'UNIVERSITY OF IBADAN, IBADAN, NIGERIA', logo: `${import.meta.env.BASE_URL}ui_logo.png`, heading: 'INTERNAL MEMORANDUM' } as const;
export const A4 = { w: 595, h: 842 } as const;

export interface FontConfig {
  family: string;
  size: number;
  weight: 'normal' | 'bold';
  color: string;
}

export interface LogoConfig {
  position: 'top-left' | 'top-center' | 'top-right' | 'bottom-left' | 'bottom-right' | 'none';
  size: number;
  x?: number;
  y?: number;
  logo_url?: string;
  use_department_logo?: boolean;
}

export interface TemplateConfig {
  blank?: boolean;
  hide_department_name?: boolean;
  department_name?: string;
  heading_text?: string;
  university_name: string;
  header_labels: {
    from: string;
    to: string;
    thru: string;
    date: string;
    ref: string;
    subject: string;
  };
  fonts: {
    department_name: FontConfig;
    university_name: FontConfig;
    header_labels: FontConfig;
    body: FontConfig;
  };
  logo_config: LogoConfig;
  additional_logo_config?: LogoConfig;
  custom_lines: Array<{
    text: string;
    position: 'before_heading' | 'after_heading';
    font_family: string;
    font_size: number;
    font_weight: 'normal' | 'bold';
    font_color: string;
  }>;
}

export interface MemoTemplate {
  v: 1;
  department_id: number | null;
  department_name: string;      // preset from the sender's department
  office_line: string;          // optional, e.g. "Office of the Assistant Director"
  from_name: string;            // rendered individual name or designation; sourced from the principal account
  from_staff_no: string;
  from_type?: 'name' | 'designation'; // choose printed FROM: individual name or official designation
  to: string;
  thru: string[];               // array of thru recipients, each on separate line
  cc: string[];                 // carbon copy recipients, displayed on bottom left
  date: string;                 // ISO yyyy-mm-dd
  subject: string;
  body: string;
  signature: { name: string; title: string; unit: string };
  reference_number?: string;    // optional reference number (e.g. UI/CODE/2024/0001)
  template_config?: TemplateConfig; // optional template customization
  template_preset?: { mode?: 'blank' | 'default' | 'custom'; custom_id?: string; custom_name?: string };
}

export const todayIso = () => new Date().toISOString().slice(0, 10);

/** Displayed as MM/DD/YYYY, matching the existing memo format. */
export function formatDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[2]}/${m[3]}/${m[1]}` : iso;
}

// Layout capacity (in body lines) used to split text across A4 pages. Conservative on purpose.
const CHARS_PER_LINE = 82, FIRST_PAGE_LINES = 22, NEXT_PAGE_LINES = 36, SIGNATURE_LINES = 7;
const linesOf = (t: string) => Math.max(1, Math.ceil(t.replace(/\{\{\d{1,2}\||\}\}|\*\*|__|~~|\*/g, '').length / CHARS_PER_LINE)) + 1;   // +1 = gap after paragraph

/** Splits the body into pages of paragraphs. Used for both rendering and the stored page_count. */
export function paginate(body: string): string[][] {
  const paras = body.replace(/\r/g, '').split(/\n+/).map((p) => p.trim()).filter(Boolean);
  const pages: string[][] = [[]];
  let used = 0, cap = FIRST_PAGE_LINES;
  const newPage = () => { pages.push([]); used = 0; cap = NEXT_PAGE_LINES; };
  const place = (t: string) => { pages[pages.length - 1].push(t); used += linesOf(t); };

  for (const p of paras) {
    let rest = p;
    while (rest) {
      const room = cap - used - 1;                                  // lines available for text
      if (room <= 0 && pages[pages.length - 1].length) { newPage(); continue; }
      const maxChars = Math.max(1, room) * CHARS_PER_LINE;
      if (rest.length <= maxChars) { place(rest); break; }
      let cut = rest.lastIndexOf(' ', maxChars);
      if (cut <= 0) cut = maxChars;
      place(rest.slice(0, cut)); rest = rest.slice(cut).trim(); newPage();
    }
  }
  if (used + SIGNATURE_LINES > cap) newPage();                      // keep the signature block on a page
  return pages;
}

export const pageDims = (n: number) => Array.from({ length: n }, () => ({ w: A4.w, h: A4.h }));
export const templatePageCount = (body: string) => paginate(body).length;
