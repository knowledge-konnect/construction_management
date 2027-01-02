import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { supabaseAdmin } from '../server/src/auth.ts';
import { companyPrintSettings } from '../server/src/company.ts';
import { flatBookingPdf, invoicePdf, quotationPdf, receiptPdf } from '../server/src/pdfs.ts';
import { bookingPrice, bookingReceived } from '../server/src/shared/flatBooking.ts';
import { companySettingsOf } from '../server/src/shared/companySettings.ts';

const original = (supabaseAdmin as any).from;
afterEach(() => { (supabaseAdmin as any).from = original; });

const filters: string[] = [];
function serve(rows: Record<string, unknown>) {
    filters.length = 0;
    (supabaseAdmin as any).from = (table: string) => {
        const chain: any = { select: () => chain, eq: (column: string, value: string) => { filters.push(`${table}.${column}=${value}`); return chain; }, maybeSingle: async () => ({ data: rows[table] ?? null, error: null }) };
        return chain;
    };
}
const company = { id: 'c1', name: 'Vizag Homes', logo_url: 'http://169.254.169.254/latest', company_settings: { city: 'Vizag', show_bank_on_pdf: true, bank_name: 'SBI', account_number: '123456789' } };
const isPdf = (pdf: Buffer) => assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');

test('the server makes the quotation, invoice and receipt PDF', async () => {
    serve({ companies: company, customers: { name: 'Lakshmi' }, projects: { name: 'Villa' } });
    isPdf(await quotationPdf({ id: 'q1', document_number: 'Q1', status: 'Sent', quotation_date: '2027-01-01', valid_until: '2027-01-31', grand_total: 118, tax_percentage: 18, document_sections: [{ id: 's', section_name: 'Work', document_items: [{ id: 'i', description: 'Wall', quantity: 1, unit: 'sq ft', rate: 118, amount: 118 }] }] }, 'c1'));
    isPdf(await invoicePdf({ customer_id: 'k1', project_id: 'p1', invoice_number: 'I1', invoice_date: '2027-01-01', status: 'Issued', grand_total: 118, items: [] }, 'c1'));
    isPdf(await receiptPdf({ customerId: 'k1', projectId: null, receiptNumber: 'R1', receivedDate: '2027-01-01', paymentMethod: 'upi', amount: 100 }, 'c1'));
    assert.ok(filters.includes('customers.company_id=c1') && filters.includes('projects.company_id=c1'));
});

test('the server makes the flat booking PDF', async () => {
    serve({ companies: company });
    isPdf(await flatBookingPdf({
        id: 'b1', document_number: 'RCP-1', quotation_date: '2027-01-02', builtup_area: 1000, customers: { name: 'Ramesh', mobile: '9848012345' },
        booking_receipt_details: [{ booking_id: 'BR-001', flat_no: '101', floor: '1st Floor', rate_per_sqft: 5000, booking_status: 'Confirmed' }],
        payment_schedules: [{ id: 'p', stage_name: 'Booking Advance', amount: 100000, display_order: 0 }], document_terms: [{ description: 'Note', display_order: 0 }],
    }, 'c1'));
});

test('the booking price is the agreed one, and only paid stages are received', () => {
    const row = (agreementValue: string) => ({ areaSqft: '1000', ratePerSqft: '5000', agreementValue });
    assert.equal(bookingPrice(row('')), 5000000);
    assert.equal(bookingPrice(row('4750000')), 4750000);
    const stage = (amount: number, status: string) => ({ id: status, stage: status, amount, dueDate: '', status });
    assert.equal(bookingReceived({ payments: [stage(200000.5, 'Paid'), stage(100000, 'Pending'), stage(50000, 'Partially Paid'), stage(0.25, 'Paid')] }), 200000.75);
    assert.equal(bookingReceived({ payments: [] }), 0);
});

test('a logo address outside our storage is never opened by the server', async () => {
    serve({ companies: company });
    const real = globalThis.fetch;
    let opened = 0;
    globalThis.fetch = (async () => { opened += 1; return new Response(''); }) as typeof fetch;
    try {
        isPdf(await receiptPdf({ receiptNumber: 'R1', amount: 1 }, 'c1'));
        assert.equal(opened, 0);
    } finally {
        globalThis.fetch = real;
    }
});

test('what is saved with the company wins over what an older browser kept', () => {
    const older = { tagline: 'Old', contactPerson: '', city: 'Old city', state: 'Telangana', pincode: '', showBankOnPdf: false, defaultState: '', footerText: '' };
    const settings = companySettingsOf(company, older);
    assert.deepEqual([settings.city, settings.showBankOnPdf, settings.tagline, settings.state], ['Vizag', true, 'Old', 'Telangana']);
    assert.equal(companySettingsOf({ company_settings: [{ tagline: '' }] }, older).tagline, '');
});

test('a print setting that is not sent is left alone', () => {
    assert.deepEqual(companyPrintSettings({ city: ' Vizag ', show_bank_on_pdf: false }), { city: 'Vizag', show_bank_on_pdf: false });
    assert.deepEqual(companyPrintSettings({ city: 5, show_bank_on_pdf: 'yes' }), {});
});
