import {
  A4,
  formatDate,
  MemoTemplate,
  paginate,
  UNIVERSITY,
} from "@/shared/memoTemplate";
import { useDepartmentLogo } from "@/shared/useDepartmentLogo";
import type { ReactNode } from 'react';
import type { MemoCcRecipient, MemoDistributionTarget } from '@/shared/types';

const SERIF = "'Times New Roman', Times, serif";
const SANS = "Calibri, 'Segoe UI', Arial, sans-serif";
const INLINE_MARKERS = ['**', '__', '~~', '*'] as const;
const INLINE_TAGS = { '**': 'strong', '__': 'u', '~~': 's', '*': 'em' } as const;

const SIZE_TOKEN = /\{\{(\d{1,2})\|([\s\S]*?)\}\}/;

function renderInline(text: string): ReactNode[] {
  const sized = SIZE_TOKEN.exec(text);
  if (sized) {
    const size = Math.min(48, Math.max(6, Number(sized[1])));
    return [
      ...renderInline(text.slice(0, sized.index)),
      <span key={`size-${sized.index}`} style={{ fontSize: `${size}pt`, lineHeight: 1.3 }}>{renderInline(sized[2])}</span>,
      ...renderInline(text.slice(sized.index + sized[0].length)),
    ];
  }
  const parts: ReactNode[] = [];
  let cursor = 0;

  while (cursor < text.length) {
    let start = -1;
    let marker: typeof INLINE_MARKERS[number] | null = null;
    for (const candidate of INLINE_MARKERS) {
      const index = text.indexOf(candidate, cursor);
      if (index !== -1 && (start === -1 || index < start || (index === start && candidate.length > marker!.length))) {
        start = index;
        marker = candidate;
      }
    }

    if (start === -1 || !marker) {
      parts.push(text.slice(cursor));
      break;
    }

    const end = text.indexOf(marker, start + marker.length);
    if (end === -1 || end === start + marker.length) {
      parts.push(text.slice(cursor, start + marker.length));
      cursor = start + marker.length;
      continue;
    }

    parts.push(text.slice(cursor, start));
    const Tag = INLINE_TAGS[marker];
    parts.push(<Tag key={`${start}-${marker}`}>{renderInline(text.slice(start + marker.length, end))}</Tag>);
    cursor = end + marker.length;
  }

  return parts;
}

const DEFAULT_CONFIG = {
  university_name: 'UNIVERSITY OF IBADAN, IBADAN, NIGERIA',
  header_labels: {
    from: 'FROM',
    to: 'TO',
    thru: 'THRU',
    date: 'DATE',
    ref: 'REF',
    subject: 'SUBJECT',
  },
  fonts: {
    department_name: {
      family: 'Times New Roman',
      size: 16,
      weight: 'bold' as const,
      color: '#000000',
    },
    university_name: {
      family: 'Times New Roman',
      size: 11,
      weight: 'bold' as const,
      color: '#000000',
    },
    header_labels: {
      family: 'Times New Roman',
      size: 12,
      weight: 'bold' as const,
      color: '#000000',
    },
    body: {
      family: 'Times New Roman',
      size: 12,
      weight: 'normal' as const,
      color: '#000000',
    },
  },
  logo_config: {
    position: 'top-center' as const,
    size: 50,
  },
  custom_lines: [],
};

function logoBox(cfg: any) {
  if (!cfg || cfg.position === 'none') return null;
  const w = Number(cfg.size) || 50;
  const h = w * 1.2;
  if (typeof cfg.x === 'number' && typeof cfg.y === 'number') return { x: cfg.x, y: cfg.y, w, h };
  const edge = 56;
  const top = 40;
  if (cfg.position === 'top-left') return { x: edge, y: top, w, h };
  if (cfg.position === 'top-right') return { x: A4.w - edge - w, y: top, w, h };
  if (cfg.position === 'bottom-left') return { x: edge, y: A4.h - edge - h, w, h };
  if (cfg.position === 'bottom-right') return { x: A4.w - edge - w, y: A4.h - edge - h, w, h };
  return { x: (A4.w - w) / 2, y: top, w, h };
}

/**
 * One A4 page of the University of Ibadan memo template, drawn at 595x842 and scaled to `width`.
 * Fixed: university name, university logo, INTERNAL MEMORANDUM, FROM/TO/DATE layout, divider lines.
 * Preset: department name and logo, FROM. Optional: THRU, office line.
 * @param viewerUnitName - If provided, shows checkmark next to CC items matching this unit name
 */
export function TemplateSheet({
  t,
  page,
  width,
  viewerUnitName,
  distribution = [],
  ccRecipients = [],
}: {
  t: MemoTemplate;
  page: number;
  width: number;
  viewerUnitName?: string | null;
  distribution?: MemoDistributionTarget[];
  ccRecipients?: MemoCcRecipient[];
}) {
  const pages = paginate(t.body);
  const printedCc = [...(t.cc ?? [])];
  for (const recipient of ccRecipients) {
    const name = recipient.name?.trim();
    if (name && !printedCc.some((item) => item.trim().toLowerCase() === name.toLowerCase())) {
      printedCc.push(name);
    }
  }
  const first = page === 1,
    last = page === pages.length;
  const deptLogo = useDepartmentLogo(t.department_id, first);
  const k = width / A4.w;

  const config: any = t.template_config || DEFAULT_CONFIG;
  const isBlank = !!config.blank;
  const crestCfg = config.logo_config;
  const legacyAdditional = config.additional_logo_config === undefined && (crestCfg.logo_url || crestCfg.use_department_logo)
    ? {
        position: crestCfg.position,
        size: crestCfg.size,
        x: crestCfg.x,
        y: crestCfg.y,
        logo_url: crestCfg.logo_url,
        use_department_logo: crestCfg.use_department_logo,
      }
    : null;
  const additionalCfg = config.additional_logo_config ?? legacyAdditional;
  const additionalSrc = additionalCfg
    ? additionalCfg.logo_url || (additionalCfg.use_department_logo && deptLogo) || null
    : null;
  const showCrest = !isBlank && crestCfg.position !== 'none' && !legacyAdditional;
  const crestAtSide = showCrest && (crestCfg.position === 'top-left' || crestCfg.position === 'top-right');
  const hasXY = typeof crestCfg.x === 'number' && typeof crestCfg.y === 'number';
  const showAdditional = !isBlank && !!additionalCfg && additionalCfg.position !== 'none' && !!additionalSrc;
  const additionalBox = showAdditional ? logoBox(additionalCfg) : null;
  const headingText = config.heading_text !== undefined ? config.heading_text : UNIVERSITY.heading;
  const label = (k: keyof typeof config.header_labels, fallback: string) => config.header_labels?.[k] ?? fallback;

  return (
    <div
      style={{
        width,
        height: (A4.h / A4.w) * width,
        overflow: "hidden",
        background: "#fff",
        position: "relative",
      }}
      data-testid={`template-page-${page}`}
    >
      <div
        style={{
          width: A4.w,
          height: A4.h,
          transform: `scale(${k})`,
          transformOrigin: "top left",
          padding: "40px 56px 56px",
          boxSizing: "border-box",
          color: config.fonts.body.color,
          fontFamily: config.fonts.body.family || SERIF,
          position: "absolute",
          top: 0,
          left: 0,
        }}
      >
        {isBlank ? (
          <div style={{ fontSize: config.fonts.body.size, lineHeight: "19px", whiteSpace: "pre-wrap" }}>{t.body}</div>
        ) : first ? (
          <>
            <header
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                justifyContent: crestAtSide ? "space-between" : "center",
              }}
            >
              {showCrest && !hasXY && config.logo_config.position === 'top-left' && (
                <img
                  src={UNIVERSITY.logo}
                  alt="University of Ibadan crest"
                  width={crestCfg.size}
                  height={crestCfg.size * 1.2}
                  style={{ objectFit: "contain", flexShrink: 0 }}
                />
              )}
              <div
                style={{
                  flex: crestAtSide ? 1 : "none",
                  textAlign: "center",
                  lineHeight: 1.25,
                }}
              >
                {!hasXY && showCrest && config.logo_config.position === 'top-center' && (
                  <div style={{ marginBottom: 8 }}>
                    <img
                      src={UNIVERSITY.logo}
                      alt="University of Ibadan crest"
                      width={crestCfg.size}
                      height={crestCfg.size * 1.2}
                      style={{ objectFit: "contain", margin: "0 auto", display: "block" }}
                    />
                  </div>
                )}
                {!isBlank && config.university_name ? (
                  <div
                    style={{ 
                      fontSize: config.fonts.university_name.size,
                      fontWeight: config.fonts.university_name.weight === 'bold' ? 700 : 400,
                      fontFamily: config.fonts.university_name.family,
                      color: config.fonts.university_name.color,
                      fontStyle: "italic"
                    }}
                  >
                    {config.university_name}
                  </div>
                ) : null}
                {!isBlank && !config.hide_department_name && (t.department_name || config.department_name) && (
                  <div
                    style={{
                      fontSize: config.fonts.department_name.size,
                      fontWeight: config.fonts.department_name.weight === 'bold' ? 700 : 400,
                      fontFamily: config.fonts.department_name.family,
                      color: config.fonts.department_name.color,
                      textTransform: "uppercase",
                    }}
                  >
                    {config.department_name ?? t.department_name}
                  </div>
                )}
                {t.office_line && (
                  <div
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      fontStyle: "italic",
                    }}
                  >
                    {t.office_line}
                  </div>
                )}
                {config.custom_lines
                  .filter((line: any) => line.position === 'before_heading')
                  .map((line: any, idx: number) => (
                    <div
                      key={idx}
                      style={{
                        fontSize: line.font_size,
                        fontWeight: line.font_weight === 'bold' ? 700 : 400,
                        fontFamily: line.font_family,
                        color: line.font_color,
                        fontStyle: "italic",
                        marginTop: 4,
                      }}
                    >
                      {line.text}
                    </div>
                  ))}
              </div>
              {showCrest && !hasXY && config.logo_config.position === 'top-right' && (
                <img
                  src={UNIVERSITY.logo}
                  alt="University of Ibadan crest"
                  width={crestCfg.size}
                  height={crestCfg.size * 1.2}
                  style={{ objectFit: "contain", flexShrink: 0 }}
                />
              )}
            </header>

            {!isBlank && headingText && (
              <div
                style={{
                  fontFamily: SANS,
                  fontSize: 12,
                  fontWeight: 700,
                  textAlign: "center",
                  margin: "22px 0 12px",
                }}
              >
                {headingText}
              </div>
            )}

            {config.custom_lines
              .filter((line: any) => line.position === 'after_heading')
              .map((line: any, idx: number) => (
                <div
                  key={idx}
                  style={{
                    fontSize: line.font_size,
                    fontWeight: line.font_weight === 'bold' ? 700 : 400,
                    fontFamily: line.font_family,
                    color: line.font_color,
                    textAlign: "center",
                    marginBottom: 8,
                  }}
                >
                  {line.text}
                </div>
              ))}

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                borderTop: "3px double #000",
                borderBottom: "3px double #000",
                fontSize: config.fonts.header_labels.size,
                fontFamily: config.fonts.header_labels.family,
                color: config.fonts.header_labels.color,
                minHeight: 88,
              }}
            >
              <div
                style={{
                  borderRight: "1px solid #000",
                  padding: "6px 10px 10px 4px",
                }}
              >
                <p style={{ margin: 0 }}>
                  <b>{label("from","FROM")}</b>: {t.from_name}
                  {t.from_staff_no ? ` (${t.from_staff_no})` : ""}
                </p>
                <p
                  style={{
                    color: config.fonts.header_labels.color,
                    margin: "12px 0 0",
                    textAlign: "left",
                    whiteSpace: "nowrap",
                  }}
                >
                  <b>{label("ref","REF")}</b>: {t.reference_number || ""}
                </p>
              </div>
              <div style={{ padding: "6px 4px 10px 12px" }}>
                <p style={{ margin: 0 }}>
                  <b>{label("to","TO")}</b>: {t.to}
                </p>
                {t.thru &&
                  t.thru.length > 0 &&
                  t.thru.map((thruItem, idx) => (
                    <p key={idx} style={{ margin: "12px 0 0" }}>
                      <b>{label("thru","THRU")}</b>: {thruItem}
                    </p>
                  ))}
                <p style={{ margin: "12px 0 0", whiteSpace: "nowrap" }}>
                  <b>{label("date","DATE")}</b>: {formatDate(t.date || "")}
                </p>
              </div>
            </div>

            {t.subject && (
              <p
                style={{
                  fontSize: 13,
                  fontWeight: 700,
                  margin: "18px 0 12px",
                  textAlign: "center",
                }}
              >
                {t.subject}
              </p>
            )}
          </>
        ) : (
          <p
            style={{
              fontSize: 10,
              color: "#555",
              margin: "0 0 14px",
              paddingBottom: 6,
              borderBottom: "1px solid #999",
            }}
          >
            {t.subject} (continued)
          </p>
        )}

        <div style={{ 
          fontSize: config.fonts.body.size,
          fontFamily: config.fonts.body.family,
          fontWeight: config.fonts.body.weight === 'bold' ? 700 : 400,
          color: config.fonts.body.color,
          lineHeight: "19px",
          textAlign: "left"
        }}>
          {pages[page - 1]?.map((paragraph, i) => {
            // Check if this is a table marker
            const tableMatch = paragraph.match(/^\[TABLE:(.*)\]$/);
            if (tableMatch) {
              try {
                const tableData = JSON.parse(tableMatch[1]);
                return (
                  <table
                    key={i}
                    style={{
                      width: "100%",
                      borderCollapse: "collapse",
                      margin: "8px 0",
                      fontSize: 11,
                      border: "1px solid #000",
                    }}
                  >
                    <tbody>
                      {tableData.rows.map((row: string[], rowIndex: number) => (
                        <tr key={rowIndex}>
                          {row.map((cell: string, colIndex: number) => {
                            const Tag =
                              rowIndex === 0 && tableData.hasHeader
                                ? "th"
                                : "td";
                            return (
                              <Tag
                                key={colIndex}
                                style={{
                                  border: "1px solid #000",
                                  padding: "4px 6px",
                                  textAlign: "left",
                                  backgroundColor:
                                    rowIndex === 0 && tableData.hasHeader
                                      ? "#f0f0f0"
                                      : "transparent",
                                  fontWeight:
                                    rowIndex === 0 && tableData.hasHeader
                                      ? 700
                                      : 400,
                                }}
                              >
                                {cell || "\u00A0"}
                              </Tag>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                );
              } catch (e) {
                return (
                  <p key={i} style={{ margin: "0 0 10px" }}>
                    {paragraph}
                  </p>
                );
              }
            }
            // Regular paragraph
            return (
              <p key={i} style={{ margin: "0 0 10px" }}>
                {renderInline(paragraph)}
              </p>
            );
          })}
        </div>

        {last && (
          <>
            <div style={{ marginTop: 26, fontSize: 12, lineHeight: "19px" }}>
              <p style={{ margin: 0 }}>{t.signature.name}</p>
              {t.signature.title && (
                <p style={{ margin: "8px 0 0" }}>{t.signature.title}</p>
              )}
              {t.signature.unit && (
                <p style={{ margin: "8px 0 0" }}>{t.signature.unit}</p>
              )}
            </div>
            {distribution.length > 0 && (
              <div style={{ marginTop: 24, fontSize: 11, lineHeight: "16px" }}>
                <p style={{ margin: 0, fontWeight: 700 }}>DISTRIBUTION:</p>
                {distribution.map((target, idx) => (
                  <p key={`${target.type}-${target.id}-${idx}`} style={{ margin: "4px 0 0", paddingLeft: 8 }}>
                    {target.label}
                  </p>
                ))}
              </div>
            )}
            {printedCc.length > 0 && (
              <div style={{ marginTop: 24, fontSize: 11, lineHeight: "16px" }}>
                <p style={{ margin: 0, fontWeight: 700 }}>CC:</p>
                {printedCc.map((ccItem, idx) => {
                  // Check if this CC item matches the viewer's unit
                  const isViewerUnit =
                    viewerUnitName &&
                    ccItem.toLowerCase().includes(viewerUnitName.toLowerCase());
                  return (
                    <p
                      key={idx}
                      style={{
                        margin: "4px 0 0",
                        paddingLeft: 8,
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                      }}
                    >
                      {isViewerUnit && (
                        <span style={{ fontSize: 14, fontWeight: 700 }}>âœ“</span>
                      )}
                      {ccItem}
                    </p>
                  );
                })}
              </div>
            )}
            {showCrest && !hasXY && (config.logo_config.position === 'bottom-left' || config.logo_config.position === 'bottom-right') && (
              <div style={{ position: "absolute", bottom: 56, [config.logo_config.position === 'bottom-left' ? 'left' : 'right']: 56 }}>
                <img src={UNIVERSITY.logo} alt="University of Ibadan crest" width={crestCfg.size} height={crestCfg.size * 1.2} style={{ objectFit: "contain" }} />
              </div>
            )}
          </>
        )}
        {first && showCrest && hasXY && (
          <img src={UNIVERSITY.logo} alt="University of Ibadan crest" width={crestCfg.size} height={crestCfg.size * 1.2} style={{ position: "absolute", left: crestCfg.x, top: crestCfg.y, objectFit: "contain", cursor: "inherit" }} />
        )}
        {first && showAdditional && additionalBox && (
          <img src={additionalSrc} alt="Department logo" width={additionalBox.w} height={additionalBox.h} style={{ position: "absolute", left: additionalBox.x, top: additionalBox.y, objectFit: "contain" }} />
        )}
        {pages.length > 1 && (
          <div
            style={{
              position: "absolute",
              bottom: 22,
              left: 0,
              right: 0,
              textAlign: "center",
              fontSize: 10,
              color: "#555",
            }}
          >
            Page {page} of {pages.length}
          </div>
        )}
      </div>
    </div>
  );
}
