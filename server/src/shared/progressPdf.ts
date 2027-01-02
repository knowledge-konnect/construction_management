// The progress of a project for its customer: how far the work is, each stage, and site photos. Never an amount.
import { autoTable } from 'jspdf-autotable';
import type { jsPDF } from 'jspdf';
import { startPdf } from './billingPdf.js';
import type { CompanySettings } from './models.js';
import { drawLetterhead } from './pdf.js';
import { CONTENT_W, MARGIN, TABLE_MARGIN, addFooters, ensureContHeader, ensureSpace, fitText, sectionHeading, setFont } from './pdfKit.js';
import { formatDate } from './utils.js';

export type ProgressForPdf = {
  project: string;
  address: string | null;
  customer: string | null;
  percent: number | null;
  stages: { name: string; state: string; percent: number; finish: string | null }[];
  /** image: a data URL of a JPEG */
  photos: { image: string; title: string; note: string; day: string }[];
  madeOn: string;
};

export async function buildProgressPdf(progress: ProgressForPdf, companySettings: CompanySettings): Promise<jsPDF> {
  const { ctx, settings } = await startPdf(companySettings, `Progress, ${progress.project}`);
  const { doc, theme } = ctx;
  let y = drawLetterhead(ctx, settings, 'PROGRESS REPORT', progress.project, [`Date: ${formatDate(progress.madeOn)}`, ...(progress.customer ? [`For: ${progress.customer}`] : [])]) + 8;
  if (progress.address) {
    setFont(doc, theme, 'normal', 9, theme.muted);
    const lines = doc.splitTextToSize(progress.address, CONTENT_W) as string[];
    doc.text(lines, MARGIN, y);
    y += lines.length * 4.2 + 4;
  }

  if (progress.percent !== null) {
    setFont(doc, theme, 'bold', 20, theme.text);
    doc.text(`${progress.percent}%`, MARGIN, y + 6);
    const done = doc.getTextWidth(`${progress.percent}%`);
    setFont(doc, theme, 'normal', 10, theme.muted);
    doc.text('of the work is done', MARGIN + done + 3, y + 6);
    y += 11;
    doc.setFillColor(...theme.tint);
    doc.setDrawColor(...theme.border);
    doc.roundedRect(MARGIN, y, CONTENT_W, 4, 2, 2, 'FD');
    if (progress.percent > 0) {
      doc.setFillColor(...theme.primary);
      doc.roundedRect(MARGIN, y, Math.max(4, (CONTENT_W * Math.min(100, progress.percent)) / 100), 4, 2, 2, 'F');
    }
    y += 12;
  }

  if (progress.stages.length) {
    const dated = progress.stages.some((one) => one.finish);
    y = sectionHeading(ctx, 'Work', y);
    autoTable(doc, {
      startY: y,
      head: [['Stage', 'Now', 'Done', ...(dated ? ['Finish'] : [])]],
      body: progress.stages.map((one) => [one.name, one.state, `${one.percent}%`, ...(dated ? [one.finish ? formatDate(one.finish) : '-'] : [])]),
      theme: 'grid',
      styles: { font: theme.font, fontSize: 9, textColor: theme.text, lineColor: theme.border, lineWidth: 0.15, cellPadding: 2.2, valign: 'middle' },
      headStyles: { fillColor: theme.primary, textColor: theme.onPrimary, fontStyle: 'bold' },
      columnStyles: { 1: { cellWidth: 34 }, 2: { cellWidth: 20, halign: 'right' }, 3: { cellWidth: 32, halign: 'right' } },
      didParseCell: (cell) => { if (cell.section === 'head' && cell.column.index > 1) cell.cell.styles.halign = 'right'; },
      rowPageBreak: 'avoid',
      margin: TABLE_MARGIN,
      willDrawPage: () => ensureContHeader(ctx),
    });
    y = (doc as any).lastAutoTable.finalY + 9;
  }

  // Two photos in a row, each whole in its box
  if (progress.photos.length) {
    const gap = 6;
    const w = (CONTENT_W - gap) / 2;
    const h = 62;
    y = sectionHeading(ctx, 'Site photos', ensureSpace(ctx, y, h + 24));
    for (let i = 0; i < progress.photos.length; i += 2) {
      y = ensureSpace(ctx, y, h + 14);
      progress.photos.slice(i, i + 2).forEach((photo, side) => {
        const x = MARGIN + side * (w + gap);
        doc.setFillColor(...theme.tint);
        doc.rect(x, y, w, h, 'F');
        const size = doc.getImageProperties(photo.image);
        const scale = Math.min(w / size.width, h / size.height);
        doc.addImage(photo.image, 'JPEG', x + (w - size.width * scale) / 2, y + (h - size.height * scale) / 2, size.width * scale, size.height * scale);
        setFont(doc, theme, 'bold', 8.5, theme.text);
        doc.text(fitText(doc, theme, `${photo.title}, ${formatDate(photo.day)}`, w), x, y + h + 4.5);
        if (photo.note) {
          setFont(doc, theme, 'normal', 8, theme.muted);
          doc.text(fitText(doc, theme, photo.note, w), x, y + h + 8.5);
        }
      });
      y += h + 14;
    }
  }
  addFooters(ctx);
  return doc;
}
