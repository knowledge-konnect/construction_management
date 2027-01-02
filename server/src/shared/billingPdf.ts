// Invoice and payment receipt PDFs, with the same company header as the quotation.
import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import { gstStateName } from './constants.js';
import type { CompanySettings } from './models.js';
import { drawBank, drawLetterhead, resolveSettingsImages } from './pdf.js';
import { loadPdfFonts, registerPdfFonts } from './pdfFonts.js';
import {
  CONTENT_W, MARGIN, PAGE_W, TABLE_MARGIN,
  addFooters, cardLayout, drawImageFit, ensureContHeader, ensureSpace, money, num2, qtyFmt, sectionHeading, setFont,
  type CardRow, type PdfCtx,
} from './pdfKit.js';
import { createPdfTheme } from './pdfTheme.js';
import { amountToWords, formatDate } from './utils.js';

export interface BillTo { name: string; mobile?: string | null; address?: string | null; gstin?: string | null }

export const billToOf = (customer: any): BillTo => ({
  name: customer?.name ?? 'Customer',
  mobile: customer?.mobile,
  address: [customer?.address, customer?.city, customer?.state].filter(Boolean).join(', '),
  gstin: customer?.gstin,
});

const METHODS: Record<string, string> = { cash: 'Cash', upi: 'UPI', bank_transfer: 'Bank transfer', cheque: 'Cheque', other: 'Other' };

/** A receipt as the API gives it. */
export const receiptForPdf = (receipt: any): ReceiptForPdf => ({
  number: receipt.receiptNumber ?? 'Receipt',
  date: String(receipt.receivedDate ?? receipt.received_date ?? '').slice(0, 10),
  method: METHODS[receipt.paymentMethod ?? receipt.payment_method] ?? 'Cash',
  reference: receipt.referenceNumber ?? receipt.reference_number ?? null,
  amount: amountOf(receipt.amount),
  used: amountOf(receipt.allocatedAmount ?? receipt.allocated_amount),
  advance: amountOf(receipt.unallocatedAmount ?? receipt.unallocated_amount),
  voided: Boolean(receipt.voidedAt ?? receipt.voided_at),
});

const amountOf = (value: unknown) => Number(value ?? 0) || 0;

/** The tax lines of an invoice. Without a CGST/SGST/IGST split it is one GST line. */
export function invoiceTaxLines(invoice: any): Array<[name: string, amount: number]> {
  const split: Array<[string, number]> = [['CGST', amountOf(invoice.cgst_amount)], ['SGST', amountOf(invoice.sgst_amount)], ['IGST', amountOf(invoice.igst_amount)]];
  const used = split.filter(([, amount]) => amount > 0);
  if (used.length > 0) return used;
  return amountOf(invoice.tax_amount) > 0 ? [['GST', amountOf(invoice.tax_amount)]] : [];
}

export async function startPdf(settings: CompanySettings, docRef: string): Promise<{ ctx: PdfCtx; settings: CompanySettings }> {
  const [fonts, resolved] = await Promise.all([loadPdfFonts(), resolveSettingsImages(settings)]);
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  if (fonts) registerPdfFonts(doc, fonts);
  const theme = createPdfTheme({ primaryColor: settings.primaryColor, secondaryColor: settings.secondaryColor }, !!fonts);
  return { ctx: { doc, theme, headed: new Set(), docRef, companyName: settings.companyName || 'Construction Documents', phone: settings.mobile }, settings: resolved };
}

function drawCards(ctx: PdfCtx, billTo: BillTo, toTitle: string, title: string, rows: CardRow[], y: number) {
  const w = (CONTENT_W - 6) / 2;
  const left = cardLayout(ctx, w, toTitle, [
    { value: billTo.name, strong: true },
    { label: 'Mobile', value: billTo.mobile ?? '' },
    { label: 'Address', value: billTo.address ?? '' },
    { label: 'GSTIN', value: billTo.gstin ?? '' },
  ]);
  const right = cardLayout(ctx, w, title, rows, 32);
  const h = Math.max(left.height, right.height);
  left.draw(MARGIN, y, h);
  right.draw(MARGIN + w + 6, y, h);
  return y + h;
}

function drawSums(ctx: PdfCtx, sums: Array<[name: string, amount: number, strong?: boolean]>, y: number) {
  const { doc, theme } = ctx;
  autoTable(doc, {
    startY: y,
    body: sums.map(([name, amount]) => [name, money(theme, amount)]),
    theme: 'plain',
    styles: { font: theme.font, fontSize: 9, textColor: theme.text, cellPadding: { top: 1.5, bottom: 1.5, left: 2, right: 2 } },
    columnStyles: { 1: { halign: 'right' } },
    didParseCell: (cell) => {
      if (!sums[cell.row.index]?.[2]) return;
      cell.cell.styles.fontStyle = 'bold';
      cell.cell.styles.fillColor = theme.tint;
    },
    rowPageBreak: 'avoid',
    margin: { ...TABLE_MARGIN, left: PAGE_W / 2 },
    willDrawPage: () => ensureContHeader(ctx),
  });
  return (doc as any).lastAutoTable.finalY as number;
}

function drawWords(ctx: PdfCtx, amount: number, y: number) {
  const { doc, theme } = ctx;
  setFont(doc, theme, 'normal', 8.5, theme.muted);
  const lines = doc.splitTextToSize(`Amount in words: ${amountToWords(amount)}`, CONTENT_W) as string[];
  y = ensureSpace(ctx, y, lines.length * 4);
  doc.text(lines, MARGIN, y);
  return y + lines.length * 4;
}

function drawSignature(ctx: PdfCtx, s: CompanySettings, y: number) {
  const { doc, theme } = ctx;
  y = ensureSpace(ctx, y, 32);
  const right = PAGE_W - MARGIN;
  setFont(doc, theme, 'bold', 9, theme.heading);
  doc.text(`For ${ctx.companyName}`, right, y + 4, { align: 'right', maxWidth: CONTENT_W / 2 });
  if (s.signatureImage) drawImageFit(doc, s.signatureImage, right - 40, y + 7, 40, 14);
  setFont(doc, theme, 'normal', 8, theme.muted);
  doc.text(s.authorizedPersonName || 'Authorized Signatory', right, y + 27, { align: 'right' });
}

export async function buildInvoicePdf(invoice: any, billTo: BillTo, projectName: string | null, companySettings: CompanySettings): Promise<jsPDF> {
  const number = invoice.invoice_number ?? 'Draft';
  const { ctx, settings } = await startPdf(companySettings, number);
  const { doc, theme } = ctx;
  const gst = !!invoice.is_gst_invoice;
  // The GST number the invoice was made with, which can differ from today's
  const issuer = { ...settings, gstin: invoice.supplier_gstin_snapshot || settings.gstin };
  const title = invoice.status === 'Cancelled' ? 'CANCELLED' : gst ? 'TAX INVOICE' : 'INVOICE';
  let y = drawLetterhead(ctx, issuer, title, number, [
    `Date: ${formatDate(invoice.invoice_date ?? '')}`,
    ...(invoice.due_date ? [`Pay before: ${formatDate(invoice.due_date)}`] : []),
  ]);

  y = drawCards(ctx, { ...billTo, gstin: invoice.customer_gstin_snapshot || billTo.gstin }, 'Bill to', 'Details', [
    { label: 'Project', value: projectName ?? '-' },
    ...(gst && invoice.place_of_supply_state_code ? [{ label: 'Place of supply', value: gstStateName(String(invoice.place_of_supply_state_code)) }] : []),
    ...(gst ? [{ label: 'Reverse charge', value: invoice.reverse_charge ? 'Yes' : 'No' }] : []),
  ], y + 6) + 7;

  const taxes = invoiceTaxLines(invoice);
  const items: any[] = Array.isArray(invoice.items) && invoice.items.length > 0
    ? invoice.items
    : [{ description: 'Work done', quantity: 1, rate: invoice.grand_total, total_amount: invoice.grand_total }];
  const head = ['#', 'Description', ...(gst ? ['HSN/SAC'] : []), 'Qty', 'Rate', ...(taxes.length ? ['Before tax', 'GST'] : []), `Amount (${theme.rupee})`];
  autoTable(doc, {
    startY: y,
    head: [head],
    body: items.map((item, i) => [
      String(i + 1),
      item.description || 'Item',
      ...(gst ? [item.hsn_sac_code || '-'] : []),
      `${qtyFmt(amountOf(item.quantity))} ${item.unit ?? ''}`.trim(),
      num2(amountOf(item.rate)),
      ...(taxes.length ? [num2(amountOf(item.total_amount) - amountOf(item.tax_amount)), `${qtyFmt(amountOf(item.tax_percentage))}%`] : []),
      num2(amountOf(item.total_amount)),
    ]),
    theme: 'grid',
    styles: { font: theme.font, fontSize: 8.5, textColor: theme.text, lineColor: theme.border, lineWidth: 0.15, cellPadding: 2, valign: 'top' },
    headStyles: { fillColor: theme.primary, textColor: theme.onPrimary, fontStyle: 'bold' },
    columnStyles: Object.fromEntries(head.map((name, i) => [i, name === '#' ? { cellWidth: 9 } : name === 'Description' ? {} : name === 'HSN/SAC' ? { cellWidth: 20 } : { halign: 'right', cellWidth: name === 'GST' ? 14 : name === 'Qty' ? 20 : 27 }])) as any,
    didParseCell: (cell) => { if (cell.section === 'head' && cell.column.index > (gst ? 2 : 1)) cell.cell.styles.halign = 'right'; },
    rowPageBreak: 'avoid',
    margin: TABLE_MARGIN,
    willDrawPage: () => ensureContHeader(ctx),
  });

  const total = amountOf(invoice.grand_total);
  const paid = amountOf(invoice.paid_amount);
  y = drawSums(ctx, [
    ...(taxes.length ? [['Before tax', amountOf(invoice.subtotal)] as [string, number]] : []),
    ...taxes,
    ['Total', total, true],
    ...(paid > 0 ? [['Paid', paid], ['Left to pay', amountOf(invoice.outstanding_amount), true]] as Array<[string, number, boolean?]> : []),
  ], (doc as any).lastAutoTable.finalY + 3) + 7;
  // A percentage is saved without its amount, which is in the tax details
  const discount = amountOf(invoice.discount_amount) || amountOf(invoice.tax_breakup?.discount_amount);
  if (discount > 0) {
    setFont(doc, theme, 'normal', 8.5, theme.muted);
    doc.text(`A discount of ${money(theme, discount)} is already taken off.`, MARGIN, y);
    y += 5;
  }
  y = drawWords(ctx, total, y);

  if (invoice.notes) {
    y = sectionHeading(ctx, 'Notes', ensureSpace(ctx, y + 6, 16));
    setFont(doc, theme, 'normal', 8.5, theme.text);
    for (const line of doc.splitTextToSize(String(invoice.notes), CONTENT_W) as string[]) {
      y = ensureSpace(ctx, y, 5);
      setFont(doc, theme, 'normal', 8.5, theme.text);
      doc.text(line, MARGIN, y);
      y += 4.2;
    }
  }
  if (settings.showBankOnPdf && invoice.status !== 'Cancelled' && (settings.accountNumber || settings.upiId)) y = drawBank(ctx, settings, y + 5);
  drawSignature(ctx, settings, y + 6);
  addFooters(ctx);
  return doc;
}

export interface ReceiptForPdf { number: string; date: string; method: string; reference: string | null; amount: number; used: number; advance: number; voided: boolean }

export async function buildReceiptPdf(receipt: ReceiptForPdf, from: BillTo, projectName: string | null, companySettings: CompanySettings): Promise<jsPDF> {
  const { ctx, settings } = await startPdf(companySettings, receipt.number);
  let y = drawLetterhead(ctx, settings, receipt.voided ? 'CANCELLED' : 'RECEIPT', receipt.number, [`Date: ${formatDate(receipt.date)}`]);
  y = drawCards(ctx, from, 'Received from', 'Details', [
    { label: 'Project', value: projectName ?? '-' },
    { label: 'Paid by', value: receipt.method },
    { label: 'Reference', value: receipt.reference ?? '' },
  ], y + 6) + 6;
  y = drawSums(ctx, [
    ['Amount received', receipt.amount, true],
    ['Used for invoices', receipt.used],
    ...(receipt.advance > 0 ? [['Kept as advance', receipt.advance] as [string, number]] : []),
  ], y) + 7;
  y = drawWords(ctx, receipt.amount, y);
  drawSignature(ctx, settings, y + 6);
  addFooters(ctx);
  return ctx.doc;
}
