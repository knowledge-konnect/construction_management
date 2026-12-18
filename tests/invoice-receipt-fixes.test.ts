import assert from 'node:assert/strict';
import test from 'node:test';

import { invoicePaymentStatus, invoicesForReceiptAllocation } from '../src/lib/financeDisplay.ts';
import { todayInIndia } from '../src/lib/quotationStatus.ts';
import { isValidGstStateCode, validateInvoicePayload } from '../server/src/invoices.ts';
import { receiptsVisibleToExternalViewer } from '../server/src/projects/receipts.ts';

// ── 1. Default dates use the India calendar day ─────────────────────────────
test('the finance default date is the India date, which is a day ahead of UTC after 18:30 UTC', () => {
    assert.equal(todayInIndia(new Date('2026-12-17T20:00:00Z')), '2026-12-18');
    assert.equal(todayInIndia(new Date('2026-12-17T18:29:00Z')), '2026-12-17');
    assert.equal(todayInIndia(new Date('2026-03-31T19:00:00Z')), '2026-04-01');
});

// ── 2. Allocation dropdown ──────────────────────────────────────────────────
const invoices = [
    { id: 'a', status: 'Issued', customer_id: 'c1', project_id: 'p1', grand_total: 1000, outstanding_amount: 400 },
    { id: 'b', status: 'Issued', customer_id: 'c2', project_id: 'p1', grand_total: 1000, outstanding_amount: 1000 },
    { id: 'c', status: 'Issued', customer_id: 'c1', project_id: 'p2', grand_total: 500, outstanding_amount: 500 },
    { id: 'd', status: 'Issued', customer_id: 'c1', project_id: null, grand_total: 300, outstanding_amount: 300 },
    { id: 'e', status: 'Issued', customer_id: 'c1', project_id: 'p1', grand_total: 800, outstanding_amount: 0 },
    { id: 'f', status: 'Draft', customer_id: 'c1', project_id: 'p1', grand_total: 200, outstanding_amount: 200 },
    { id: 'g', status: 'Cancelled', customer_id: 'c1', project_id: 'p1', grand_total: 200, outstanding_amount: 200 },
];
const ids = (rows: any[]) => rows.map((row) => row.id).sort();

test('a project receipt lists only issued, still-owing invoices of the same customer and project, plus company-level invoices', () => {
    assert.deepEqual(ids(invoicesForReceiptAllocation(invoices, { customerId: 'c1', projectId: 'p1' })), ['a', 'd']);
});

test('a company-level receipt lists the customer\'s owing invoices on every project', () => {
    assert.deepEqual(ids(invoicesForReceiptAllocation(invoices, { customerId: 'c1', projectId: null })), ['a', 'c', 'd']);
});

test('another customer\'s receipt never sees these invoices', () => {
    assert.deepEqual(ids(invoicesForReceiptAllocation(invoices, { customerId: 'c2', projectId: 'p1' })), ['b']);
    assert.deepEqual(ids(invoicesForReceiptAllocation(invoices, { customerId: 'c3', projectId: null })), []);
});

// ── 3. Derived payment status ───────────────────────────────────────────────
const today = '2026-12-17';

test('payment status: paid, partially paid, unpaid and overdue from server amounts', () => {
    assert.equal(invoicePaymentStatus({ status: 'Issued', grand_total: 1000, paid_amount: 1000, outstanding_amount: 0 }, today), 'Paid');
    assert.equal(invoicePaymentStatus({ status: 'Issued', grand_total: 1000, paid_amount: 300, outstanding_amount: 700, due_date: '2026-12-31' }, today), 'Partially Paid');
    assert.equal(invoicePaymentStatus({ status: 'Issued', grand_total: 1000, paid_amount: 0, outstanding_amount: 1000, due_date: '2026-12-17' }, today), 'Unpaid');
    assert.equal(invoicePaymentStatus({ status: 'Issued', grand_total: 1000, paid_amount: 0, outstanding_amount: 1000 }, today), 'Unpaid');
});

test('money still owed after the due date is overdue, even when part is paid; a paid invoice is never overdue', () => {
    assert.equal(invoicePaymentStatus({ status: 'Issued', grand_total: 1000, paid_amount: 0, outstanding_amount: 1000, due_date: '2026-12-16' }, today), 'Overdue');
    assert.equal(invoicePaymentStatus({ status: 'Issued', grand_total: 1000, paid_amount: 600, outstanding_amount: 400, due_date: '2026-12-01' }, today), 'Overdue');
    assert.equal(invoicePaymentStatus({ status: 'Issued', grand_total: 1000, paid_amount: 1000, outstanding_amount: 0, due_date: '2026-12-01' }, today), 'Paid');
});

test('drafts and cancelled invoices have no payment status', () => {
    assert.equal(invoicePaymentStatus({ status: 'Draft', grand_total: 1000, outstanding_amount: 1000, due_date: '2026-01-01' }, today), null);
    assert.equal(invoicePaymentStatus({ status: 'Cancelled', grand_total: 1000, outstanding_amount: 1000 }, today), null);
});

// ── 4. External viewers of /api/project-receipts ────────────────────────────
test('clients and investors see only published, non-voided receipts, without audit fields', () => {
    const rows = [
        { id: 'r1', amount: 100, visibility_status: 'published', voided_at: null, created_by: 'u1', voided_by: null, void_reason: null },
        { id: 'r2', amount: 200, visibility_status: 'internal', voided_at: null, created_by: 'u1' },
        { id: 'r3', amount: 300, visibility_status: 'published', voided_at: '2026-12-01T00:00:00Z', created_by: 'u1', voided_by: 'u2', void_reason: 'entered twice' },
        { id: 'r4', amount: 400, created_by: 'u1' },
    ];
    const visible = receiptsVisibleToExternalViewer(rows);
    assert.deepEqual(visible.map((row) => row.id), ['r1']);
    assert.equal('created_by' in visible[0], false);
    assert.equal('void_reason' in visible[0], false);
    assert.equal(visible[0].amount, 100);
});

// ── 5. GST state codes ──────────────────────────────────────────────────────
const gstInvoice = (overrides: Record<string, unknown> = {}) => ({
    customer_id: 'c1',
    is_gst_invoice: true,
    supply_type: 'intra_state',
    supplier_state_code_snapshot: '27',
    place_of_supply_state_code: '27',
    items: [{ description: 'Slab work', quantity: 1, rate: 1000, tax_percentage: 18 }],
    ...overrides,
});

test('valid GST state codes are 01–38 and 97, always two digits', () => {
    for (const code of ['01', '27', '38', '97']) assert.equal(isValidGstStateCode(code), true, code);
    for (const code of ['00', '39', '96', '99', '7', '027', 'MH', '', null, 27]) assert.equal(isValidGstStateCode(code as any), false, String(code));
});

test('a GST invoice needs a place of supply, and missing codes are no longer silently accepted', () => {
    assert.equal(validateInvoicePayload(gstInvoice()), null);
    assert.match(validateInvoicePayload(gstInvoice({ place_of_supply_state_code: undefined })) ?? '', /Place of supply state code is required/);
    assert.match(validateInvoicePayload(gstInvoice({ place_of_supply_state_code: '' })) ?? '', /Place of supply state code is required/);
});

test('invalid state codes are rejected', () => {
    assert.match(validateInvoicePayload(gstInvoice({ place_of_supply_state_code: '99' })) ?? '', /Place of supply state code must be a valid/);
    assert.match(validateInvoicePayload(gstInvoice({ supplier_state_code_snapshot: 'MH' })) ?? '', /Supplier state code must be a valid/);
    assert.match(validateInvoicePayload(gstInvoice({ customer_state_code_snapshot: '5' })) ?? '', /Customer state code must be a valid/);
});

test('supply type must match whether the place of supply is in the supplier state', () => {
    assert.match(validateInvoicePayload(gstInvoice({ place_of_supply_state_code: '29' })) ?? '', /intra-state GST invoice needs the place of supply in the supplier state/);
    assert.match(validateInvoicePayload(gstInvoice({ supply_type: 'inter_state' })) ?? '', /inter-state GST invoice needs the place of supply in a different state/);
    assert.equal(validateInvoicePayload(gstInvoice({ supply_type: 'inter_state', place_of_supply_state_code: '29' })), null);
});

test('a non-GST invoice needs no state codes', () => {
    assert.equal(validateInvoicePayload(gstInvoice({ is_gst_invoice: false, supplier_state_code_snapshot: null, place_of_supply_state_code: null })), null);
});

// ── Follow-up 1: client/investor collections report ─────────────────────────
test('the client collections report lists and totals only published, non-voided receipts', async () => {
    const { externalCollectionsReport } = await import('../server/src/routes/reports.ts');
    const rows = [
        { id: 'r1', amount: 1000, received_date: '2026-12-01', visibility_status: 'published', voided_at: null, created_by: 'u1' },
        { id: 'r2', amount: 500, received_date: '2026-12-02', visibility_status: 'internal', voided_at: null },
        { id: 'r3', amount: 700, received_date: '2026-12-03', visibility_status: 'published', voided_at: '2026-12-04T00:00:00Z', void_reason: 'bounced' },
        { id: 'r4', amount: 200, received_date: '2026-11-15', visibility_status: 'published', voided_at: null },
    ];
    const all = externalCollectionsReport(rows, null, null);
    assert.deepEqual(all.receipts.map((row: any) => row.id), ['r1', 'r4']);
    assert.equal(all.total, 1200);
    assert.equal(all.receipts.some((row: any) => 'created_by' in row || 'void_reason' in row), false);

    const december = externalCollectionsReport(rows, new Date('2026-12-01'), new Date('2026-12-31'));
    assert.deepEqual(december.receipts.map((row: any) => row.id), ['r1']);
    assert.equal(december.total, 1000);
});

// ── Follow-up 2: customer state code copied onto GST invoices ───────────────
test('a valid saved customer state code is copied; a code typed on the invoice wins', async () => {
    const { resolveCustomerStateCode } = await import('../server/src/invoices.ts');
    assert.deepEqual(resolveCustomerStateCode(undefined, '27', true), { code: '27', error: null });
    assert.deepEqual(resolveCustomerStateCode('29', '27', true), { code: '29', error: null });
    assert.deepEqual(resolveCustomerStateCode(null, null, true), { code: null, error: null });
});

test('an invalid saved customer state code blocks a GST invoice and is not copied onto a non-GST one', async () => {
    const { resolveCustomerStateCode } = await import('../server/src/invoices.ts');
    const gst = resolveCustomerStateCode(undefined, 'MH', true);
    assert.equal(gst.code, null);
    assert.match(gst.error ?? '', /saved GST state code is not valid/);
    assert.deepEqual(resolveCustomerStateCode(undefined, '99', false), { code: null, error: null });
});

// ── Follow-up 3: editing an existing GST draft ──────────────────────────────
test('a GST draft with no place of supply saves once a valid one is supplied, even with an old stored code', async () => {
    const { mergeInvoiceForValidation } = await import('../server/src/invoices.ts');
    const storedDraft = {
        customer_id: 'c1',
        is_gst_invoice: true,
        supply_type: 'intra_state',
        supplier_state_code_snapshot: '27',
        customer_state_code_snapshot: 'MH',
        place_of_supply_state_code: null,
        items: [{ description: 'Slab work', quantity: 1, rate: 1000, tax_percentage: 18 }],
    };
    const save = (payload: Record<string, unknown>) =>
        validateInvoicePayload(mergeInvoiceForValidation(storedDraft, payload), { stateCodeFieldsToCheck: Object.keys(payload) });

    assert.match(save({ notes: 'updated' }) ?? '', /Place of supply state code is required/);
    assert.equal(save({ notes: 'updated', place_of_supply_state_code: '27' }), null);
    assert.match(save({ place_of_supply_state_code: '99' }) ?? '', /Place of supply state code must be a valid/);
    assert.match(save({ place_of_supply_state_code: '29' }) ?? '', /intra-state GST invoice needs the place of supply in the supplier state/);
    assert.match(save({ place_of_supply_state_code: '27', customer_state_code_snapshot: 'MH' }) ?? '', /Customer state code must be a valid/);
});

// ── Customer and project must match ─────────────────────────────────────────
test('a project with a customer only takes that customer; company-level records and projects with no customer are open', async () => {
    const { customerProjectMismatchError } = await import('../server/src/customerProjectMatch.ts');
    assert.equal(customerProjectMismatchError('cust-ravi', 'cust-ravi'), null);
    assert.match(customerProjectMismatchError('cust-ravi', 'cust-suresh') ?? '', /belongs to a different customer/);
    assert.equal(customerProjectMismatchError(null, 'cust-suresh'), null);
    assert.equal(customerProjectMismatchError('cust-ravi', null), null);
});

test('the database lookup for a mismatch is scoped to the company and refuses with a 400', async () => {
    const { supabaseAdmin } = await import('../server/src/auth.ts');
    const { assertCustomerMatchesProject } = await import('../server/src/customerProjectMatch.ts');
    const original = (supabaseAdmin as any).from;
    const filters: Array<[string, unknown]> = [];
    (supabaseAdmin as any).from = () => {
        const chain: any = {
            select: () => chain,
            eq: (column: string, value: unknown) => { filters.push([column, value]); return chain; },
            maybeSingle: async () => ({ data: { customer_id: 'cust-ravi' }, error: null }),
        };
        return chain;
    };
    try {
        await assertCustomerMatchesProject('co1', 'p1', 'cust-ravi');
        await assert.rejects(assertCustomerMatchesProject('co1', 'p1', 'cust-suresh'), (err: any) => err.statusCode === 400);
        assert.deepEqual(filters.slice(0, 2), [['id', 'p1'], ['company_id', 'co1']]);
        filters.length = 0;
        await assertCustomerMatchesProject('co1', null, 'cust-suresh');
        assert.equal(filters.length, 0);
    } finally {
        (supabaseAdmin as any).from = original;
    }
});

test('a receipt with no customer offers no invoices to apply to', () => {
    assert.deepEqual(invoicesForReceiptAllocation(invoices, { customerId: null, projectId: 'p1' }), []);
});

test('the project list narrows to the chosen customer, and a project fills in its customer', async () => {
    const { projectsForCustomer, projectCustomerOptionId } = await import('../src/lib/financeDisplay.ts');
    const projects = [
        { id: 'p1', customerId: 'cust-ravi' },
        { id: 'p2', customerId: 'cust-suresh' },
        { id: 'p3', customerId: null },
        { id: 'p4', customer_id: 'party-copy-of-ravi' },
    ];
    const alias = new Map([['party-copy-of-ravi', 'cust-ravi']]);
    assert.deepEqual(projectsForCustomer(projects, 'cust-ravi', alias).map((p) => p.id), ['p1', 'p3', 'p4']);
    assert.deepEqual(projectsForCustomer(projects, '', alias).map((p) => p.id), ['p1', 'p2', 'p3', 'p4']);
    assert.deepEqual(projectsForCustomer(projects, 'cust-ravi', alias, 'p2').map((p) => p.id), ['p1', 'p2', 'p3', 'p4']);
    assert.equal(projectCustomerOptionId(projects[3], alias), 'cust-ravi');
    assert.equal(projectCustomerOptionId(projects[2], alias), null);
});

// ── Apartment projects are exempt ───────────────────────────────────────────
test('an apartment (property development) project is not restricted by its project customer when the buyer has a booking', async () => {
    const { supabaseAdmin } = await import('../server/src/auth.ts');
    const { assertCustomerMatchesProject, projectRestrictsCustomer } = await import('../server/src/customerProjectMatch.ts');
    assert.equal(projectRestrictsCustomer({ business_model: 'property_development' }), false);
    assert.equal(projectRestrictsCustomer({ business_model: 'contract_construction' }), true);
    assert.equal(projectRestrictsCustomer({ business_model: null }), true);

    const original = (supabaseAdmin as any).from;
    let row: any = { customer_id: 'cust-landowner', business_model: 'property_development' };
    (supabaseAdmin as any).from = () => {
        const chain: any = {
            select: () => chain, eq: () => chain, in: () => chain, limit: () => chain,
            maybeSingle: async () => ({ data: row, error: null }),
            then: (resolve: (v: unknown) => void) => resolve({ data: [{ id: 'booking-1' }], error: null }),
        };
        return chain;
    };
    try {
        await assertCustomerMatchesProject('co1', 'p1', 'cust-flat-buyer');
        row = { customer_id: 'cust-landowner', business_model: 'contract_construction' };
        await assert.rejects(assertCustomerMatchesProject('co1', 'p1', 'cust-flat-buyer'), (err: any) => err.statusCode === 400);
    } finally {
        (supabaseAdmin as any).from = original;
    }
});

test('on the Finance page an apartment project neither fills in nor narrows by customer', async () => {
    const { projectsForCustomer, projectCustomerOptionId } = await import('../src/lib/financeDisplay.ts');
    const apartment = { id: 'apt', customerId: 'cust-landowner', businessModel: 'property_development' };
    const house = { id: 'house', customerId: 'cust-landowner', businessModel: 'contract_construction' };
    const alias = new Map<string, string>();
    assert.equal(projectCustomerOptionId(apartment, alias), null);
    assert.equal(projectCustomerOptionId(house, alias), 'cust-landowner');
    assert.deepEqual(projectsForCustomer([apartment, house], 'cust-flat-buyer', alias).map((p) => p.id), ['apt']);
});

// ── Changing a project's customer ───────────────────────────────────────────
test('a project customer change is refused once the project has invoices or receipts', async () => {
    const { describeCustomerChangeBlock } = await import('../server/src/projects/projectRules.ts');
    const change = { businessModel: 'contract_construction', currentCustomerId: 'cust-ravi', nextCustomerId: 'cust-suresh' };
    assert.equal(describeCustomerChangeBlock(change, { invoices: 0, receipts: 0 }), null);
    assert.match(describeCustomerChangeBlock(change, { invoices: 1, receipts: 0 }) ?? '', /already has 1 invoice for the current customer/);
    assert.match(describeCustomerChangeBlock(change, { invoices: 2, receipts: 3 }) ?? '', /2 invoices and 3 receipts/);
    assert.match(describeCustomerChangeBlock({ ...change, currentCustomerId: null }, { invoices: 0, receipts: 1 }) ?? '', /1 receipt/);
});

test('no block for apartment projects, an unchanged customer, or clearing the customer', async () => {
    const { describeCustomerChangeBlock } = await import('../server/src/projects/projectRules.ts');
    const counts = { invoices: 4, receipts: 2 };
    assert.equal(describeCustomerChangeBlock({ businessModel: 'property_development', currentCustomerId: 'a', nextCustomerId: 'b' }, counts), null);
    assert.equal(describeCustomerChangeBlock({ businessModel: 'civil_works_contract', currentCustomerId: 'a', nextCustomerId: 'a' }, counts), null);
    assert.equal(describeCustomerChangeBlock({ businessModel: 'material_supply', currentCustomerId: 'a', nextCustomerId: null }, counts), null);
});

test('the record count is scoped to the project and company and skips cancelled invoices and voided receipts', async () => {
    const { supabaseAdmin } = await import('../server/src/auth.ts');
    const { getProjectCustomerRecordCounts } = await import('../server/src/projects/core.ts');
    const original = (supabaseAdmin as any).from;
    const calls: Record<string, string[]> = {};
    (supabaseAdmin as any).from = (table: string) => {
        calls[table] = [];
        const chain: any = {
            select: () => chain,
            eq: (c: string, v: unknown) => { calls[table].push(`eq:${c}=${v}`); return chain; },
            neq: (c: string, v: unknown) => { calls[table].push(`neq:${c}=${v}`); return chain; },
            is: (c: string, v: unknown) => { calls[table].push(`is:${c}=${v}`); return chain; },
            then: (resolve: (v: unknown) => void) => resolve({ count: table === 'invoices' ? 2 : 1, error: null }),
        };
        return chain;
    };
    try {
        assert.deepEqual(await getProjectCustomerRecordCounts('p1', 'co1'), { invoices: 2, receipts: 1 });
        assert.deepEqual(calls.invoices, ['eq:project_id=p1', 'eq:company_id=co1', 'neq:status=Cancelled']);
        assert.deepEqual(calls.project_receipts, ['eq:project_id=p1', 'eq:company_id=co1', 'is:voided_at=null']);
    } finally {
        (supabaseAdmin as any).from = original;
    }
});
