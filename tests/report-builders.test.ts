import assert from 'node:assert/strict';
import test from 'node:test';
import { strFromU8, unzipSync } from '../server/node_modules/fflate/esm/browser.js';

import { buildReportExcel } from '../server/src/reportExcel.ts';
import { customerReport, dayBook, monthSummary, projectProfit, supplierStatement, toCollect, toPay, type ReportSource } from '../server/src/reportBuilders.ts';
import { buildCompanyFinancialReport, buildCompanyResultFromSource } from '../server/src/routeHelpers.ts';
import type { Report } from '../server/src/shared/report.ts';

const today = '2027-01-31';
const january = { from: '2027-01-01', to: '2027-01-31' };
const all = { from: null, to: null };

const source: ReportSource = {
    projects: [
        { id: 'p1', name: 'Villa', contract_amount: 1000000, budget_amount: 50000, business_model: 'contract_construction' },
        { id: 'p2', name: 'Towers', contract_amount: null, projected_sales_value: 9000000, business_model: 'property_development' },
    ],
    customers: [{ id: 'c1', name: 'Ramesh' }, { id: 'c2', name: 'Suresh' }],
    invoices: [
        { id: 'i1', invoice_number: 'INV/1', project_id: 'p1', customer_id: 'c1', status: 'Issued', grand_total: 118000, tax_amount: 18000, invoice_date: '2027-01-05', due_date: '2027-01-20' }, // 11 days late
        { id: 'i2', invoice_number: 'INV/2', project_id: 'p1', customer_id: 'c1', status: 'Issued', grand_total: 50000, tax_amount: 0, invoice_date: '2026-11-01', due_date: '2026-11-20' }, // 72 days late
        { id: 'i3', invoice_number: 'INV/3', project_id: 'p2', customer_id: 'c2', status: 'Issued', grand_total: 20000, tax_amount: 0, invoice_date: '2027-01-10', due_date: '2027-01-31' }, // due today
        { id: 'i4', project_id: 'p1', customer_id: 'c1', status: 'Draft', grand_total: 999, tax_amount: 0, invoice_date: '2027-01-10' },
        { id: 'i5', project_id: 'p1', customer_id: 'c1', status: 'Cancelled', grand_total: 999, tax_amount: 0, invoice_date: '2027-01-10' },
        { id: 'i6', project_id: 'deleted', customer_id: 'c1', status: 'Issued', grand_total: 7777, tax_amount: 0, invoice_date: '2027-01-10' },
    ],
    receipts: [
        { id: 'r1', receipt_number: 'R1', project_id: 'p1', customer_id: 'c1', amount: 60000, received_date: '2027-01-06', payment_method: 'upi' },
        { id: 'r2', receipt_number: 'R2', project_id: 'p1', customer_id: 'c1', amount: 5000, received_date: '2027-01-07', payment_method: 'cash', voided_at: '2027-01-08' },
        { id: 'r3', receipt_number: 'R3', project_id: null, customer_id: 'c2', amount: 30000, received_date: '2026-12-15', payment_method: 'cash' },
    ],
    allocations: [{ id: 'a1', invoice_id: 'i1', receipt_id: 'r1', allocated_amount: 50000 }, { id: 'a2', invoice_id: 'i2', receipt_id: 'r2', allocated_amount: 5000 }],
    investors: [{ id: 'v1', project_id: 'p2', project_investor_id: 'n1', amount: 100000, contribution_date: '2027-01-12' }],
    investorNames: new Map([['n1', 'Mahesh']]),
    expenses: [
        { id: 'e1', project_id: 'p1', party_id: 's1', supplier_name: 'Sri Steel', supplier_bill_number: '77', category: 'Materials', expense_type: 'supplier_bill', status: 'partially_paid', bill_amount: 40000, bill_date: '2027-01-08', due_date: '2027-01-15' },
        { id: 'e2', project_id: 'p1', supplier_name: null, description: 'Auto', category: 'Transport', expense_type: 'direct', status: 'paid', bill_amount: 2000, bill_date: '2027-01-09' },
        { id: 'e3', project_id: 'p2', supplier_name: null, description: 'Diesel', category: 'Fuel', expense_type: 'direct', status: 'unpaid', bill_amount: 3000, bill_date: '2027-01-09' },
        { id: 'e4', project_id: 'p1', party_id: 's1', supplier_name: 'Sri Steel', category: 'Materials', expense_type: 'supplier_bill', status: 'void', bill_amount: 90000, bill_date: '2027-01-09' },
    ],
    expensePayments: [
        { id: 'm1', project_expense_id: 'e1', amount: 15000, payment_date: '2027-01-10', payment_method: 'bank_transfer' },
        { id: 'm2', project_expense_id: 'e1', amount: 1000, payment_date: '2027-01-11', payment_method: 'cash', voided_at: '2027-01-12' },
        { id: 'm3', project_expense_id: 'e4', amount: 500, payment_date: '2027-01-11', payment_method: 'cash' },
    ],
    companyExpenses: [
        { id: 'o1', amount: 10000, status: 'paid', category: 'Rent', expense_date: '2027-01-01', paid_date: '2027-01-02', payment_method: 'upi' },
        { id: 'o2', amount: 4000, status: 'unpaid', category: 'Internet', expense_date: '2027-01-20' },
        { id: 'o3', amount: 8000, status: 'void', category: 'Rent', expense_date: '2027-01-01' },
    ],
};
const figure = (report: Report, name: string) => report.figures.find((one) => one.name === name)?.value;
const totalsMatch = (report: Report) => {
    for (const table of report.tables) {
        for (const [i, column] of table.columns.entries()) {
            const total = table.total?.[i];
            if (column.kind !== 'money' || typeof total !== 'number') continue;
            assert.equal(Math.round(table.rows.reduce((sum, row) => sum + Number(row.cells[i] ?? 0), 0) * 100), Math.round(total * 100), `${report.title}, ${table.title}, ${column.name}`);
        }
    }
};
const dashboard = buildCompanyFinancialReport(source as any, null, today);

test('to collect: the same totals as the dashboard, by how late each invoice is, with only the own advance taken off', () => {
    const report = toCollect(source, null, today);
    assert.equal(figure(report, 'To collect'), dashboard.netOutstanding);
    assert.equal(figure(report, 'Late'), dashboard.customerOverdue.amount);
    // Ramesh: 68,000 eleven days late, 50,000 over 60 days (the cancelled payment does not count), 10,000 in advance
    assert.deepEqual(report.tables[0].rows[0].cells, ['Ramesh', 0, 68000, 0, 50000, 10000, 108000]);
    assert.deepEqual(report.tables[0].rows[1].cells, ['Suresh', 20000, 0, 0, 0, 20000, 0]);
    totalsMatch(report);
});

test('to pay: supplier bills less their payments, the same as the dashboard, and the other unpaid costs apart', () => {
    const report = toPay(source, null, today);
    assert.equal(figure(report, 'To suppliers'), dashboard.supplierOutstanding);
    assert.equal(figure(report, 'Late'), dashboard.supplierOverdue.amount);
    assert.deepEqual(report.tables[0].rows[0].cells, ['Sri Steel', 0, 25000, 0, 0, 25000]);
    assert.equal(figure(report, 'Other unpaid'), 7000);
    totalsMatch(report);
});

test('day book: only money that moved, without cancelled payments or payments on a cancelled bill', () => {
    const report = dayBook(source, january, null);
    assert.equal(figure(report, 'From customers'), 60000);
    assert.equal(figure(report, 'From investors'), 100000);
    assert.equal(figure(report, 'Paid out'), 27000); // 15,000 + 2,000 + 10,000
    assert.equal(report.tables[1].rows.length, 5);
    assert.equal(report.tables[1].rows.some((row) => row.cells[1] === 'Mahesh'), true);
    totalsMatch(report);
    const result = buildCompanyResultFromSource(source as any, new Date(january.from), new Date(january.to));
    assert.equal(60000 - 27000, result.companyNetCashFlowAfterOverhead);
});

test('the day book of one project has no office expenses and no other project', () => {
    const report = dayBook(source, all, 'p1');
    assert.equal(figure(report, 'From customers'), 60000);
    assert.equal(figure(report, 'Paid out'), 17000);
});

test('month summary: profit without GST and after office expenses, the same as the company result', () => {
    const report = monthSummary(source, january, today);
    const result = buildCompanyResultFromSource(source as any, new Date(january.from), new Date(january.to));
    assert.equal(figure(report, 'Received'), 60000);
    assert.equal(figure(report, 'Profit'), result.profitAfterOverhead); // 1,00,000 + 20,000 - 45,000 - 14,000
    assert.equal(figure(report, 'Profit'), 61000);
    totalsMatch(report);
});

test('project profit: all dates, one project, and the cost by type adds up', () => {
    const list = projectProfit(source, all, null);
    assert.deepEqual(list.tables[0].rows.find((row) => row.cells[0] === 'Villa')!.cells, ['Villa', 1000000, 150000, 60000, 42000, 84, 108000]);
    totalsMatch(list);
    const one = projectProfit(source, all, 'p1');
    assert.equal(figure(one, 'Left to receive'), 940000);
    assert.equal(figure(one, 'Paid out'), 17000);
    assert.equal(figure(one, 'Budget used'), 84);
    totalsMatch(one);
});

test('a supplier statement starts with what was left before, and ends with what is left', () => {
    const report = supplierStatement(source, { id: 's1', name: 'Sri Steel' }, { from: '2027-01-09', to: null });
    assert.deepEqual(report.tables[0].rows.map((row) => row.cells[5]), [40000, 25000]);
    assert.equal(figure(report, 'Left to pay'), 25000);
});

test('a customer statement keeps the running balance and leaves cancelled payments out', () => {
    const report = customerReport({
        customer: { name: 'Ramesh' }, period: all, summary: { openingBalance: 0, totalInvoiced: 100, totalPayments: 130, closingBalance: -30 },
        entries: [{ type: 'invoice', id: 'i', date: '2027-01-01', reference: 'INV/1', description: 'Invoice · Villa', debit: 100, credit: 0 }, { type: 'receipt', id: 'r', date: '2027-01-02', reference: 'R1', description: 'Receipt · Villa · cash', debit: 0, credit: 130 }, { type: 'receipt', id: 'x', date: '2027-01-02', debit: 0, credit: 0, voided: true }],
    });
    assert.deepEqual(report.tables[0].rows.map((row) => row.cells), [['2027-01-01', 'Invoice INV/1', 'Villa', 100, null, 100], ['2027-01-02', 'Payment R1', 'Villa', null, 130, -30]]);
    assert.equal(figure(report, 'Advance'), 30);
});

test('the Excel file has real numbers and dates, and a name can never be a formula', () => {
    const report = dayBook({ ...source, customers: [{ id: 'c1', name: '=1+1 & <b>' }] }, january, null);
    const files = unzipSync(buildReportExcel(report, 'Fix Homes'));
    const sheet = strFromU8(files['xl/worksheets/sheet1.xml']);
    assert.match(sheet, /t="inlineStr"><is><t xml:space="preserve">=1\+1 &amp; &lt;b&gt;/);
    assert.doesNotMatch(sheet, /<f>/);
    assert.match(sheet, /<v>46393<\/v>/); // 6 January 2027
    assert.match(sheet, /<v>60000<\/v>/);
});
