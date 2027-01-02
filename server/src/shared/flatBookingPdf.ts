// Flat Booking Receipt PDF — professional design with logo & signature support.

import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import { bookingPrice, bookingReceived, calcFlatTotal, type FlatBilling } from './flatBooking.js';
import type { CompanySettings } from './models.js';
import { resolveSettingsImages } from './pdf.js';
import { drawDefaultLogo, drawImageFit, glueFragileTokens } from './pdfKit.js';
import { createPdfTheme } from './pdfTheme.js';
import { amountToWords, formatDate } from './utils.js';

// ── Layout constants ──────────────────────────────────────────────────────────
const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN = 14;
const CONTENT_W = PAGE_W - MARGIN * 2;

// ── Colour palette ────────────────────────────────────────────────────────────
type RGB = [number, number, number];
let NAVY: RGB = [11, 40, 87];
let GOLD: RGB = [244, 183, 43];
const TEXT: RGB = [30, 30, 30];
const MUTED: RGB = [100, 100, 100];
const BORDER: RGB = [200, 210, 220];
let WHITE: RGB = [255, 255, 255];
const ORANGE: RGB = [200, 80, 30]; // status color (balance due), not a brand color — unaffected by theme
const LIGHT_BG: RGB = [245, 248, 255];

// ── Helpers ───────────────────────────────────────────────────────────────────
function fmtAmt(n: number): string {
  if (!isFinite(n) || n === 0) return '-';
  return `Rs. ${new Intl.NumberFormat('en-IN').format(Math.round(n))}`;
}

function fmtAmtShort(n: number): string {
  if (!isFinite(n) || n === 0) return '-';
  return new Intl.NumberFormat('en-IN').format(Math.round(n));
}

// ── Header ────────────────────────────────────────────────────────────────────
// Returns the y position of the separator line (dynamic based on address length).
function drawHeader(doc: jsPDF, settings: CompanySettings): number {
  // Gold top accent bar
  doc.setFillColor(...GOLD);
  doc.rect(0, 0, PAGE_W, 1.5, 'F');

  // ── Left: Logo + Company Info ──────────────────────────────────────────────
  const logoX = MARGIN;
  const logoY = 5;
  const logoBoxW = 16;
  const logoBoxH = 16;
  // Aspect-correct (never stretched) — fitted inside the same box the header always
  // reserved, so a non-square logo no longer gets squashed into a 16x16 square. A
  // company with no logo uploaded gets a generic brand-colored placeholder mark
  // instead, so the header is never left blank.
  const logo = settings.logoUrl
    ? drawImageFit(doc, settings.logoUrl, logoX, logoY, logoBoxW, logoBoxH)
    : drawDefaultLogo(doc, NAVY, GOLD, WHITE, logoX, logoY, logoBoxW, logoBoxH);
  const textStartX = MARGIN + (logo?.w ?? logoBoxW) + 4;

  // Company name
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(...NAVY);
  doc.text(settings.companyName || 'Construction Documents', textStartX, 10);

  // Tagline (amber)
  let leftY = 15;
  if (settings.tagline) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8);
    doc.setTextColor(...GOLD);
    doc.text(settings.tagline, textStartX, leftY);
    leftY += 5;
  }

  // GSTIN
  if (settings.gstin) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...MUTED);
    doc.text(`GSTIN: ${settings.gstin}`, textStartX, leftY);
  }

  // ── Right: Contact block ───────────────────────────────────────────────────
  // Limit right column width so it doesn't overflow
  const rightColX = PAGE_W / 2 + 8;
  const rightColW = PAGE_W - MARGIN - rightColX;
  let ry = 6;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...TEXT);

  const addrParts = [
    settings.address,
    settings.city,
    [settings.state, settings.pincode].filter(Boolean).join(' - '),
  ].filter(Boolean);

  if (addrParts.length) {
    const addrLine = `Office: ${addrParts.join(', ')}`;
    const wrapped = doc.splitTextToSize(addrLine, rightColW);
    wrapped.forEach((l: string) => {
      doc.text(l, rightColX, ry);
      ry += 4.2;
    });
  }

  const contactParts: string[] = [];
  if (settings.mobile) contactParts.push(`Mob: ${settings.mobile}`);
  if (settings.email) contactParts.push(`Email: ${settings.email}`);
  if (contactParts.length) {
    const contactLine = contactParts.join('  |  ');
    const wrapped = doc.splitTextToSize(contactLine, rightColW);
    wrapped.forEach((l: string) => {
      doc.text(l, rightColX, ry);
      ry += 4.2;
    });
  }
  if (settings.website) {
    const wrapped = doc.splitTextToSize(`Web: ${settings.website}`, rightColW);
    wrapped.forEach((l: string) => {
      doc.text(l, rightColX, ry);
      ry += 4.2;
    });
  }

  // Dynamic separator — leave at least 2mm gap below the tallest column
  const separatorY = Math.max(leftY + 7, ry + 2, 27);
  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.3);
  doc.line(MARGIN, separatorY, PAGE_W - MARGIN, separatorY);

  return separatorY;
}

function newPage(doc: jsPDF, settings: CompanySettings): number {
  doc.addPage();
  const separatorY = drawHeader(doc, settings);
  return separatorY + 7;
}

function ensurePageSpace(doc: jsPDF, y: number, minHeight: number, settings: CompanySettings): number {
  if (y + minHeight > PAGE_H - 18) {
    return newPage(doc, settings);
  }
  return y;
}

// ── Title banner ──────────────────────────────────────────────────────────────
function drawTitleBanner(doc: jsPDF, title: string, y: number): number {
  doc.setFillColor(...NAVY);
  doc.rect(MARGIN, y, CONTENT_W, 12, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(...WHITE);
  doc.text(title, PAGE_W / 2, y + 8.5, { align: 'center' });
  return y + 12;
}

// ── Meta block: Receipt No / Booking ID / Date / Flat / Project ─────────────────────────
// Fixed: right column now shows Date + Flat No instead of duplicating Booking ID.
function drawMetaBlock(doc: jsPDF, billing: FlatBilling, y: number): number {
  y += 5;
  const colW = CONTENT_W / 2 - 5;
  const rx = MARGIN + colW + 10;

  const leftItems: [string, string][] = [
    ['Receipt No.', billing.receiptNumber],
    ['Booking ID', billing.bookingId || '-'],
  ];

  const rightItems: [string, string][] = [
    ['Date', formatDate(billing.date)],
    ['Flat No.', billing.flatNo ? `${billing.flatNo}${billing.floor ? ', ' + billing.floor : ''}${billing.blockTower ? ', ' + billing.blockTower : ''}` : '-'],
  ];

  let ly = y;
  leftItems.forEach(([label, val]) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(...NAVY);
    doc.text(`${label}:`, MARGIN, ly);
    const labelPx = doc.getTextWidth(`${label}: `);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...TEXT);
    doc.text(val, MARGIN + labelPx + 0.5, ly);
    doc.setDrawColor(...NAVY);
    doc.setLineWidth(0.2);
    doc.line(MARGIN, ly + 1.5, MARGIN + colW, ly + 1.5);
    ly += 7;
  });

  let ry = y;
  rightItems.forEach(([label, val]) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(...NAVY);
    doc.text(`${label}:`, rx, ry);
    const labelPx = doc.getTextWidth(`${label}: `);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...TEXT);
    doc.text(val, rx + labelPx + 0.5, ry);
    doc.setDrawColor(...NAVY);
    doc.setLineWidth(0.2);
    doc.line(rx, ry + 1.5, PAGE_W - MARGIN, ry + 1.5);
    ry += 7;
  });

  y += Math.max(leftItems.length, rightItems.length) * 7;

  // The project has the whole width, because its name can be long
  if (billing.projectName) {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...NAVY);
    doc.text('Project:', MARGIN, y);
    const labelW = doc.getTextWidth('Project: ');
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...TEXT);
    doc.text(doc.splitTextToSize(billing.projectName, CONTENT_W - labelW)[0], MARGIN + labelW + 0.5, y);
    doc.line(MARGIN, y + 1.5, PAGE_W - MARGIN, y + 1.5);
    y += 7;
  }

  return y + 4;
}

// ── Amount received ───────────────────────────────────────────────────────────
// What the buyer needs most from this paper: how much was received, from whom, and for which flat.
function drawReceived(doc: jsPDF, billing: FlatBilling, received: number, y: number): number {
  const stages = billing.payments.filter((p) => p.status === 'Paid' && p.amount).map((p) => p.stage).filter(Boolean).join(', ');
  const sentence = [
    `Received with thanks from ${billing.buyerName || 'the buyer'} for flat ${billing.flatNo || '-'}`,
    billing.projectName && ` in ${billing.projectName}`,
    stages && `, towards ${stages}`,
    billing.paymentMode && `, by ${billing.paymentMode}`,
    '.',
  ].filter(Boolean).join('');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  const lines = doc.splitTextToSize(sentence, CONTENT_W - 16);
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(8.5);
  const words = doc.splitTextToSize(amountToWords(received), CONTENT_W - 16);
  const boxH = 12 + lines.length * 4.5 + words.length * 4.5;

  doc.setFillColor(...LIGHT_BG);
  doc.setDrawColor(...GOLD);
  doc.setLineWidth(0.5);
  doc.rect(MARGIN, y - 3, CONTENT_W, boxH, 'FD');

  let ty = y + 4;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(...NAVY);
  doc.text(`Amount received: ${fmtAmt(received)}`, MARGIN + 8, ty);
  ty += 5.5;
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(8.5);
  doc.setTextColor(...MUTED);
  doc.text(words, MARGIN + 8, ty);
  ty += words.length * 4.5 + 1;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(...TEXT);
  doc.text(lines, MARGIN + 8, ty);

  return y + boxH + 4;
}

// ── Buyer details ─────────────────────────────────────────────────────────────
function drawBuyerDetails(doc: jsPDF, billing: FlatBilling, y: number, settings: CompanySettings): number {
  y = ensurePageSpace(doc, y, 30, settings);

  // Section heading with gold underline
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...NAVY);
  doc.text('Buyer Details', MARGIN, y);
  doc.setDrawColor(...GOLD);
  doc.setLineWidth(0.6);
  doc.line(MARGIN, y + 4, PAGE_W - MARGIN, y + 4);
  y += 9;

  // Two beside each other, so the receipt stays on one page
  const colW = CONTENT_W / 2 - 5;
  const labelW = 24;
  const rows: [string, string][][] = [
    [['Name', billing.buyerName], ['Phone', billing.buyerPhone]],
    [['Address', glueFragileTokens(billing.buyerAddress)], ['PAN / Aadhar', billing.buyerPanAadhar]],
  ];

  rows.forEach((row) => {
    const filled = row.filter(([, val]) => val);
    if (!filled.length) return;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    const texts = filled.map(([, val]) => doc.splitTextToSize(val, colW - labelW) as string[]);
    const rowHeight = Math.max(...texts.map((lines) => lines.length)) * 4.5;
    y = ensurePageSpace(doc, y, rowHeight + 2, settings);
    filled.forEach(([label], i) => {
      const x = MARGIN + i * (colW + 10);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...MUTED);
      doc.text(`${label}:`, x, y);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...TEXT);
      doc.text(texts[i], x + labelW, y);
    });
    doc.setDrawColor(...BORDER);
    doc.setLineWidth(0.15);
    doc.line(MARGIN, y + rowHeight - 2.5, PAGE_W - MARGIN, y + rowHeight - 2.5);
    y += rowHeight + 2;
  });

  return y + 2;
}

// ── Flat details table ────────────────────────────────────────────────────────
function drawFlatDetails(doc: jsPDF, billing: FlatBilling, y: number, settings: CompanySettings): number {
  y = ensurePageSpace(doc, y, 34, settings);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...NAVY);
  doc.text('Flat Details', MARGIN, y);
  doc.setDrawColor(...GOLD);
  doc.setLineWidth(0.6);
  doc.line(MARGIN, y + 4, PAGE_W - MARGIN, y + 4);
  y += 7;

  const total = calcFlatTotal(billing);

  autoTable(doc, {
    startY: y,
    margin: { left: MARGIN, right: MARGIN },
    head: [['Flat No.', 'Floor', 'Block / Tower', 'Area (Sq.Ft.)', 'Rate / Sq.Ft. (Rs.)', 'Total Cost (Rs.)']],
    body: [[
      billing.flatNo || '-',
      billing.floor || '-',
      billing.blockTower || '-',
      billing.areaSqft || '-',
      billing.ratePerSqft ? new Intl.NumberFormat('en-IN').format(Number(billing.ratePerSqft)) : '-',
      total ? fmtAmtShort(total) : '-',
    ]],
    headStyles: { fillColor: NAVY, textColor: WHITE, fontStyle: 'bold', fontSize: 8.5, halign: 'center', cellPadding: 2 },
    bodyStyles: { fontSize: 9, textColor: TEXT, halign: 'center', minCellHeight: 7, cellPadding: 2 },
    columnStyles: {
      0: { cellWidth: 18 },
      1: { cellWidth: 24 },
      2: { cellWidth: 36 },
      3: { cellWidth: 26 },
      4: { cellWidth: 38 },
      5: { cellWidth: 40 },
    },
    tableLineColor: BORDER,
    tableLineWidth: 0.2,
    alternateRowStyles: { fillColor: LIGHT_BG },
  });

  const nextY = (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 7;
  return ensurePageSpace(doc, nextY, 0, settings);
}

// ── Payment schedule ──────────────────────────────────────────────────────────
function drawPaymentSchedule(doc: jsPDF, billing: FlatBilling, y: number, settings: CompanySettings): number {
  y = ensurePageSpace(doc, y, 40, settings);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...NAVY);
  doc.text('Payment Schedule', MARGIN, y);
  doc.setDrawColor(...GOLD);
  doc.setLineWidth(0.6);
  doc.line(MARGIN, y + 4, PAGE_W - MARGIN, y + 4);
  y += 7;

  const paidRows = billing.payments.filter((p) => p.stage.trim());
  const rows = paidRows.map((p) => [
    p.stage || '-',
    p.amount ? fmtAmt(p.amount) : '-',
    p.dueDate ? formatDate(p.dueDate) : '-',
    p.status || '-',
  ]);

  const totalPaid = billing.payments.reduce((s, p) => s + (p.amount || 0), 0);

  autoTable(doc, {
    startY: y,
    margin: { left: MARGIN, right: MARGIN },
    head: [['Payment Stage', 'Amount (Rs.)', 'Due Date', 'Status']],
    body: [
      ...rows,
      [
        { content: 'Total', styles: { fontStyle: 'bold', textColor: WHITE, fillColor: NAVY } },
        { content: fmtAmt(totalPaid), styles: { fontStyle: 'bold', textColor: WHITE, fillColor: NAVY } },
        { content: '', styles: { fillColor: NAVY as unknown as [number, number, number] } },
        { content: '', styles: { fillColor: NAVY as unknown as [number, number, number] } },
      ],
    ],
    headStyles: { fillColor: NAVY, textColor: WHITE, fontStyle: 'bold', fontSize: 9, halign: 'center', cellPadding: 1.8 },
    bodyStyles: { fontSize: 9, textColor: TEXT, halign: 'center', minCellHeight: 6, cellPadding: 1.6 },
    columnStyles: {
      0: { halign: 'left', cellWidth: 58 },
      1: { cellWidth: 48 },
      2: { cellWidth: 42 },
      3: { cellWidth: 34 },
    },
    tableLineColor: BORDER,
    tableLineWidth: 0.2,
    alternateRowStyles: { fillColor: LIGHT_BG },
    didDrawPage: (data) => {
      if (data.pageNumber > 1) {
        drawHeader(doc, settings);
      }
    },
  });

  return (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 5;
}

// ── Amount summary ────────────────────────────────────────────────────────────
function drawAmountSummary(doc: jsPDF, billing: FlatBilling, y: number, settings: CompanySettings): number {
  const total = bookingPrice(billing);
  if (!total) return y;

  const received = bookingReceived(billing);
  const balance = total - received;

  const boxH = 22;
  y = ensurePageSpace(doc, y, boxH + 20, settings);
  doc.setFillColor(...LIGHT_BG);
  doc.rect(MARGIN, y, CONTENT_W, boxH, 'F');
  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.2);
  doc.rect(MARGIN, y, CONTENT_W, boxH);

  // Left accent stripe
  doc.setFillColor(...NAVY);
  doc.rect(MARGIN, y, 3, boxH, 'F');

  const labelX = MARGIN + 8;
  const valX = PAGE_W - MARGIN - 4;

  // Row 1: what the buyer pays
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...NAVY);
  doc.text(total === calcFlatTotal(billing) ? 'Price of the Flat:' : 'Agreed Price of the Flat:', labelX, y + 6);
  doc.text(fmtAmt(total), valX, y + 6, { align: 'right' });

  // Row 2: Received
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(...TEXT);
  doc.text('Received:', labelX, y + 12.5);
  doc.text(received ? fmtAmt(received) : 'Rs. 0', valX, y + 12.5, { align: 'right' });

  // Row 3: what is still to come
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  const overAllocatedColor: [number, number, number] = [190, 18, 60];
  doc.setTextColor(...(balance > 0 ? ORANGE : balance < 0 ? overAllocatedColor : NAVY));
  doc.text('Balance to Pay:', labelX, y + 19);
  doc.text(balance ? fmtAmt(balance) : 'Rs. 0', valX, y + 19, { align: 'right' });

  y += boxH + 5;

  // Amount in words
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(8.5);
  doc.setTextColor(...MUTED);
  const words = doc.splitTextToSize(`Price in Words: ${amountToWords(total)}`, CONTENT_W);
  doc.text(words, MARGIN, y);
  y += words.length * 5 + 4;

  if (billing.payments.some((p) => p.status === 'Partially Paid')) {
    doc.text('Stages marked as partially paid are not counted in the amount received.', MARGIN, y);
    y += 6;
  }

  return y;
}

// ── Terms & conditions ────────────────────────────────────────────────────────
function drawTerms(doc: jsPDF, billing: FlatBilling, y: number, settings: CompanySettings): number {
  if (!billing.terms.some((t) => t.trim())) return y;

  y = ensurePageSpace(doc, y, 30, settings);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...NAVY);
  doc.text('Terms & Conditions', MARGIN, y);
  doc.setDrawColor(...GOLD);
  doc.setLineWidth(0.6);
  doc.line(MARGIN, y + 4, PAGE_W - MARGIN, y + 4);
  y += 8;

  billing.terms.forEach((term, i) => {
    if (!term.trim()) return;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    const lines = doc.splitTextToSize(`${i + 1}. ${glueFragileTokens(term)}`, CONTENT_W - 2);
    if (y + lines.length * 5 > PAGE_H - 20) {
      y = newPage(doc, settings);
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(...TEXT);
    doc.text(lines, MARGIN, y);
    y += lines.length * 5 + 1;
  });

  return y + 4;
}

// ── Signature block ───────────────────────────────────────────────────────────
// Now supports signature image on the company side.
function drawSignatureBlock(doc: jsPDF, billing: FlatBilling, settings: CompanySettings, y: number) {
  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.3);
  doc.line(MARGIN, y, PAGE_W - MARGIN, y);
  y += 5;

  const colW = (CONTENT_W / 2) - 8;
  const rx = MARGIN + colW + 16;

  // ── Left: Company side ──
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(...MUTED);
  doc.text(`For ${settings.companyName || 'Construction Documents'}`, MARGIN, y);

  // Signature image (if provided) — shown above the signature line, aspect-fit inside
  // a 35x17mm box so it is never stretched or distorted.
  if (settings.signatureImage) {
    drawImageFit(doc, settings.signatureImage, MARGIN, y + 1.5, 35, 17);
  }

  // ── Right: Buyer side ──
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(...MUTED);
  doc.text("Buyer's Signature", rx, y);

  y += 20; // space for signature image / blank

  // Signature lines
  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.3);
  doc.line(MARGIN, y, MARGIN + colW, y);
  doc.line(rx, y, PAGE_W - MARGIN, y);

  y += 5;

  // Left: Authorized name & designation
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...NAVY);
  const authName = settings.authorizedPersonName || 'AUTHORIZED SIGNATORY';
  doc.text(authName, MARGIN, y);

  if (settings.designation) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text(settings.designation, MARGIN, y + 4.5);
  }

  // Right: Buyer name
  if (billing.buyerName) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(...TEXT);
    doc.text(billing.buyerName, rx, y);
  }
}

// ── Footer ────────────────────────────────────────────────────────────────────
function drawFooter(doc: jsPDF, settings: CompanySettings) {
  doc.setFillColor(...NAVY);
  doc.rect(0, PAGE_H - 9, PAGE_W, 9, 'F');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...WHITE);
  const txt = settings.footerText
    || [settings.companyName, settings.mobile, settings.email].filter(Boolean).join('  |  ');
  doc.text(txt, PAGE_W / 2, PAGE_H - 3.5, { align: 'center' });
}

// ── Public entry point ────────────────────────────────────────────────────────
export async function buildFlatBookingPdf(billing: FlatBilling, settings: CompanySettings): Promise<jsPDF> {
  // The images are loaded first, so the drawing below runs without a break
  const resolvedSettings = await resolveSettingsImages(settings);

  // Per-company branding (same theme engine the quotation PDF uses): every draw*
  // function below reads NAVY/GOLD/WHITE at call time, so reassigning them here,
  // before any drawing happens, is enough to brand the whole receipt — nothing else
  // in this file changes. Falls back to the original navy/gold when a company hasn't
  // set its own colors.
  const theme = createPdfTheme({ primaryColor: settings.primaryColor, secondaryColor: settings.secondaryColor }, false);
  NAVY = theme.primary;
  GOLD = theme.rule;
  WHITE = theme.onPrimary;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  const separatorY = drawHeader(doc, resolvedSettings);

  let y = separatorY + 3;
  const received = bookingReceived(billing);
  y = drawTitleBanner(doc, received > 0 ? 'FLAT BOOKING RECEIPT' : 'FLAT BOOKING', y);
  y = drawMetaBlock(doc, billing, y);
  if (received > 0) y = drawReceived(doc, billing, received, y);
  y = drawBuyerDetails(doc, billing, y, resolvedSettings);
  y = drawFlatDetails(doc, billing, y, resolvedSettings);
  y = drawPaymentSchedule(doc, billing, y, resolvedSettings);
  y = drawAmountSummary(doc, billing, y, resolvedSettings);
  y = drawTerms(doc, billing, y, resolvedSettings);

  // Ensure enough room for signature block (≈ 35mm) above the footer
  if (y > PAGE_H - 46) {
    y = newPage(doc, resolvedSettings);
  }

  drawSignatureBlock(doc, billing, resolvedSettings, y);
  for (let page = 1; page <= doc.getNumberOfPages(); page += 1) {
    doc.setPage(page);
    drawFooter(doc, resolvedSettings);
  }

  return doc;
}
