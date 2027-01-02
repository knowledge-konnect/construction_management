import { addDays, bookingDetails, bookingSchedules, dashboardToday, isPaidSchedule, summarizeFlatSales } from './dashboardInsights.js';
import { invoiceRevenue, isIssuedInvoice } from './companyOverhead.js';
import { claimedGst, expenseAmounts, expenseKind, isActiveExpense, sumActivePaymentsByExpense } from './projects/expenseMath.js';
import { buildCompanyFinancialReport, buildCompanyResultFromSource, summarizeReceivables, toMoney } from './routeHelpers.js';
import { gstStateName } from './shared/constants.js';
import type { Report, ReportCell, ReportColumn, ReportRow } from './shared/report.js';

// The rows behind each report. Pure functions on the same source as the dashboard, with the same rules (BUSINESS_RULES.md, 13).

type Row = Record<string, any>;
export type ReportSource = { projects: Row[]; invoices: Row[]; expenses: Row[]; receipts: Row[]; allocations: Row[]; investors: Row[]; customers: Row[]; expensePayments: Row[]; companyExpenses: Row[] | null; investorNames?: Map<string, string>; supplierGstins?: Map<string, string> };
export type Period = { from: string | null; to: string | null };

const round = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const sum = <T>(rows: T[], of: (row: T) => number) => round(rows.reduce((total, row) => total + of(row), 0));
const dayOf = (...values: unknown[]) => String(values.find(Boolean) ?? '').slice(0, 10);
const inside = ({ from, to }: Period, day: string) => day !== '' && !(from && day < from) && !(to && day > to);
const column = (name: string, kind: ReportColumn['kind'], phone?: ReportColumn['phone']): ReportColumn => ({ name, kind, ...(phone && { phone }) });
const METHODS: Record<string, string> = { cash: 'Cash', upi: 'UPI', bank_transfer: 'Bank transfer', cheque: 'Cheque', other: 'Other' };
const methodOf = (value: unknown) => METHODS[String(value ?? '')] ?? (value ? String(value) : 'Not noted');
const nameMap = (rows: Row[]) => new Map(rows.map((row) => [String(row.id), String(row.name ?? '')]));
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** The same scope as the dashboard: one project, or every project that is not deleted and what belongs to none. */
function scopeOf(source: ReportSource, projectId: string | null) {
    const ids = new Set(source.projects.map((row) => String(row.id)));
    return (row: Row) => (projectId ? row.project_id === projectId : !row.project_id || ids.has(String(row.project_id)));
}

const scopeName = (source: ReportSource, projectId: string | null) => (projectId ? String(source.projects.find((row) => row.id === projectId)?.name ?? 'Project') : 'All projects');

// ── Day book ────────────────────────────────────────────────────────────────────

type Entry = { day: string; who: string; what: string; method: string; projectId: string | null; in: number; out: number; from: 'customer' | 'investor' | 'cost' | 'office'; to?: ReportRow['to'] };

/** Money that really moved: payments received, investor money, supplier payments, direct expenses marked paid and office expenses paid. */
export function moneyEntries(source: ReportSource, projectId: string | null): Entry[] {
    const inScope = scopeOf(source, projectId);
    const customers = nameMap(source.customers);
    const expenses = new Map(source.expenses.filter(inScope).filter(isActiveExpense).map((row) => [String(row.id), row]));
    const entries: Entry[] = [];
    for (const row of source.receipts) {
        if (row.voided_at || !inScope(row)) continue;
        entries.push({ day: dayOf(row.received_date, row.created_at), who: customers.get(String(row.customer_id)) || 'Customer', what: row.receipt_number ?? 'Payment', method: methodOf(row.payment_method), projectId: row.project_id ?? null, in: toMoney(row.amount), out: 0, from: 'customer', to: { kind: 'receipt', id: String(row.id) } });
    }
    for (const row of source.investors) {
        if (!inScope(row)) continue;
        entries.push({ day: dayOf(row.contribution_date, row.created_at), who: source.investorNames?.get(String(row.project_investor_id)) || 'Investor', what: 'Investor money', method: 'Not noted', projectId: row.project_id ?? null, in: toMoney(row.amount), out: 0, from: 'investor' });
    }
    for (const row of source.expensePayments) {
        const bill = expenses.get(String(row.project_expense_id));
        if (row.voided_at || !bill || expenseKind(bill) !== 'supplier_bill') continue;
        entries.push({ day: dayOf(row.payment_date, row.created_at), who: bill.supplier_name || 'Supplier', what: bill.category || 'Supplier bill', method: methodOf(row.payment_method), projectId: bill.project_id ?? null, in: 0, out: toMoney(row.amount), from: 'cost', to: { kind: 'expense', id: String(bill.id) } });
    }
    for (const row of expenses.values()) {
        if (expenseKind(row) !== 'direct' || row.status !== 'paid') continue;
        entries.push({ day: dayOf(row.bill_date, row.created_at), who: row.supplier_name || row.description || row.category || 'Expense', what: row.category || 'Expense', method: 'Not noted', projectId: row.project_id ?? null, in: 0, out: toMoney(row.bill_amount), from: 'cost', to: { kind: 'expense', id: String(row.id) } });
    }
    for (const row of projectId ? [] : source.companyExpenses ?? []) {
        if (row.status !== 'paid') continue;
        entries.push({ day: dayOf(row.paid_date, row.expense_date), who: row.vendor_name || row.description || row.category || 'Office', what: row.category || 'Office expense', method: methodOf(row.payment_method), projectId: null, in: 0, out: toMoney(row.amount), from: 'office', to: { kind: 'office', id: String(row.id) } });
    }
    return entries.filter((one) => one.day !== '');
}

export function dayBook(source: ReportSource, period: Period, projectId: string | null): Report {
    const projects = nameMap(source.projects);
    const entries = moneyEntries(source, projectId).filter((one) => inside(period, one.day)).sort((a, b) => b.day.localeCompare(a.day) || a.who.localeCompare(b.who));
    const received = sum(entries.filter((one) => one.from === 'customer'), (one) => one.in);
    const invested = sum(entries.filter((one) => one.from === 'investor'), (one) => one.in);
    const out = sum(entries, (one) => one.out);
    const methods = [...new Set(entries.map((one) => one.method))].map((method) => {
        const mine = entries.filter((one) => one.method === method);
        return { method, in: sum(mine, (one) => one.in), out: sum(mine, (one) => one.out) };
    }).sort((a, b) => b.in + b.out - (a.in + a.out));
    const left = round(received + invested - out);
    return {
        id: 'daybook', title: 'Day book', scope: scopeName(source, projectId), ...period,
        figures: [
            { name: 'From customers', value: received },
            ...(invested ? [{ name: 'From investors', value: invested }] : []),
            { name: 'Paid out', value: out },
            { name: left < 0 ? 'More went out' : 'Left', value: Math.abs(left), tone: left < 0 ? 'late' : 'good' },
        ],
        tables: [
            {
                title: 'Cash, UPI and bank', empty: 'No money in or out in these dates.',
                columns: [column('Paid by', 'text', 'title'), column('In', 'money', 'note'), column('Out', 'money', 'note'), column('Left', 'money', 'main')],
                rows: methods.map((one) => ({ cells: [one.method, one.in, one.out, round(one.in - one.out)] })),
                total: ['Total', round(received + invested), out, left],
            },
            {
                title: 'Every entry', empty: 'No money in or out in these dates.',
                columns: [column('Date', 'date', 'note'), column('Name', 'text', 'title'), column('For', 'text', 'note'), column('Paid by', 'text'), column('Project', 'text', 'note'), column('In', 'money', 'main'), column('Out', 'money', 'main')],
                rows: entries.map((one) => ({ cells: [one.day, one.who, one.what, one.method, one.projectId ? projects.get(one.projectId) ?? '' : one.from === 'office' ? 'Office' : 'No project', one.in || null, one.out || null], ...(one.to && { to: one.to }) })),
                total: ['Total', '', '', '', '', round(received + invested), out],
            },
        ],
        notes: ['Only money that moved is here. Unpaid bills are in the To pay report.'],
    };
}

// ── To collect and to pay ───────────────────────────────────────────────────────

const AGES = ['Not late', '1 to 30 days', '31 to 60 days', 'Over 60 days'];
/** 0 not late, then by how many days it is late. Due today, or without a date, is not late. */
const ageOf = (due: string, today: string) => {
    const late = due ? daysBetween(due, today) : 0;
    return late <= 0 ? 0 : late <= 30 ? 1 : late <= 60 ? 2 : 3;
};
type Open = { key: string; name: string; due: string; left: number };

function byPerson(open: Open[], today: string) {
    const people = new Map<string, { key: string; name: string; ages: number[]; left: number }>();
    for (const one of open) {
        const person = people.get(one.key) ?? { key: one.key, name: one.name, ages: [0, 0, 0, 0], left: 0 };
        person.ages[ageOf(one.due, today)] += one.left;
        person.left += one.left;
        people.set(one.key, person);
    }
    return [...people.values()].map((one) => ({ ...one, ages: one.ages.map(round), left: round(one.left) }));
}

const lateDays = (due: string, today: string) => (due ? Math.max(0, daysBetween(due, today)) || null : null);
const byDue = (a: { due: string }, b: { due: string }) => (a.due || '9999').localeCompare(b.due || '9999');

export function toCollect(source: ReportSource, projectId: string | null, today = dashboardToday()): Report {
    const inScope = scopeOf(source, projectId);
    const names = nameMap(source.customers);
    const projects = nameMap(source.projects);
    const invoices = source.invoices.filter(inScope).filter(isIssuedInvoice);
    const receivables = summarizeReceivables({ invoices, scopeReceipts: source.receipts.filter(inScope), allReceipts: source.receipts, allocations: source.allocations });
    const valid = new Set(source.receipts.filter((row) => !row.voided_at).map((row) => String(row.id)));
    const applied = new Map<string, number>();
    for (const row of source.allocations) if (valid.has(String(row.receipt_id))) applied.set(String(row.invoice_id), (applied.get(String(row.invoice_id)) ?? 0) + toMoney(row.allocated_amount));
    const open = invoices
        .map((row) => ({ row, key: String(row.customer_id ?? ''), name: names.get(String(row.customer_id)) || 'Unknown customer', due: dayOf(row.due_date), left: round(Math.max(0, toMoney(row.grand_total) - (applied.get(String(row.id)) ?? 0))) }))
        .filter((one) => one.left > 0)
        .sort(byDue);
    const people = byPerson(open, today)
        .map((one) => {
            const advance = round(Math.min(one.left, one.key ? receivables.unappliedByCustomer.get(one.key) ?? 0 : 0));
            return { ...one, advance, net: round(one.left - advance) };
        })
        .sort((a, b) => b.net - a.net || a.name.localeCompare(b.name));
    const late = sum(people, (one) => one.ages[1] + one.ages[2] + one.ages[3]);
    const advance = sum(people, (one) => one.advance);
    return {
        id: 'collect', title: 'To collect', scope: scopeName(source, projectId), from: null, to: today,
        figures: [
            { name: 'To collect', value: receivables.netOutstanding },
            { name: 'Late', value: late, tone: late > 0 ? 'late' : 'good' },
            ...(advance ? [{ name: 'Advances taken off', value: advance }] : []),
        ],
        tables: [
            {
                title: 'By customer', empty: 'Nobody has to pay you now.',
                columns: [column('Customer', 'text', 'title'), ...AGES.map((name) => column(name, 'money', 'note')), column('Advance', 'money', 'note'), column('To collect', 'money', 'main')],
                rows: people.map((one) => ({ cells: [one.name, ...one.ages, one.advance, one.net], ...(one.key && { to: { kind: 'customer' as const, id: one.key } }), ...(one.ages[1] + one.ages[2] + one.ages[3] > 0 && { late: true }) })),
                total: ['Total', ...AGES.map((_, i) => sum(people, (one) => one.ages[i])), advance, sum(people, (one) => one.net)],
            },
            {
                title: 'Unpaid invoices', empty: 'Every invoice is paid.',
                columns: [column('Customer', 'text', 'title'), column('Invoice', 'text', 'note'), column('Project', 'text', 'note'), column('Pay before', 'date', 'note'), column('Days late', 'number', 'note'), column('Left to pay', 'money', 'main')],
                rows: open.map((one) => ({ cells: [one.name, one.row.invoice_number ?? '', one.row.project_id ? projects.get(String(one.row.project_id)) ?? '' : '', one.due || null, lateDays(one.due, today), one.left], to: { kind: 'invoice', id: String(one.row.id) }, ...(ageOf(one.due, today) > 0 && { late: true }) })),
                total: ['Total', '', '', null, null, sum(open, (one) => one.left)],
            },
        ],
        notes: advance ? ['Money a customer paid in advance is taken off their own invoices, never off another customer\'s.'] : [],
    };
}

export function toPay(source: ReportSource, projectId: string | null, today = dashboardToday()): Report {
    const inScope = scopeOf(source, projectId);
    const projects = nameMap(source.projects);
    const paid = sumActivePaymentsByExpense(source.expensePayments);
    const unpaid = source.expenses.filter(inScope).map((row) => ({ row, ...expenseAmounts(row, paid) })).filter((one) => one.outstanding > 0);
    const bills = unpaid
        .filter((one) => one.kind === 'supplier_bill')
        .map(({ row, outstanding }) => ({ row, key: String(row.party_id ?? `name ${row.supplier_name ?? ''}`), name: row.supplier_name || 'Supplier', due: dayOf(row.due_date), left: round(outstanding) }))
        .sort(byDue);
    const partyOf = new Map(bills.filter((one) => one.row.party_id).map((one) => [one.key, String(one.row.party_id)]));
    const people = byPerson(bills, today).sort((a, b) => b.left - a.left || a.name.localeCompare(b.name));
    const late = sum(people, (one) => one.ages[1] + one.ages[2] + one.ages[3]);
    const others = [
        ...unpaid.filter((one) => one.kind === 'direct').map(({ row, outstanding }) => ({ name: row.supplier_name || row.description || row.category || 'Expense', what: row.category ?? '', where: projects.get(String(row.project_id)) ?? '', day: dayOf(row.bill_date, row.created_at), left: round(outstanding), to: { kind: 'expense' as const, id: String(row.id) } })),
        ...(projectId ? [] : source.companyExpenses ?? []).filter((row) => row.status === 'unpaid').map((row) => ({ name: row.vendor_name || row.description || row.category || 'Office', what: row.category ?? '', where: 'Office', day: dayOf(row.expense_date), left: round(toMoney(row.amount)), to: { kind: 'office' as const, id: String(row.id) } })),
    ].sort((a, b) => a.day.localeCompare(b.day));
    return {
        id: 'pay', title: 'To pay', scope: scopeName(source, projectId), from: null, to: today,
        figures: [
            { name: 'To suppliers', value: sum(bills, (one) => one.left) },
            { name: 'Late', value: late, tone: late > 0 ? 'late' : 'good' },
            ...(others.length ? [{ name: 'Other unpaid', value: sum(others, (one) => one.left) }] : []),
        ],
        tables: [
            {
                title: 'By supplier', empty: 'You do not have to pay any supplier now.',
                columns: [column('Supplier', 'text', 'title'), ...AGES.map((name) => column(name, 'money', 'note')), column('To pay', 'money', 'main')],
                rows: people.map((one) => ({ cells: [one.name, ...one.ages, one.left], ...(partyOf.has(one.key) && { to: { kind: 'supplier' as const, id: partyOf.get(one.key)! } }), ...(one.ages[1] + one.ages[2] + one.ages[3] > 0 && { late: true }) })),
                total: ['Total', ...AGES.map((_, i) => sum(people, (one) => one.ages[i])), sum(people, (one) => one.left)],
            },
            {
                title: 'Unpaid bills', empty: 'Every bill is paid.',
                columns: [column('Supplier', 'text', 'title'), column('Bill', 'text', 'note'), column('Project', 'text', 'note'), column('Pay before', 'date', 'note'), column('Days late', 'number', 'note'), column('Left to pay', 'money', 'main')],
                rows: bills.map((one) => ({ cells: [one.name, one.row.supplier_bill_number ?? '', projects.get(String(one.row.project_id)) ?? '', one.due || null, lateDays(one.due, today), one.left], to: { kind: 'expense', id: String(one.row.id) }, ...(ageOf(one.due, today) > 0 && { late: true }) })),
                total: ['Total', '', '', null, null, sum(bills, (one) => one.left)],
            },
            ...(others.length ? [{
                title: 'Other unpaid expenses', empty: '',
                columns: [column('Name', 'text', 'title'), column('For', 'text', 'note'), column('Project', 'text', 'note'), column('Date', 'date', 'note'), column('Left to pay', 'money', 'main')],
                rows: others.map((one): ReportRow => ({ cells: [one.name, one.what, one.where, one.day || null, one.left], to: one.to })),
                total: ['Total', '', '', null, sum(others, (one) => one.left)] as ReportCell[],
            }] : []),
        ],
        notes: [],
    };
}

// ── Project profit and month summary ────────────────────────────────────────────

/** What a bill costs the company: the bill without the GST that is claimed back. */
const costOf = (row: Row) => toMoney(row.bill_amount) - claimedGst(row);

/** One project in the period: billed without GST, received, cost, and the profit, which is billed less cost. The budget is compared with the whole bills. */
function projectNumbers(source: ReportSource, period: Period) {
    const all = !period.from && !period.to;
    return source.projects.map((project) => {
        const mine = (row: Row) => row.project_id === project.id;
        const invoices = source.invoices.filter((row) => mine(row) && isIssuedInvoice(row) && (all || inside(period, dayOf(row.invoice_date, row.created_at))));
        const receipts = source.receipts.filter((row) => mine(row) && !row.voided_at && (all || inside(period, dayOf(row.received_date, row.created_at))));
        const costs = source.expenses.filter((row) => mine(row) && isActiveExpense(row) && (all || inside(period, dayOf(row.bill_date, row.created_at))));
        const billed = sum(invoices, invoiceRevenue);
        const cost = sum(costs, costOf);
        const received = sum(receipts, (row) => toMoney(row.amount));
        const value = toMoney(project.contract_amount) || toMoney(project.projected_sales_value);
        const budget = toMoney(project.budget_amount);
        return { project, costs, billed, received, cost, profit: round(billed - cost), value, budget, used: budget > 0 ? Math.round((sum(costs, (row) => toMoney(row.bill_amount)) / budget) * 100) : null };
    });
}

const costNote = 'Profit here is the work billed without GST, less every bill and expense. GST that you claim back on a bill is not counted as a cost. Work that is done but not billed yet is not in it.';

export function projectProfit(source: ReportSource, period: Period, projectId: string | null): Report {
    const list = projectNumbers(source, period);
    const one = projectId ? list.find(({ project }) => project.id === projectId) : undefined;
    const sellsFlats = (one ? [one] : list).some(({ project }) => project.business_model === 'property_development');
    const notes = [costNote, ...(sellsFlats ? ['The price of a flat counts as billed only when you make an invoice for it.'] : [])];
    const all = !period.from && !period.to;
    if (one) {
        const entries = moneyEntries(source, projectId).filter((entry) => all || inside(period, entry.day));
        const out = sum(entries, (entry) => entry.out);
        const group = (of: (row: Row) => string) => [...new Set(one.costs.map(of))]
            .map((name) => {
                const rows = one.costs.filter((row) => of(row) === name);
                return { name, many: rows.length, amount: sum(rows, costOf) };
            })
            .sort((a, b) => b.amount - a.amount);
        const costTable = (title: string, first: string, rows: ReturnType<typeof group>) => ({
            title, empty: 'No costs in these dates.',
            columns: [column(first, 'text', 'title'), column('Bills', 'number', 'note'), column('Part of the cost', 'percent', 'note'), column('Amount', 'money', 'main')],
            rows: rows.map((row) => ({ cells: [row.name, row.many, one.cost ? Math.round((row.amount / one.cost) * 100) : 0, row.amount] })),
            total: ['Total', sum(rows, (row) => row.many), null, one.cost] as ReportCell[],
        });
        return {
            id: 'projects', title: 'Project profit', scope: String(one.project.name ?? 'Project'), ...period,
            figures: [
                { name: one.profit < 0 ? 'Loss so far' : 'Profit so far', value: Math.abs(one.profit), tone: one.profit < 0 ? 'late' : 'good' },
                ...(one.value ? [{ name: one.project.contract_amount ? 'Contract' : 'Expected sales', value: one.value }] : []),
                { name: 'Billed without GST', value: one.billed },
                { name: 'Received', value: one.received },
                ...(all && one.value ? [{ name: 'Left to receive', value: round(Math.max(0, one.value - one.received)) }] : []),
                { name: 'Cost', value: one.cost },
                { name: 'Paid out', value: out },
                ...(all && one.used !== null ? [{ name: 'Budget used', value: one.used, kind: 'percent' as const, ...(one.used > 100 && { tone: 'late' as const }) }] : []),
            ],
            tables: [costTable('Where the money went', 'Type of cost', group((row) => row.category || 'Other')), costTable('By supplier', 'Supplier', group((row) => row.supplier_name || 'No supplier'))],
            notes,
        };
    }
    const rows = list.filter((row) => all || row.billed || row.received || row.cost).sort((a, b) => b.profit - a.profit);
    const totals = { value: sum(rows, (row) => row.value), billed: sum(rows, (row) => row.billed), received: sum(rows, (row) => row.received), cost: sum(rows, (row) => row.cost), profit: sum(rows, (row) => row.profit) };
    return {
        id: 'projects', title: 'Project profit', scope: 'All projects', ...period,
        figures: [
            { name: totals.profit < 0 ? 'Loss so far' : 'Profit so far', value: Math.abs(totals.profit), tone: totals.profit < 0 ? 'late' : 'good' },
            { name: 'Billed without GST', value: totals.billed },
            { name: 'Received', value: totals.received },
            { name: 'Cost', value: totals.cost },
        ],
        tables: [{
            title: 'Each project', empty: 'No projects in these dates.',
            columns: [column('Project', 'text', 'title'), column('Contract', 'money'), column('Billed', 'money', 'note'), column('Received', 'money', 'note'), column('Cost', 'money', 'note'), column('Budget used', 'percent', 'note'), column('Profit', 'money', 'main')],
            rows: rows.map((row) => ({ cells: [String(row.project.name ?? ''), row.value || null, row.billed, row.received, row.cost, all ? row.used : null, row.profit], to: { kind: 'project', id: String(row.project.id) }, ...(row.profit < 0 && { late: true }) })),
            total: ['Total', totals.value, totals.billed, totals.received, totals.cost, null, totals.profit],
        }],
        notes,
    };
}

export function monthSummary(source: ReportSource, period: Period, today = dashboardToday()): Report {
    const result = buildCompanyResultFromSource(source as any, period.from ? new Date(period.from) : null, period.to ? new Date(period.to) : null);
    const now = buildCompanyFinancialReport(source as any, null, today);
    const entries = moneyEntries(source, null).filter((one) => inside(period, one.day));
    const received = sum(entries.filter((one) => one.from === 'customer'), (one) => one.in);
    const invested = sum(entries.filter((one) => one.from === 'investor'), (one) => one.in);
    const out = sum(entries, (one) => one.out);
    const left = round(received + invested - out);
    const projects = projectNumbers(source, period).filter((row) => row.billed || row.received || row.cost).sort((a, b) => b.profit - a.profit);
    const office = result.companyOverhead ?? 0;
    const other = { billed: round(result.projectRevenue - sum(projects, (row) => row.billed)), received: round(received - sum(projects, (row) => row.received)) };
    const profit = result.profitAfterOverhead ?? result.projectResult;
    const weeks = weeksOf(period, entries, today);
    return {
        id: 'month', title: 'Month summary', scope: 'Whole company', ...period,
        figures: [
            { name: 'Received', value: received },
            ...(invested ? [{ name: 'From investors', value: invested }] : []),
            { name: 'Paid out', value: out },
            { name: left < 0 ? 'More went out' : 'Money left', value: Math.abs(left), tone: left < 0 ? 'late' : 'good' },
            { name: profit < 0 ? 'Loss' : 'Profit', value: Math.abs(profit), tone: profit < 0 ? 'late' : 'good' },
            { name: 'To collect today', value: now.netOutstanding },
            { name: 'To pay today', value: now.supplierOutstanding },
        ],
        tables: [
            {
                title: 'Each project', empty: 'No work billed, received or spent in these dates.',
                columns: [column('Project', 'text', 'title'), column('Billed', 'money', 'note'), column('Received', 'money', 'note'), column('Cost', 'money', 'note'), column('Profit', 'money', 'main')],
                rows: [
                    ...projects.map((row): ReportRow => ({ cells: [String(row.project.name ?? ''), row.billed, row.received, row.cost, row.profit], to: { kind: 'project', id: String(row.project.id) }, ...(row.profit < 0 && { late: true }) })),
                    ...(other.billed || other.received ? [{ cells: ['No project', other.billed, other.received, 0, other.billed] }] : []),
                    ...(office ? [{ cells: ['Office expenses', null, null, office, -office] }] : []),
                ],
                total: ['Total', result.projectRevenue, received, round(result.projectSpend - result.projectGstClaimed + office), profit],
            },
            ...(weeks.length > 1 ? [{
                title: 'Week by week', empty: '',
                columns: [column('Week', 'text', 'title'), column('In', 'money', 'note'), column('Out', 'money', 'note'), column('Left', 'money', 'main')],
                rows: weeks.map((week): ReportRow => ({ cells: [week.name, week.in, week.out, round(week.in - week.out)] })),
                total: ['Total', round(received + invested), out, left] as ReportCell[],
            }] : []),
        ],
        notes: [costNote],
    };
}

/** Weeks of seven days from the first day, only for a period of about a month, without weeks that are still to come. */
function weeksOf({ from, to }: Period, entries: Entry[], today: string) {
    if (!from || !to || daysBetween(from, to) > 31) return [];
    const weeks: { name: string; in: number; out: number }[] = [];
    for (let start = from; start <= to; start = addDays(start, 7)) {
        const end = addDays(start, 6) < to ? addDays(start, 6) : to;
        const mine = entries.filter((one) => inside({ from: start, to: end }, one.day));
        if (start > today && !mine.length) continue;
        weeks.push({ name: `${Number(start.slice(8))} to ${Number(end.slice(8))}`, in: sum(mine, (one) => one.in), out: sum(mine, (one) => one.out) });
    }
    return weeks;
}

// ── Expenses ────────────────────────────────────────────────────────────────────

/** Every bill and expense of the dates, paid or not. Whole amounts, as on the dashboard. Office expenses only for the whole company. */
export function expenseReport(source: ReportSource, period: Period, projectId: string | null): Report {
    const inScope = scopeOf(source, projectId);
    const projects = nameMap(source.projects);
    const paid = sumActivePaymentsByExpense(source.expensePayments);
    const lines = [
        ...source.expenses.filter(inScope).filter(isActiveExpense).map((row) => ({
            day: dayOf(row.bill_date, row.created_at), name: row.supplier_name || row.description || row.category || 'Expense', supplier: row.supplier_name || 'No supplier', type: row.category || 'Other',
            where: projects.get(String(row.project_id)) || 'No project', amount: toMoney(row.bill_amount), left: round(expenseAmounts(row, paid).outstanding), to: { kind: 'expense' as const, id: String(row.id) },
        })),
        ...(projectId ? [] : source.companyExpenses ?? []).filter((row) => row.status === 'paid' || row.status === 'unpaid').map((row) => ({
            day: dayOf(row.expense_date), name: row.vendor_name || row.description || row.category || 'Office', supplier: row.vendor_name || 'No supplier', type: row.category || 'Office expense',
            where: 'Office', amount: toMoney(row.amount), left: row.status === 'unpaid' ? toMoney(row.amount) : 0, to: { kind: 'office' as const, id: String(row.id) },
        })),
    ].filter((one) => (!period.from && !period.to) || inside(period, one.day)).sort((a, b) => b.day.localeCompare(a.day) || b.amount - a.amount);
    const spent = sum(lines, (one) => one.amount);
    const left = sum(lines, (one) => one.left);
    const group = (title: string, first: string, of: (one: (typeof lines)[number]) => string) => {
        const rows = [...new Set(lines.map(of))].map((name) => {
            const mine = lines.filter((one) => of(one) === name);
            return { name, many: mine.length, amount: sum(mine, (one) => one.amount) };
        }).sort((a, b) => b.amount - a.amount);
        return {
            title, empty: 'Nothing was spent in these dates.',
            columns: [column(first, 'text', 'title'), column('Bills', 'number', 'note'), column('Part of all', 'percent', 'note'), column('Amount', 'money', 'main')],
            rows: rows.map((one): ReportRow => ({ cells: [one.name, one.many, spent ? Math.round((one.amount / spent) * 100) : 0, one.amount] })),
            total: ['Total', lines.length, null, spent] as ReportCell[],
        };
    };
    return {
        id: 'expenses', title: 'Expenses', scope: scopeName(source, projectId), ...period,
        figures: [{ name: 'Spent', value: spent }, { name: 'Paid', value: round(spent - left) }, { name: 'Not paid yet', value: left, ...(left > 0 && { tone: 'late' as const }) }],
        tables: [
            group('By type', 'Type', (one) => one.type),
            group('By supplier', 'Supplier', (one) => one.supplier),
            ...(projectId ? [] : [group('By project', 'Project', (one) => one.where)]),
            {
                title: 'Every bill and expense', empty: 'Nothing was spent in these dates.',
                columns: [column('Date', 'date', 'note'), column('Name', 'text', 'title'), column('Type', 'text', 'note'), column('Project', 'text', 'note'), column('Not paid yet', 'money', 'note'), column('Amount', 'money', 'main')],
                rows: lines.map((one): ReportRow => ({ cells: [one.day, one.name, one.type, one.where, one.left, one.amount], to: one.to })),
                total: ['Total', '', '', '', left, spent],
            },
        ],
        notes: ['Bills are counted on their bill date, paid or not, with their GST. Money that was really paid is in the Day book.'],
    };
}

// ── GST for the CA ──────────────────────────────────────────────────────────────

/**
 * Issued invoices with GST and bills with GST, by invoice and bill date. Of every project, a deleted one too, because
 * its invoices still belong in the GST return. The CA decides what is really due, so this only adds up.
 */
export function gstReport(source: ReportSource, period: Period): Report {
    const all = !period.from && !period.to;
    const customers = nameMap(source.customers);
    const dated = source.invoices.map((row) => ({ row, day: dayOf(row.invoice_date, row.created_at) })).filter((one) => all || inside(period, one.day));
    const issued = dated.filter(({ row }) => isIssuedInvoice(row));
    const sales = issued.filter(({ row }) => row.is_gst_invoice || toMoney(row.tax_amount) > 0).map(({ row, day }) => {
        const tax = toMoney(row.tax_amount);
        const parts = row.tax_breakup ?? {};
        const igst = toMoney(parts.igst_amount);
        const sgst = toMoney(parts.sgst_amount);
        const before = round(toMoney(row.grand_total) - tax);
        // An old invoice has only its total tax. It is shown as CGST and SGST only when it says so.
        const split = Math.abs(round(toMoney(parts.cgst_amount) + sgst + igst) - tax) < 0.02;
        const rates: Array<{ rate: number; before: number; tax: number }> = split && Array.isArray(parts.rates) && parts.rates.length
            ? parts.rates.map((one: Row) => ({ rate: Number(one.rate), before: toMoney(one.taxable_amount), tax: toMoney(one.tax_amount) }))
            : [{ rate: before > 0 ? Math.round((tax / before) * 100) : 0, before, tax }];
        return { row, day, before, tax, cgst: split ? toMoney(parts.cgst_amount) : null, sgst: split ? sgst : null, igst: split ? igst : null, rates };
    }).sort((a, b) => a.day.localeCompare(b.day) || String(a.row.invoice_number).localeCompare(String(b.row.invoice_number)));
    const byRate = [...new Set(sales.flatMap((one) => one.rates.map((part) => part.rate)))].sort((a, b) => a - b).map((rate) => {
        const mine = sales.flatMap((one) => one.rates.filter((part) => part.rate === rate));
        return { rate, before: sum(mine, (one) => one.before), tax: sum(mine, (one) => one.tax) };
    });
    const active = source.expenses.filter(isActiveExpense).map((row) => ({ row, day: dayOf(row.bill_date, row.created_at), gst: toMoney(row.gst_amount), claimed: claimedGst(row) })).filter((one) => all || inside(period, one.day));
    const bills = active.filter((one) => one.gst > 0).sort((a, b) => a.day.localeCompare(b.day));
    const withoutGst = active.length - bills.length;
    const noGstInvoices = issued.length - sales.length;
    const cancelled = dated.filter(({ row }) => row.status === 'Cancelled' && row.invoice_number).map(({ row }) => String(row.invoice_number)).sort();
    const onSales = sum(sales, (one) => one.tax);
    const claimed = sum(bills, (one) => one.claimed);
    const due = round(onSales - claimed);
    return {
        id: 'gst', title: 'GST for your CA', scope: 'Whole company', ...period,
        figures: [
            { name: 'Sales before GST', value: sum(sales, (one) => one.before) },
            { name: 'GST on sales', value: onSales },
            { name: 'GST you claim back', value: claimed },
            { name: due < 0 ? 'More claimed than charged' : 'GST to pay', value: Math.abs(due) },
        ],
        tables: [
            {
                title: 'Sales: invoices with GST', empty: 'No GST invoices in these dates.',
                columns: [column('Date', 'date', 'note'), column('Invoice', 'text', 'note'), column('Customer', 'text', 'title'), column('GSTIN', 'text'), column('Place', 'text'), column('Before GST', 'money', 'note'), column('CGST', 'money'), column('SGST', 'money'), column('IGST', 'money'), column('GST', 'money', 'main')],
                rows: sales.map((one): ReportRow => ({ cells: [one.day, one.row.invoice_number ?? '', customers.get(String(one.row.customer_id)) || 'Customer', one.row.customer_gstin_snapshot || 'None', one.row.place_of_supply_state_code ? gstStateName(String(one.row.place_of_supply_state_code)) : '', one.before, one.cgst, one.sgst, one.igst, one.tax], to: { kind: 'invoice', id: String(one.row.id) } })),
                total: ['Total', '', '', '', '', sum(sales, (one) => one.before), sum(sales, (one) => one.cgst ?? 0), sum(sales, (one) => one.sgst ?? 0), sum(sales, (one) => one.igst ?? 0), onSales],
            },
            ...(byRate.length > 1 ? [{
                title: 'Sales by GST rate', empty: '',
                columns: [column('Rate', 'text', 'title'), column('Before GST', 'money', 'note'), column('GST', 'money', 'main')],
                rows: byRate.map((one): ReportRow => ({ cells: [`${one.rate}%`, one.before, one.tax] })),
                total: ['Total', sum(byRate, (one) => one.before), sum(byRate, (one) => one.tax)] as ReportCell[],
            }] : []),
            {
                title: 'Purchases: bills with GST', empty: 'No bills with GST in these dates. Add the GST when you save a bill.',
                columns: [column('Date', 'date', 'note'), column('Bill', 'text', 'note'), column('Supplier', 'text', 'title'), column('GSTIN', 'text'), column('Before GST', 'money', 'note'), column('Claimed back', 'money', 'note'), column('GST', 'money', 'main')],
                rows: bills.map((one): ReportRow => ({ cells: [one.day, one.row.supplier_bill_number ?? '', one.row.supplier_name || one.row.description || 'Supplier', source.supplierGstins?.get(String(one.row.party_id)) || 'None', round(toMoney(one.row.bill_amount) - one.gst), one.claimed, one.gst], to: { kind: 'expense', id: String(one.row.id) } })),
                total: ['Total', '', '', '', sum(bills, (one) => toMoney(one.row.bill_amount) - one.gst), claimed, sum(bills, (one) => one.gst)],
            },
        ],
        notes: [
            'This adds up what is saved here, to send to your CA. Your CA checks what can be claimed and what is to pay.',
            ...(withoutGst ? [`${withoutGst} ${withoutGst === 1 ? 'bill or expense has' : 'bills and expenses have'} no GST saved, so they are not in the list. Office expenses are not in it either.`] : []),
            ...(noGstInvoices ? [`${noGstInvoices} ${noGstInvoices === 1 ? 'invoice' : 'invoices'} without GST, ${sum(issued, ({ row }) => (row.is_gst_invoice || toMoney(row.tax_amount) > 0 ? 0 : toMoney(row.grand_total))).toLocaleString('en-IN')} rupees in all, not in the list.`] : []),
            ...(cancelled.length ? [`Cancelled invoices: ${cancelled.join(', ')}.`] : []),
        ],
    };
}

// ── Flat sales ──────────────────────────────────────────────────────────────────

/** Flats sold up to today, on the rules of the dashboard's flat sales (summarizeFlatSales): cancelled bookings never count, a draft is never late. */
export function flatSales(source: ReportSource, bookings: Row[], projectId: string | null, today = dashboardToday()): Report {
    const sites = source.projects.filter((row) => row.business_model === 'property_development' && (!projectId || row.id === projectId));
    const ids = new Set(sites.map((row) => String(row.id)));
    const totals = summarizeFlatSales(bookings, ids, today);
    const sold = bookings.filter((row) => ids.has(String(row.project_id ?? '')) && String(bookingDetails(row)?.booking_status ?? '').toLowerCase() !== 'cancelled').map((row) => {
        const details = bookingDetails(row) ?? {};
        const draft = String(details.booking_status ?? '').toLowerCase() === 'draft';
        const plan = bookingSchedules(row);
        const open = plan.filter((one) => !isPaidSchedule(one) && toMoney(one.amount) > 0);
        const price = toMoney(details.agreement_value ?? row.grand_total);
        const paid = sum(plan.filter(isPaidSchedule), (one) => toMoney(one.amount));
        return {
            id: String(row.id), projectId: String(row.project_id), buyer: [row.customers].flat()[0]?.name || 'Buyer', flat: [details.block_tower, details.flat_no].filter(Boolean).join(' ') || 'No flat yet', draft, price, paid,
            left: round(Math.max(0, price - paid)),
            late: draft ? 0 : sum(open.filter((one) => one.due_date && dayOf(one.due_date) < today), (one) => toMoney(one.amount)),
            next: draft ? '' : open.map((one) => dayOf(one.due_date)).filter((day) => day >= today).sort()[0] ?? '',
        };
    }).sort((a, b) => b.late - a.late || b.left - a.left);
    const names = nameMap(source.projects);
    const perSite = sites.map((site) => {
        const mine = sold.filter((one) => one.projectId === site.id);
        // With a landowner only the builder's share is for sale
        const forSale = Number(site.builder_share_units ?? 0) || Number(site.total_project_flats ?? 0);
        return { site, many: mine.length, unsold: forSale ? Math.max(0, forSale - mine.length) : null, price: sum(mine, (one) => one.price), paid: sum(mine, (one) => one.paid), left: sum(mine, (one) => one.left), late: sum(mine, (one) => one.late) };
    }).sort((a, b) => b.price - a.price);
    const late = totals?.overdue.amount ?? 0;
    return {
        id: 'flats', title: 'Flat sales', scope: scopeName(source, projectId), from: null, to: today,
        figures: [{ name: 'Sold for', value: totals?.agreementValue ?? 0 }, { name: 'Paid', value: totals?.paid ?? 0 }, { name: 'Left to collect', value: totals?.balanceDue ?? 0 }, { name: 'Late', value: late, tone: late > 0 ? 'late' : 'good' }],
        tables: [
            {
                title: 'Each project', empty: 'No project with flats to sell yet.',
                columns: [column('Project', 'text', 'title'), column('Sold', 'number', 'note'), column('Not sold', 'number', 'note'), column('Sold for', 'money', 'note'), column('Paid', 'money', 'note'), column('Late', 'money', 'note'), column('Left to collect', 'money', 'main')],
                rows: perSite.map((one): ReportRow => ({ cells: [String(one.site.name ?? ''), one.many, one.unsold, one.price, one.paid, one.late, one.left], to: { kind: 'project', id: String(one.site.id) }, ...(one.late > 0 && { late: true }) })),
                total: ['Total', sold.length, perSite.some((one) => one.unsold !== null) ? sum(perSite, (one) => one.unsold ?? 0) : null, sum(perSite, (one) => one.price), sum(perSite, (one) => one.paid), sum(perSite, (one) => one.late), sum(perSite, (one) => one.left)],
            },
            {
                title: 'Each flat', empty: 'No flats sold yet.',
                columns: [column('Flat', 'text', 'note'), column('Buyer', 'text', 'title'), ...(projectId ? [] : [column('Project', 'text', 'note')]), column('Price', 'money', 'note'), column('Paid', 'money', 'note'), column('Next payment', 'date', 'note'), column('Late', 'money', 'note'), column('Left to pay', 'money', 'main')],
                rows: sold.map((one): ReportRow => ({ cells: [`${one.flat}${one.draft ? ' (draft)' : ''}`, one.buyer, ...(projectId ? [] : [names.get(one.projectId) ?? '']), one.price, one.paid, one.next || null, one.late, one.left], to: { kind: 'booking', id: one.id }, ...(one.late > 0 && { late: true }) })),
                total: ['Total', '', ...(projectId ? [] : ['']), sum(sold, (one) => one.price), sum(sold, (one) => one.paid), null, sum(sold, (one) => one.late), sum(sold, (one) => one.left)],
            },
        ],
        notes: ['Paid is what is marked as paid in the payment plan of each flat. Cancelled bookings are not counted.'],
    };
}

// ── Statements ──────────────────────────────────────────────────────────────────

const statementColumns = (added: string): ReportColumn[] => [column('Date', 'date', 'note'), column('Entry', 'text', 'title'), column('Project', 'text', 'note'), column(added, 'money', 'note'), column('Paid', 'money', 'note'), column('Left', 'money', 'main')];

/** Every bill of one supplier and every payment on them, with what was left after each. */
export function supplierStatement(source: ReportSource, supplier: { id: string; name: string }, period: Period): Report {
    const projects = nameMap(source.projects);
    const bills = source.expenses.filter((row) => row.party_id === supplier.id && isActiveExpense(row) && expenseKind(row) === 'supplier_bill');
    const byId = new Map(bills.map((row) => [String(row.id), row]));
    const lines = [
        ...bills.map((row) => ({ day: dayOf(row.bill_date, row.created_at), what: `Bill ${row.supplier_bill_number ?? ''}`.trim(), projectId: row.project_id, bill: toMoney(row.bill_amount), paid: 0, id: String(row.id) })),
        ...source.expensePayments.filter((row) => !row.voided_at && byId.has(String(row.project_expense_id))).map((row) => {
            const bill = byId.get(String(row.project_expense_id))!;
            return { day: dayOf(row.payment_date, row.created_at), what: `Payment, ${methodOf(row.payment_method)}`, projectId: bill.project_id, bill: 0, paid: toMoney(row.amount), id: String(bill.id) };
        }),
    ].sort((a, b) => a.day.localeCompare(b.day) || b.bill - a.bill);
    const before = sum(lines.filter((one) => period.from && one.day < period.from), (one) => one.bill - one.paid);
    const shown = lines.filter((one) => (!period.from && !period.to) || inside(period, one.day));
    let left = before;
    const rows: ReportRow[] = [...(period.from ? [{ cells: [period.from, 'Left from before', '', null, null, before] }] : []), ...shown.map((one): ReportRow => {
        left = round(left + one.bill - one.paid);
        return { cells: [one.day, one.what, projects.get(String(one.projectId)) ?? '', one.bill || null, one.paid || null, left], to: { kind: 'expense', id: one.id } };
    })];
    return {
        id: 'supplier', title: 'Supplier statement', scope: supplier.name, ...period,
        figures: [{ name: 'Bills', value: sum(shown, (one) => one.bill) }, { name: 'Paid', value: sum(shown, (one) => one.paid) }, { name: 'Left to pay', value: left }],
        tables: [{ title: 'Bills and payments', columns: statementColumns('Bill'), rows, total: ['Total', '', '', sum(shown, (one) => one.bill), sum(shown, (one) => one.paid), left], empty: 'No bills from this supplier in these dates.' }],
        notes: [],
    };
}

/** The customer statement (customerStatement.ts) as a report, so it has the same PDF and Excel. */
export function customerReport(statement: any): Report {
    const { customer, period, summary } = statement;
    let left = Number(summary.openingBalance ?? 0);
    const entries = (statement.entries ?? []).filter((one: any) => !one.voided);
    const rows: ReportRow[] = [...(period.from ? [{ cells: [period.from, 'Left from before', '', null, null, left] }] : []), ...entries.map((one: any): ReportRow => {
        left = round(left + Number(one.debit ?? 0) - Number(one.credit ?? 0));
        return { cells: [one.date, `${one.type === 'invoice' ? 'Invoice' : 'Payment'} ${one.reference ?? ''}`.trim(), String(one.description ?? '').split(' · ')[1] ?? '', one.debit || null, one.credit || null, left], to: { kind: one.type === 'invoice' ? 'invoice' : 'receipt', id: String(one.id) } };
    })];
    const closing = Number(summary.closingBalance ?? 0);
    return {
        id: 'customer', title: 'Customer statement', scope: customer.name, from: period.from, to: period.to,
        figures: [{ name: 'Invoices', value: Number(summary.totalInvoiced ?? 0) }, { name: 'Paid', value: Number(summary.totalPayments ?? 0) }, { name: closing < 0 ? 'Advance' : 'Left to pay', value: Math.abs(closing) }],
        tables: [{ title: 'Invoices and payments', columns: statementColumns('Invoice'), rows, total: ['Total', '', '', Number(summary.totalInvoiced ?? 0), Number(summary.totalPayments ?? 0), closing], empty: 'No invoices or payments in these dates.' }],
        notes: [],
    };
}
