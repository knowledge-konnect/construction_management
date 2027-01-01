import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
    activeProjectStats,
    buildAttentionItems,
    buildMoneySummary,
    formatCompactINR,
    isStaleProgress,
    projectStatusCounts,
    reconcilePending,
    topCustomersOwing,
} from '../src/lib/dashboardSummary.ts';

const summary = (over: Record<string, unknown> = {}): any => ({
    projectId: 'p1', projectName: 'Villa', status: 'in_progress', businessModel: 'contract_construction',
    contractValue: 1000000, projectedSalesValue: 0, landCost: 0, projectBudget: 0, expectedEndDate: null,
    billed: 0, collected: 0, outstanding: 0, expenses: 0, netCashFlow: 0, budgetUtilization: null, ...over,
});

const report = (over: Record<string, unknown> = {}): any => ({
    totalBilled: 1000, totalCollected: 400, totalOutstanding: 600, netOutstanding: 500, totalUnappliedAdvances: 100,
    supplierOutstanding: 300, unpaidDirectExpenses: 50, totalExpenses: 900, projectCashOut: 350, projectNetCashFlow: 50, netCashFlow: 50,
    customerOverdue: { amount: 200, count: 1 }, supplierOverdue: { amount: 0, count: 0 }, projectSummaries: [], ...over,
});

test('compact amounts use lakh and crore and keep the sign', () => {
    assert.equal(formatCompactINR(4820000), '₹48.2L');
    assert.equal(formatCompactINR(32000000), '₹3.2Cr');
    assert.equal(formatCompactINR(-150000), '-₹1.5L');
    assert.equal(formatCompactINR(null), 'N/A');
});

test('money panel: customers pending is net of advances and the equation adds up', () => {
    const { customers } = buildMoneySummary(report());
    assert.equal(customers.pending, 500);
    assert.equal(customers.invoiced - customers.paidAgainstInvoices - customers.advancesSetOff, customers.pending);
    assert.deepEqual(customers.overdue, { amount: 200, count: 1 });
});

test('money panel: cash is received minus project cash out, and supplier pending leaves out direct expenses', () => {
    const { cash, suppliers } = buildMoneySummary(report());
    assert.equal(cash.net, 50);
    assert.equal(cash.received - (cash.paidOut ?? 0), cash.net);
    assert.equal(cash.showSum, true);
    assert.equal(suppliers.pending, 300);
    assert.equal(suppliers.unpaidDirect, 50);
});

test('money panel: overdue chips are hidden, not zero, when an older server does not send them', () => {
    const { customers, suppliers } = buildMoneySummary(report({ customerOverdue: undefined, supplierOverdue: undefined }));
    assert.equal(customers.overdue, null);
    assert.equal(suppliers.overdue, null);
});

test('contract value counts running construction contracts only, never property-development values', () => {
    const stats = activeProjectStats([
        summary({ contractValue: 1000000 }),
        summary({ projectId: 'p2', businessModel: 'civil_works_contract', contractValue: 500000 }),
        summary({ projectId: 'p3', businessModel: 'property_development', contractValue: 0, projectedSalesValue: 90000000 }),
        summary({ projectId: 'p4', status: 'completed', contractValue: 700000 }),
    ]);
    assert.equal(stats.activeCount, 3);
    assert.equal(stats.constructionContractValue, 1500000);
    assert.equal(stats.hasPropertyDevelopment, true);
});

test('needs attention: overdue dues come first, then budget, late and stale projects', () => {
    const today = new Date('2026-12-19T00:00:00');
    const items = buildAttentionItems({
        dashboard: report({ customerOverdue: { amount: 200, count: 2 }, supplierOverdue: { amount: 50, count: 1 } }),
        summaries: [summary({ projectBudget: 100, expenses: 150, expectedEndDate: '2026-12-01' })],
        progress: [{ projectId: 'p1', projectName: 'Villa', status: 'in_progress', expectedEndDate: null, currentStageName: null, progressPercent: null, latestProgressDate: '2026-10-01' }],
        today,
        formatAmount: formatCompactINR,
    });
    assert.deepEqual(items.map((i) => i.key), ['customer-overdue', 'supplier-overdue', 'over-budget', 'past-end', 'stale-progress']);
    assert.equal(items[0].lead, '2 customer invoices');
    assert.equal(items[1].lead, '1 supplier bill');
});

test('needs attention: nothing overdue and nothing flagged gives an empty list', () => {
    const items = buildAttentionItems({
        dashboard: report({ customerOverdue: { amount: 0, count: 0 }, supplierOverdue: { amount: 0, count: 0 } }),
        summaries: [summary()], progress: [], today: new Date('2026-12-19T00:00:00'), formatAmount: formatCompactINR,
    });
    assert.deepEqual(items, []);
});

test('who owes you most: top three by net amount plus an "other customers" remainder that adds up to the headline', () => {
    const rows = [
        { customerId: 'a', customerName: 'A', outstanding: 900, invoices: 2, dueInvoices: 1, netOutstanding: 800 },
        { customerId: 'b', customerName: 'B', outstanding: 500, invoices: 1, dueInvoices: 0, netOutstanding: 500 },
        { customerId: 'c', customerName: 'C', outstanding: 300, invoices: 1, dueInvoices: 0, netOutstanding: 300 },
        { customerId: 'd', customerName: 'D', outstanding: 200, invoices: 1, dueInvoices: 0, netOutstanding: 200 },
        { customerId: 'e', customerName: 'E', outstanding: 100, invoices: 1, dueInvoices: 0, netOutstanding: 0 },
    ];
    const { top, otherAmount } = topCustomersOwing(rows, 2000, 3);
    assert.deepEqual(top.map((r) => r.name), ['A', 'B', 'C']);
    assert.equal(top.reduce((s, r) => s + r.amount, 0) + otherAmount, 2000);
    assert.equal(otherAmount, 400);
});

test('money panel: unapplied advances are carried beside overdue, never subtracted from it', () => {
    const { customers } = buildMoneySummary(report({ customerOverdue: { amount: 700, count: 2 }, totalUnappliedAdvances: 400 }));
    assert.deepEqual(customers.overdue, { amount: 700, count: 2 });
    assert.equal(customers.unappliedAdvances, 400);
});

test('needs attention: overdue flat instalments are their own item, apart from customer invoices', () => {
    const items = buildAttentionItems({
        dashboard: report({ customerOverdue: { amount: 200, count: 1 }, supplierOverdue: { amount: 0, count: 0 } }),
        summaries: [summary()], progress: [], today: new Date('2026-12-19T00:00:00'), formatAmount: formatCompactINR,
        flatOverdue: { amount: 140, count: 2 },
    });
    assert.deepEqual(items.map((i) => i.key), ['customer-overdue', 'flat-overdue']);
    assert.equal(items[0].lead, '1 customer invoice');
    assert.equal(items[1].lead, '2 flat instalments');
    assert.equal(items[1].target, 'bookings');
    assert.equal(buildAttentionItems({ dashboard: report(), summaries: [], progress: [], today: new Date(), formatAmount: formatCompactINR, flatOverdue: { amount: 0, count: 0 } }).some((i) => i.key === 'flat-overdue'), false);
});

test('project status counts use each project\'s own status and the total is every project', () => {
    const counts = projectStatusCounts([
        { status: 'in_progress' }, { status: 'in_progress' }, { status: 'planned' },
        { status: 'completed' }, { status: 'on_hold' }, { status: 'cancelled' },
    ]);
    assert.deepEqual(counts, { total: 6, active: 2, planned: 1, completed: 1, onHold: 1, cancelled: 1 });
    assert.equal(counts.active + counts.planned + counts.completed + counts.onHold + counts.cancelled, counts.total);
    assert.equal(projectStatusCounts(undefined).total, 0);
});

test('pending reconciliation: no footer when the table adds up, a full sentence when advances explain the gap', () => {
    const customers = buildMoneySummary(report({ totalOutstanding: 600, netOutstanding: 500 })).customers; // pending 500, advances set off 100
    assert.equal(reconcilePending(500, customers), null);
    assert.deepEqual(reconcilePending(600, customers), { projectsTotal: 600, advancesSetOff: 100, headline: 500, explained: true });
    const other = reconcilePending(650, customers);
    assert.equal(other?.explained, false);
    assert.equal(other?.projectsTotal, 650);
});

test('a project that just started is not flagged for missing site updates', () => {
    const today = new Date('2027-01-31T00:00:00');
    const progress = (lastActivityDate: string) => ({ status: 'in_progress', latestProgressDate: null, lastActivityDate });
    assert.equal(isStaleProgress(progress('2027-01-30'), today), false);
    assert.equal(isStaleProgress(progress('2026-12-20'), today), true);
});
