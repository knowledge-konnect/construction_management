// The PDF of a report, with the company header of the other documents.
import { autoTable } from 'jspdf-autotable';
import type { jsPDF } from 'jspdf';
import { startPdf } from './billingPdf.js';
import type { CompanySettings } from './models.js';
import { drawLetterhead } from './pdf.js';
import { CONTENT_W, MARGIN, TABLE_MARGIN, addFooters, ensureContHeader, ensureSpace, fitText, money, num2, qtyFmt, sectionHeading, setFont, type PdfCtx } from './pdfKit.js';
import type { Report, ReportCell, ReportColumn, ReportFigure } from './report.js';
import { formatDate } from './utils.js';

/** "1 Jan 2027 to 31 Jan 2027", or what it is when a side is open. */
export const periodWords = ({ from, to }: Pick<Report, 'from' | 'to'>) =>
  from && to ? `${formatDate(from)} to ${formatDate(to)}` : from ? `From ${formatDate(from)}` : to ? `Up to ${formatDate(to)}` : 'All dates';

const shown = (kind: ReportColumn['kind'], value: ReportCell) => {
  if (value === null || value === '') return '';
  if (kind === 'date') return formatDate(String(value));
  if (typeof value !== 'number') return String(value);
  return kind === 'money' ? (value === 0 ? '-' : num2(value)) : kind === 'percent' ? `${qtyFmt(value)}%` : qtyFmt(value);
};

function drawFigures(ctx: PdfCtx, figures: ReportFigure[], y: number) {
  const { doc, theme } = ctx;
  const columns = figures.length === 3 ? 3 : 4;
  const gap = 4;
  const w = (CONTENT_W - gap * (columns - 1)) / columns;
  const h = 15;
  figures.forEach((one, i) => {
    const x = MARGIN + (i % columns) * (w + gap);
    const top = y + Math.floor(i / columns) * (h + gap);
    doc.setFillColor(...theme.tint);
    doc.setDrawColor(...theme.border);
    doc.setLineWidth(0.25);
    doc.roundedRect(x, top, w, h, 1.5, 1.5, 'FD');
    setFont(doc, theme, 'normal', 8, theme.muted);
    doc.text(fitText(doc, theme, one.name, w - 6), x + 3, top + 5.4);
    setFont(doc, theme, 'bold', 10.5, one.tone === 'late' && one.value ? [151, 58, 58] : one.tone === 'good' ? [34, 108, 78] : theme.text);
    doc.text(one.kind === 'percent' ? `${qtyFmt(one.value)}%` : money(theme, one.value), x + 3, top + 11.4);
  });
  return y + Math.ceil(figures.length / columns) * (h + gap);
}

export async function buildReportPdf(report: Report, companySettings: CompanySettings, madeOn: string): Promise<jsPDF> {
  const { ctx, settings } = await startPdf(companySettings, `${report.title}, ${report.scope}`);
  const { doc, theme } = ctx;
  let y = drawLetterhead(ctx, settings, report.title.toUpperCase(), report.scope, [periodWords(report), `Made on ${formatDate(madeOn)}`]) + 6;
  y = drawFigures(ctx, report.figures, y) + 4;

  for (const table of report.tables) {
    y = sectionHeading(ctx, table.title, ensureSpace(ctx, y + 2, 30));
    if (!table.rows.length) {
      setFont(doc, theme, 'normal', 9, theme.muted);
      doc.text(table.empty, MARGIN, y);
      y += 8;
      continue;
    }
    const small = table.columns.length > 6;
    const numeric = (i: number) => !['text', 'date'].includes(table.columns[i]?.kind);
    autoTable(doc, {
      startY: y,
      head: [table.columns.map((one) => (one.kind === 'money' ? `${one.name} (${theme.rupee})` : one.name))],
      body: table.rows.map((row) => row.cells.map((cell, i) => shown(table.columns[i].kind, cell))),
      ...(table.total && { foot: [table.total.map((cell, i) => shown(table.columns[i].kind, cell))] }),
      showFoot: 'lastPage',
      theme: 'grid',
      styles: { font: theme.font, fontSize: small ? 7.2 : 8.5, textColor: theme.text, lineColor: theme.border, lineWidth: 0.15, cellPadding: small ? 1.5 : 2, valign: 'middle' },
      headStyles: { fillColor: theme.primary, textColor: theme.onPrimary, fontStyle: 'bold' },
      footStyles: { fillColor: theme.tint, textColor: theme.text, fontStyle: 'bold' },
      columnStyles: Object.fromEntries(table.columns.map((one, i) => [i, one.kind === 'date' ? { cellWidth: small ? 17 : 22 } : numeric(i) ? { halign: 'right' as const } : {}])),
      didParseCell: (cell) => { if (cell.section !== 'body' && numeric(cell.column.index)) cell.cell.styles.halign = 'right'; },
      rowPageBreak: 'avoid',
      margin: TABLE_MARGIN,
      willDrawPage: () => ensureContHeader(ctx),
    });
    y = (doc as any).lastAutoTable.finalY + 7;
  }

  setFont(doc, theme, 'normal', 8, theme.muted);
  for (const note of report.notes) {
    const lines = doc.splitTextToSize(note, CONTENT_W) as string[];
    y = ensureSpace(ctx, y, lines.length * 4);
    setFont(doc, theme, 'normal', 8, theme.muted);
    doc.text(lines, MARGIN, y);
    y += lines.length * 4 + 1;
  }
  addFooters(ctx);
  return doc;
}
