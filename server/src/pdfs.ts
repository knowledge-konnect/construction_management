import { readFile } from 'node:fs/promises';
import { supabaseAdmin } from './auth.js';
import { getCompanyById } from './company.js';
import { dashboardToday } from './dashboardInsights.js';
import { buildReportExcel } from './reportExcel.js';
import { billToOf, buildInvoicePdf, buildReceiptPdf, receiptForPdf } from './shared/billingPdf.js';
import { companySettingsOf } from './shared/companySettings.js';
import { parseFlatBillingRow } from './shared/flatBooking.js';
import { buildFlatBookingPdf } from './shared/flatBookingPdf.js';
import { renderQuotation, setPdfImageLoader } from './shared/pdf.js';
import { setPdfFontLoader } from './shared/pdfFonts.js';
import { parseDocumentRow } from './shared/quotationMapper.js';
import { buildProgressPdf } from './shared/progressPdf.js';
import type { Report } from './shared/report.js';
import { buildReportPdf } from './shared/reportPdf.js';
import { getProgress } from './weeklyUpdate.js';

// The mobile app's PDFs. The drawing code in shared/ is the website's own, so both make the same document.

setPdfFontLoader((file) => readFile(new URL(`../fonts/${file}`, import.meta.url)));

// A logo is normally a data URL. Any other address is opened only on the company's own storage, never one that
// somebody typed, because this request comes from the server.
async function pictureOf(url: string): Promise<string | null> {
    if (url.startsWith('data:image/')) return url;
    const storage = process.env.SUPABASE_URL;
    if (!storage || !URL.canParse(url) || new URL(url).origin !== new URL(storage).origin) return null;
    try {
        const answer = await fetch(url, { signal: AbortSignal.timeout(10_000), redirect: 'error' });
        const type = answer.headers.get('content-type') ?? '';
        if (!answer.ok || !type.startsWith('image/')) return null;
        return `data:${type};base64,${Buffer.from(await answer.arrayBuffer()).toString('base64')}`;
    } catch {
        return null;
    }
}
setPdfImageLoader(pictureOf);

const settingsOf = async (companyId: string) => companySettingsOf(await getCompanyById(companyId));

async function rowOf(table: 'customers' | 'projects', id: string | null, companyId: string): Promise<any> {
    if (!id) return null;
    const { data, error } = await supabaseAdmin.from(table).select('*').eq('id', id).eq('company_id', companyId).maybeSingle();
    if (error) throw error;
    return data;
}

const bytesOf = (doc: { output(type: 'arraybuffer'): ArrayBuffer }) => Buffer.from(doc.output('arraybuffer'));

export async function quotationPdf(row: any, companyId: string): Promise<Buffer> {
    const quotation = parseDocumentRow(row);
    if (!quotation) throw new Error('The quotation could not be read.');
    return bytesOf(await renderQuotation(quotation, await settingsOf(companyId)));
}

export async function invoicePdf(invoice: any, companyId: string): Promise<Buffer> {
    const [settings, customer, project] = await Promise.all([settingsOf(companyId), rowOf('customers', invoice.customer_id, companyId), rowOf('projects', invoice.project_id, companyId)]);
    return bytesOf(await buildInvoicePdf(invoice, billToOf(customer), project?.name ?? null, settings));
}

export async function receiptPdf(receipt: any, companyId: string): Promise<Buffer> {
    const [settings, customer, project] = await Promise.all([settingsOf(companyId), rowOf('customers', receipt.customerId, companyId), rowOf('projects', receipt.projectId, companyId)]);
    return bytesOf(await buildReceiptPdf(receiptForPdf(receipt), billToOf(customer), project?.name ?? null, settings));
}

export async function flatBookingPdf(row: any, companyId: string): Promise<Buffer> {
    return bytesOf(await buildFlatBookingPdf(parseFlatBillingRow(row), await settingsOf(companyId)));
}

export async function reportPdf(report: Report, companyId: string): Promise<Buffer> {
    return bytesOf(await buildReportPdf(report, await settingsOf(companyId), dashboardToday()));
}

export async function reportExcel(report: Report, companyId: string): Promise<Buffer> {
    return Buffer.from(buildReportExcel(report, (await settingsOf(companyId)).companyName || 'Company'));
}

export async function progressPdf(projectId: string, companyId: string, photoIds: string[]): Promise<Buffer> {
    const [progress, settings] = await Promise.all([getProgress(projectId, companyId, photoIds), settingsOf(companyId)]);
    const photos = await Promise.all(progress.photos.map(async ({ url, ...photo }) => ({ ...photo, image: await pictureOf(url) })));
    // The builder chose these photos, so a PDF without one of them is not made silently
    if (photos.some((one) => !one.image)) throw new Error('A chosen photo could not be read.');
    return bytesOf(await buildProgressPdf({ ...progress, photos: photos as Array<(typeof photos)[number] & { image: string }> }, settings));
}
