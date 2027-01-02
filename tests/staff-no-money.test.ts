import assert from 'node:assert/strict';
import Fastify from '../server/node_modules/fastify/fastify.js';
import type { FastifyInstance } from '../server/node_modules/fastify/fastify.js';
import { after, before, test } from 'node:test';
import { signJwt, supabaseAdmin } from '../server/src/auth.ts';
import { withoutMoney } from '../server/src/projects/projectRules.ts';
import { registerCustomerRoutes } from '../server/src/routes/customers.ts';
import { registerFlatBillingRoutes } from '../server/src/routes/flatBilling.ts';
import { registerInvoiceRoutes } from '../server/src/routes/invoices.ts';
import { registerPdfRoutes } from '../server/src/routes/pdfs.ts';
import { registerProjectRoutes } from '../server/src/routes/projects.ts';
import { registerQuotationRoutes } from '../server/src/routes/quotations.ts';
import { registerAccessRoutes } from '../server/src/routes/projectResources/access.ts';
import { registerExtraWorkRoutes } from '../server/src/routes/projectResources/extraWorks.ts';
import { registerProgressRoutes } from '../server/src/routes/projectResources/progress.ts';
import { registerWeeklyUpdateRoutes } from '../server/src/routes/projectResources/weeklyUpdate.ts';
import { registerExternalPdfRoutes } from '../server/src/routes/externalPdfs.ts';
import { registerReceiptRoutes } from '../server/src/routes/receipts.ts';
import { registerReportRoutes } from '../server/src/routes/reports.ts';
import { investorAccessStatus } from '../src/lib/investorStatus.ts';
import { createFakeDb } from './fake-supabase.ts';

// Staff work with projects, stages, photos and customers, and never with money. The server decides this, not the menu.
let app: FastifyInstance;
const original = (supabaseAdmin as any).from;
const headers = { authorization: `Bearer ${signJwt({ sub: 'staff' })}` };

before(async () => {
    const db = createFakeDb();
    (supabaseAdmin as any).from = db.from;
    const t = db.state.tables;
    t.company_users = [{ id: 'm1', company_id: 'co1', user_id: 'staff', role: 'staff', is_active: true }];
    t.users = [{ id: 'staff', email: 's@x.test', role: 'user' }];
    t.projects = [{ id: 'p1', company_id: 'co1', name: 'Villa', contract_amount: 1000000, budget_amount: 700000 }];
    t.project_progress_updates = [{ id: 'u1', project_id: 'p1', projects: { company_id: 'co1' } }];
    for (const table of ['invoices', 'receipts', 'project_receipts']) t[table] = [{ id: 'd1', company_id: 'co1', project_id: 'p1', amount: 5, grand_total: 5 }];
    t.project_attachments = [
        { id: 'plan', project_id: 'p1', expense_id: null, storage_path: 'https://x.test/plan.pdf', visibility_status: 'internal', deleted_at: null },
        { id: 'bill', project_id: 'p1', expense_id: 'e1', storage_path: 'https://x.test/bill.jpg', visibility_status: 'internal', deleted_at: null },
    ];
    t.documents = [
        { id: 'q1', company_id: 'co1', document_type: 'Quotation', is_deleted: false, grand_total: 5, status: 'Sent' },
        { id: 'b1', company_id: 'co1', document_type: 'BookingReceipt', is_deleted: false, grand_total: 5 },
    ];
    app = Fastify();
    for (const register of [registerCustomerRoutes, registerFlatBillingRoutes, registerInvoiceRoutes, registerPdfRoutes, registerProjectRoutes, registerQuotationRoutes, registerReceiptRoutes, registerReportRoutes, registerAccessRoutes, registerExtraWorkRoutes, registerProgressRoutes, registerWeeklyUpdateRoutes, registerExternalPdfRoutes]) register(app);
    await app.ready();
});
after(async () => {
    (supabaseAdmin as any).from = original;
    await app.close();
});

// Valid enough to pass the check of the form, so the answer comes from the role
const body = {
    name: 'New project',
    invoice: { customer_id: 'c1', items: [{ description: 'Work', quantity: 1, rate: 10 }] },
    receipt: { customer_id: 'c1', amount: 10 },
    quotation: { id: 'q1' },
    flatBilling: { id: 'b1', projectId: 'p1', projectName: 'Villa', buyerName: 'Ravi', buyerPhone: '9800000001', flatNo: '101', areaSqft: 1000, ratePerSqft: 10, date: '2027-01-01', payments: [{ stage: 'Booking', percentage: 100, amount: 10000 }] },
};

const blocked: Array<['GET' | 'POST' | 'PUT' | 'DELETE', string]> = [
    ['GET', '/api/invoices'], ['GET', '/api/invoices/d1'], ['POST', '/api/invoices'], ['POST', '/api/invoices/d1/issue'], ['POST', '/api/invoices/d1/cancel'], ['DELETE', '/api/invoices/d1'],
    ['GET', '/api/receipts'], ['GET', '/api/receipts/d1'], ['POST', '/api/receipts'], ['PUT', '/api/receipts/d1'], ['DELETE', '/api/receipts/d1'],
    ['GET', '/api/quotations'], ['GET', '/api/quotations/q1'], ['POST', '/api/quotations'], ['POST', '/api/quotations/q1/status'], ['DELETE', '/api/quotations/q1'],
    ['GET', '/api/flat-billings'], ['GET', '/api/flat-billings/b1'], ['POST', '/api/flat-billings'], ['DELETE', '/api/flat-billings/b1'],
    ['GET', '/api/quotations/q1/pdf'], ['GET', '/api/invoices/d1/pdf'], ['GET', '/api/receipts/d1/pdf'],
    ['GET', '/api/customer-statement?partyId=c1'],
    ['GET', '/api/reports/summary'], ['GET', '/api/reports/projects'], ['GET', '/api/reports/dashboard-full'], ['GET', '/api/reports/project-financials?projectId=p1'],
    ['POST', '/api/projects'], ['PUT', '/api/projects/p1'], ['DELETE', '/api/projects/p1'],
    ['GET', '/api/projects/p1/weekly-update'], ['POST', '/api/projects/p1/share-photos'], ['PUT', '/api/project-attachments/d1'], ['DELETE', '/api/project-attachments/d1'],
    ['GET', '/api/projects/p1/extra-works'], ['POST', '/api/projects/p1/extra-works'], ['POST', '/api/extra-works/x1/answer'], ['POST', '/api/external/extra-works/x1/answer'],
    ['GET', '/api/external/invoices/00000000-0000-0000-0000-000000000000/pdf'],
    ['GET', '/api/project-expenses?projectId=p1'], ['GET', '/api/project-receipts?projectId=p1'],
];

for (const [method, url] of blocked) {
    test(`staff cannot ${method} ${url}`, async () => {
        const res = await app.inject({ method, url, headers, ...(method === 'GET' ? {} : { payload: url.endsWith('/status') ? { status: 'Accepted' } : url.endsWith('/answer') ? { status: 'approved' } : body }) });
        assert.equal(res.statusCode, 403, res.body);
    });
}

test('staff cannot show an update or a document to the customer', async () => {
    const send = (method: 'POST' | 'PUT', url: string, payload: any) => app.inject({ method, url, headers, payload: { projectId: 'p1', visibilityStatus: 'published', ...payload } });
    for (const res of [await send('POST', '/api/project-progress-updates', { title: 'x' }), await send('PUT', '/api/project-progress-updates/u1', {}), await send('POST', '/api/project-attachments', { storagePath: 'https://x.test/a.pdf' })]) {
        assert.equal(res.statusCode, 403);
        assert.match(res.json().error, /Only an owner or admin/);
    }
});

test('staff get the documents of a project, but not the photos of its bills', async () => {
    const res = await app.inject({ url: '/api/project-attachments?projectId=p1', headers });
    assert.equal(res.statusCode, 200, res.body);
    assert.deepEqual(res.json().attachments.map((one: any) => one.id), ['plan']);
});

test('staff get projects without amounts', async () => {
    for (const url of ['/api/projects', '/api/projects/p1']) {
        const res = await app.inject({ url, headers });
        assert.equal(res.statusCode, 200, res.body);
        assert.ok(res.body.includes('Villa'));
        assert.ok(!/1000000|700000/.test(res.body), url);
    }
    assert.deepEqual(withoutMoney({ id: 'p1', contract_amount: 1, budget_amount: 2, projected_sales_value: 3, land_cost: 4 }), { id: 'p1', contract_amount: null, budget_amount: null, projected_sales_value: null, land_cost: null });
});

test('an investor is "Invited" until the invitation is accepted', () => {
    const now = Date.parse('2027-01-01T00:00:00Z');
    const label = (row: any) => investorAccessStatus(row, now).label;
    assert.equal(label({ invitationStatus: 'pending', invitationExpiresAt: '2027-01-05T00:00:00Z', userId: 'u1' }), 'Invited');
    assert.equal(label({ invitationStatus: 'pending', invitationExpiresAt: '2026-12-30T00:00:00Z' }), 'Invite expired');
    assert.equal(label({ invitationStatus: 'accepted' }), 'Accepted');
    assert.equal(label({ invitationStatus: 'revoked' }), 'Access removed');
    assert.equal(label({ invitationStatus: 'none' }), 'Not invited');
});
