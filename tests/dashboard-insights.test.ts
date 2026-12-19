import assert from 'node:assert/strict';
import { test } from 'node:test';

import { addDays, dashboardToday, summarizeFlatSales } from '../server/src/dashboardInsights.ts';
import { buildCompanyFinancialReport, buildDashboardExtras, type CompanyFinancialSource } from '../server/src/routeHelpers.ts';

const ASOF = '2026-12-19';

// Customers: c1 Ravi (partly paid, one invoice due today, one upcoming), c2 (no due date, one draft), c3 (paid only by a
// voided receipt), c4 (prepaid advance larger than the overdue invoice).
const invoices = [
    { id: 'i1', invoice_number: 'INV-1', project_id: 'p1', customer_id: 'c1', status: 'Issued', grand_total: 1000, due_date: '2026-12-10', invoice_date: '2026-11-01' },
    { id: 'i2', invoice_number: 'INV-2', project_id: 'p1', customer_id: 'c1', status: 'Issued', grand_total: 500, due_date: '2026-12-19', invoice_date: '2026-12-01' },
    { id: 'i3', invoice_number: 'INV-3', project_id: 'p1', customer_id: 'c2', status: 'Issued', grand_total: 300, due_date: null, invoice_date: '2026-12-02' },
    { id: 'i4', invoice_number: 'INV-4', project_id: 'p1', customer_id: 'c2', status: 'Draft', grand_total: 800, due_date: '2026-12-01', invoice_date: '2026-12-03' },
    { id: 'i5', invoice_number: 'INV-5', project_id: 'p1', customer_id: 'c3', status: 'Issued', grand_total: 700, due_date: '2026-11-30', invoice_date: '2026-11-10' },
    { id: 'i6', invoice_number: 'INV-6', project_id: 'p1', customer_id: 'c4', status: 'Issued', grand_total: 200, due_date: '2026-12-05', invoice_date: '2026-11-20' },
    { id: 'i7', invoice_number: 'INV-7', project_id: 'p1', customer_id: 'c1', status: 'Issued', grand_total: 300, due_date: '2026-12-25', invoice_date: '2026-12-10' },
    { id: 'i8', invoice_number: 'INV-8', project_id: 'p1', customer_id: 'c2', status: 'Cancelled', grand_total: 900, due_date: '2026-12-01', invoice_date: '2026-12-04' },
];
const receipts = [
    { id: 'r1', project_id: 'p1', customer_id: 'c1', amount: 400, voided_at: null },
    { id: 'rv', project_id: 'p1', customer_id: 'c3', amount: 700, voided_at: '2026-12-02T00:00:00Z' },
    { id: 'radv', project_id: 'p1', customer_id: 'c4', amount: 500, voided_at: null },
];
const allocations = [
    { id: 'a1', invoice_id: 'i1', receipt_id: 'r1', allocated_amount: 400 },
    { id: 'a2', invoice_id: 'i5', receipt_id: 'rv', allocated_amount: 700 }, // voided receipt: pays nothing
];
const expenses = [
    { id: 'e1', project_id: 'p1', expense_type: 'supplier_bill', status: 'unpaid', bill_amount: 1000, due_date: '2026-12-10', supplier_name: 'Vizag Steel', supplier_bill_number: 'SB-1' },
    { id: 'e2', project_id: 'p1', expense_type: 'supplier_bill', status: 'unpaid', bill_amount: 500, due_date: '2026-12-19', supplier_name: 'Ramesh Cement', supplier_bill_number: 'SB-2' },
    { id: 'e3', project_id: 'p1', expense_type: 'supplier_bill', status: 'void', bill_amount: 900, due_date: '2026-12-01' },
    { id: 'e4', project_id: 'p1', expense_type: 'direct', status: 'unpaid', bill_amount: 400, due_date: '2026-12-01' },
    { id: 'e5', project_id: 'p1', expense_type: 'supplier_bill', status: 'paid', bill_amount: 400, due_date: '2026-12-02' },
    { id: 'e6', project_id: 'p1', expense_type: 'supplier_bill', status: 'unpaid', bill_amount: 100, due_date: null },
];
const expensePayments = [
    { id: 'pay1', project_expense_id: 'e1', amount: 300, voided_at: null },
    { id: 'pay2', project_expense_id: 'e1', amount: 200, voided_at: '2026-12-03T00:00:00Z' }, // voided: does not reduce the balance
    { id: 'pay3', project_expense_id: 'e5', amount: 400, voided_at: null },
];
const source: CompanyFinancialSource = {
    projects: [
        { id: 'p1', name: 'Villa', status: 'in_progress', business_model: 'contract_construction', contract_amount: 5000, budget_amount: 0 },
        { id: 'p2', name: 'Orchid Plaza', status: 'in_progress', business_model: 'property_development', contract_amount: 0, budget_amount: 0 },
        { id: 'p3', name: 'Old Site', status: 'completed', business_model: 'contract_construction', contract_amount: 100, budget_amount: 0 },
    ],
    invoices,
    expenses,
    receipts,
    allocations,
    investors: [],
    customers: [{ id: 'c1', name: 'Ravi' }, { id: 'c2', name: 'Sai' }, { id: 'c3', name: 'Lakshmi' }, { id: 'c4', name: 'Naidu' }],
    expensePayments,
};

/* ------------------------------- dates ------------------------------- */

test('dashboardToday is the calendar date in India, not the server date', () => {
    assert.equal(dashboardToday(new Date('2026-12-18T20:00:00Z')), '2026-12-19'); // 01:30 IST
    assert.equal(dashboardToday(new Date('2026-12-19T18:00:00Z')), '2026-12-19'); // 23:30 IST
    assert.equal(dashboardToday(new Date('2026-12-19T18:31:00Z')), '2026-12-20'); // just past midnight IST
    assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});

/* ----------------------- overdue from customers ----------------------- */

test('overdue from customers: counts only issued invoices with a balance past their due date', () => {
    const report: any = buildCompanyFinancialReport(source, null, ASOF);
    // i1: 1000 - 400 = 600 overdue (due 10 Dec). i2 is due today, i3 has no due date, i7 is not due yet: none overdue.
    // i4 (Draft) and i8 (Cancelled) are not receivables. i5's only payment is on a voided receipt: the full 700 is overdue.
    // i6 (200, overdue) stays overdue even though c4 holds a 500 advance: an advance is not a payment against the invoice.
    assert.deepEqual(report.customerOverdue, { amount: 1500, count: 3 });
});

test('overdue from customers is gross: it never exceeds the gross amount outstanding, and agrees per project and company-wide', () => {
    const company: any = buildCompanyFinancialReport(source, null, ASOF);
    const project: any = buildCompanyFinancialReport(source, 'p1', ASOF);
    assert.ok(company.customerOverdue.amount <= company.totalOutstanding);
    assert.equal(company.totalOutstanding, 2600);
    assert.equal(project.customerOverdue.amount, company.customerOverdue.amount);
    // The headline pending nets advances (BUSINESS_RULES): 2600 less c4's 500 advance capped at its 200 = 2400.
    assert.equal(company.netOutstanding, 2400);
    // So overdue (1500) may sit next to a lower net figure for a customer who has prepaid; the two are shown apart.
});

test('overdue from customers: a due date of today is not overdue until tomorrow', () => {
    const today: any = buildCompanyFinancialReport(source, null, '2026-12-19');
    const tomorrow: any = buildCompanyFinancialReport(source, null, '2026-12-20');
    assert.equal(today.customerOverdue.amount, 1500);
    assert.equal(tomorrow.customerOverdue.amount, 2000); // i2's 500 is now overdue
});

test('the defaulters list counts overdue invoices with the same cut-off', () => {
    const report: any = buildCompanyFinancialReport(source, null, ASOF);
    const ravi = report.defaulters.find((row: any) => row.customerName === 'Ravi');
    assert.equal(ravi.dueInvoices, 1); // i1 only: i2 is due today
    assert.equal(ravi.overdueAmount, 600);
});

test('defaulters and the dashboard agree: per customer, overdue invoices and amounts are the same gross figures', () => {
    const report: any = buildCompanyFinancialReport(source, null, ASOF);
    // c4's advance covers their whole balance, so the defaulters list omits them while the dashboard still counts the
    // overdue invoice. Every listed customer must reconcile to the dashboard total.
    assert.equal(report.defaulters.some((row: any) => row.customerName === 'Naidu'), false);
    const listedAmount = report.defaulters.reduce((sum: number, row: any) => sum + row.overdueAmount, 0);
    const listedCount = report.defaulters.reduce((sum: number, row: any) => sum + row.dueInvoices, 0);
    assert.deepEqual({ amount: listedAmount, count: listedCount }, { amount: 1300, count: 2 });
    assert.equal(report.customerOverdue.amount - listedAmount, 200); // c4's i6 only
    // The same day boundary applies to both.
    const tomorrow: any = buildCompanyFinancialReport(source, null, '2026-12-20');
    assert.equal(tomorrow.defaulters.reduce((sum: number, row: any) => sum + row.dueInvoices, 0), 3);
});

/* ----------------------- overdue to suppliers ----------------------- */

test('overdue to suppliers: bill minus valid payments, supplier bills only, past due only', () => {
    const report: any = buildCompanyFinancialReport(source, null, ASOF);
    // e1: 1000 - 300 = 700 (the voided 200 is ignored). e2 is due today, e3 is void, e4 is a direct expense,
    // e5 is fully paid and e6 has no due date.
    assert.deepEqual(report.supplierOverdue, { amount: 700, count: 1 });
    assert.ok(report.supplierOverdue.amount <= report.supplierOutstanding);
    // Supplier pending: e1 700 + e2 500 + e6 100.
    assert.equal(report.supplierOutstanding, 1300);
});

/* ----------------------------- coming up ----------------------------- */

const stages = [
    { id: 's1', project_id: 'p1', name: 'Finishing', status: 'in_progress', completion_percentage: 84, planned_end_date: '2026-12-30' },
    { id: 's2', project_id: 'p1', name: 'Slab', status: 'completed', completion_percentage: 100, planned_end_date: '2026-12-22' },
    { id: 's3', project_id: 'p3', name: 'Handover', status: 'pending', completion_percentage: 0, planned_end_date: '2026-12-24' }, // project completed
    { id: 's4', project_id: 'p1', name: 'Painting', status: 'pending', completion_percentage: 0, planned_end_date: '2027-01-03' }, // beyond 14 days
];
const purchaseOrders = [
    { id: 'po1', project_id: 'p1', po_number: 'PO-14', status: 'approved', expected_delivery_date: '2027-01-02' },
    { id: 'po2', project_id: 'p1', po_number: 'PO-15', status: 'draft', expected_delivery_date: '2026-12-22' },
    { id: 'po3', project_id: 'p1', po_number: 'PO-13', status: 'approved', expected_delivery_date: '2026-12-18' }, // already past
];
const bookings = [
    {
        id: 'b1', project_id: 'p2', document_number: 'BK-1', grand_total: 5000000, customers: { name: 'Ms. Rao' },
        booking_receipt_details: [{ booking_status: 'Confirmed', agreement_value: 5000000 }],
        payment_schedules: [
            { stage_name: 'Slab', amount: 1000000, due_date: '2026-12-28', status: 'Pending' },
            { stage_name: 'Booking', amount: 500000, due_date: '2026-12-20', status: 'Paid' },
        ],
    },
    {
        id: 'b2', project_id: 'p2', document_number: 'BK-2', grand_total: 3000000, customers: { name: 'Mr. Cancelled' },
        booking_receipt_details: { booking_status: 'Cancelled', agreement_value: 3000000 },
        payment_schedules: [{ stage_name: 'Booking', amount: 300000, due_date: '2026-12-22', status: 'Pending' }],
    },
];

test('coming up: lists only what falls due in the next 14 days, oldest first, with paid, cancelled and finished items left out', () => {
    const { upcoming } = buildDashboardExtras(source, { projectId: null, stages, purchaseOrders, bookings, asOf: ASOF });
    assert.deepEqual(
        upcoming.map((item) => [item.date, item.kind, item.title, item.amount]),
        [
            ['2026-12-19', 'customer_invoice', 'INV-2 · Ravi', 500], // due today still counts as coming up
            ['2026-12-19', 'supplier_bill', 'SB-2 · Ramesh Cement', 500],
            ['2026-12-25', 'customer_invoice', 'INV-7 · Ravi', 300],
            ['2026-12-28', 'flat_instalment', 'BK-1 · Ms. Rao', 1000000],
            ['2026-12-30', 'stage_end', 'Finishing', null],
            ['2027-01-02', 'po_delivery', 'PO-14', null], // last day of the window is included
        ],
    );
});

test('coming up: a customer invoice shows what is still owed, not its total', () => {
    const partlyPaid = { ...source, invoices: [{ id: 'x', invoice_number: 'INV-X', project_id: 'p1', customer_id: 'c1', status: 'Issued', grand_total: 1000, due_date: '2026-12-22' }], allocations: [{ id: 'ax', invoice_id: 'x', receipt_id: 'r1', allocated_amount: 400 }] };
    const { upcoming } = buildDashboardExtras(partlyPaid, { projectId: null, stages: [], purchaseOrders: [], bookings: [], asOf: ASOF });
    assert.equal(upcoming.find((item) => item.kind === 'customer_invoice')?.amount, 600);
});

test('coming up: a single-project scope only lists that project', () => {
    const { upcoming } = buildDashboardExtras(source, { projectId: 'p2', stages, purchaseOrders, bookings, asOf: ASOF });
    assert.deepEqual(upcoming.map((item) => item.kind), ['flat_instalment']);
});

test('coming up: another project\'s flat instalments and purchase orders never appear in a single-project view', () => {
    const { upcoming, flatSales } = buildDashboardExtras(source, {
        projectId: 'p1',
        stages: [],
        purchaseOrders: [...purchaseOrders, { id: 'po9', project_id: 'p2', po_number: 'PO-OTHER', status: 'approved', expected_delivery_date: '2026-12-21' }],
        bookings,
        asOf: ASOF,
    });
    assert.equal(upcoming.some((item) => item.kind === 'flat_instalment'), false);
    assert.equal(upcoming.some((item) => item.title === 'PO-OTHER'), false);
    assert.equal(upcoming.some((item) => item.title === 'PO-14'), true);
    assert.equal(flatSales, null);
});

/* ----------------------------- flat sales ----------------------------- */

test('flat sales: property development only, cancelled bookings left out, booking money kept apart from invoices', () => {
    const all = buildDashboardExtras(source, { projectId: null, stages: [], purchaseOrders: [], bookings, asOf: ASOF });
    assert.deepEqual(all.flatSales, { bookings: 1, agreementValue: 5000000, paid: 500000, balanceDue: 4500000, overdue: { amount: 0, count: 0 } });

    // The construction project has no flat sales at all: no card, not an empty one.
    const construction = buildDashboardExtras(source, { projectId: 'p1', stages: [], purchaseOrders: [], bookings, asOf: ASOF });
    assert.equal(construction.flatSales, null);

    // Booking payments never reach the customer receivables.
    const report: any = buildCompanyFinancialReport({ ...source }, null, ASOF);
    assert.equal(report.totalCollected, 900);
});

test('flat sales: null when the company has no property-development project; falls back to the grand total', () => {
    assert.equal(summarizeFlatSales(bookings, new Set(), ASOF), null);
    const noDetails = [{ project_id: 'p2', grand_total: 200, booking_receipt_details: [], payment_schedules: [{ amount: 50, status: ' PAID ' }] }];
    assert.deepEqual(summarizeFlatSales(noDetails, new Set(['p2']), ASOF), { bookings: 1, agreementValue: 200, paid: 50, balanceDue: 150, overdue: { amount: 0, count: 0 } });
    assert.deepEqual(summarizeFlatSales([], new Set(['p2']), ASOF), { bookings: 0, agreementValue: 0, paid: 0, balanceDue: 0, overdue: { amount: 0, count: 0 } });
});

/* --------------------------- recent invoices --------------------------- */

test('recent invoices: issued only, newest first', () => {
    const { recentInvoices } = buildDashboardExtras(source, { projectId: null, stages: [], purchaseOrders: [], bookings: [], asOf: ASOF });
    assert.deepEqual(recentInvoices.map((row) => row.number), ['INV-7', 'INV-3', 'INV-2', 'INV-6', 'INV-5', 'INV-1']);
    assert.equal(recentInvoices[0].customerName, 'Ravi');
});

test('flat instalments overdue: unpaid and past due on confirmed bookings only, kept apart from customer overdue', () => {
    const booking = (id: string, status: string, schedules: any[]) => ({
        id, project_id: 'p2', grand_total: 1000, booking_receipt_details: [{ booking_status: status, agreement_value: 1000 }], payment_schedules: schedules,
    });
    const rows = [
        booking('b1', 'Confirmed', [
            { amount: 100, due_date: '2026-12-10', status: 'Pending' }, // overdue
            { amount: 200, due_date: '2026-12-19', status: 'Pending' }, // due today: not overdue
            { amount: 300, due_date: '2026-12-01', status: 'Paid' }, // paid
            { amount: 50, due_date: null, status: 'Pending' }, // no due date
        ]),
        booking('b2', 'Completed', [{ amount: 40, due_date: '2026-11-30', status: 'pending' }]), // overdue
        booking('b3', 'Draft', [{ amount: 999, due_date: '2026-11-01', status: 'Pending' }]), // draft: no alert
        booking('b4', 'Cancelled', [{ amount: 999, due_date: '2026-11-01', status: 'Pending' }]), // cancelled: nothing owed
    ];
    const result = summarizeFlatSales(rows, new Set(['p2']), ASOF);
    assert.deepEqual(result?.overdue, { amount: 140, count: 2 });
    // Customer overdue is untouched by booking schedules.
    const report: any = buildCompanyFinancialReport(source, null, ASOF);
    assert.equal(report.customerOverdue.amount, 1500);
});
