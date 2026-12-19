import { supabaseAdmin } from './auth.js';
import { fetchAllRowsForIds } from './fetchAll.js';
import { getCustomerRow, normalizeCustomerMobile } from './customers.js';
import { formatMoneyNumber, summarizeReceivables, toMoney } from './routeHelpers.js';

type StatementTarget = { partyId?: string | null; customerId?: string | null };

function statusError(message: string, statusCode: number) {
    const err: any = new Error(message);
    err.statusCode = statusCode;
    return err;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function parseStatementDate(value: unknown, label: string): string | null {
    if (value === undefined || value === null || value === '') return null;
    if (typeof value !== 'string' || !DAY.test(value) || Number.isNaN(Date.parse(value))) {
        throw statusError(`${label} must be a date in YYYY-MM-DD format.`, 400);
    }
    return value;
}

const dayOf = (value: unknown) => (typeof value === 'string' ? value.slice(0, 10) : '');

/**
 * The customer records a statement covers, all inside this company. From a contact (party) this is the customer
 * linked to it plus customers with the same mobile number and no contact link, which is how apartment bookings
 * record a buyer, so every booking of one buyer lands on one statement.
 */
async function resolveStatementCustomers(companyId: string, target: StatementTarget) {
    if (target.customerId) {
        const customer = await getCustomerRow(target.customerId);
        if (!customer || customer.company_id !== companyId) throw statusError('Customer not found.', 404);
        return { profile: { name: customer.name, mobile: customer.mobile ?? null, email: customer.email ?? null }, customerIds: [String(customer.id)] };
    }

    const { data: party, error: partyError } = await supabaseAdmin
        .from('parties')
        .select('id, company_id, name, mobile, email, is_deleted')
        .eq('id', target.partyId as string)
        .eq('company_id', companyId)
        .maybeSingle();
    if (partyError) throw partyError;
    if (!party || party.is_deleted) throw statusError('Customer not found.', 404);

    const ids = new Set<string>();
    const { data: linked, error: linkedError } = await supabaseAdmin
        .from('customers')
        .select('id')
        .eq('company_id', companyId)
        .eq('party_id', party.id)
        .eq('is_deleted', false);
    if (linkedError) throw linkedError;
    for (const row of linked ?? []) ids.add(String(row.id));

    const mobile = normalizeCustomerMobile(party.mobile);
    if (mobile) {
        const { data: sameMobile, error: mobileError } = await supabaseAdmin
            .from('customers')
            .select('id')
            .eq('company_id', companyId)
            .eq('mobile', mobile)
            .is('party_id', null)
            .eq('is_deleted', false);
        if (mobileError) throw mobileError;
        for (const row of sameMobile ?? []) ids.add(String(row.id));
    }

    return { profile: { name: party.name, mobile: party.mobile ?? null, email: party.email ?? null }, customerIds: [...ids] };
}

export async function buildCustomerStatement(companyId: string, target: StatementTarget, from: string | null, to: string | null) {
    if (!target.partyId && !target.customerId) throw statusError('Choose a customer.', 400);
    if (from && to && from > to) throw statusError('The start date must be on or before the end date.', 400);

    const { profile, customerIds } = await resolveStatementCustomers(companyId, target);
    const empty = {
        customer: profile,
        period: { from, to },
        summary: { openingBalance: 0, totalInvoiced: 0, totalPayments: 0, closingBalance: 0, invoiceOutstanding: 0, unappliedAdvances: 0, netOutstanding: 0 },
        entries: [] as any[],
        invoices: [] as any[],
        bookings: [] as any[],
    };
    if (customerIds.length === 0) return empty;

    // Every read pages to the exact row count and throws on error, so a statement never omits records.
    const [invoices, receipts, bookingRows] = await Promise.all([
        fetchAllRowsForIds(customerIds, (idChunk, from, to) => supabaseAdmin
            .from('invoices')
            .select('id, invoice_number, invoice_date, due_date, status, grand_total, project_id, customer_id, created_at', { count: 'exact' })
            .eq('company_id', companyId)
            .in('customer_id', idChunk)
            .order('id', { ascending: true })
            .range(from, to)),
        fetchAllRowsForIds(customerIds, (idChunk, from, to) => supabaseAdmin
            .from('project_receipts')
            .select('id, receipt_number, received_date, created_at, amount, payment_method, reference_number, project_id, customer_id, voided_at', { count: 'exact' })
            .eq('company_id', companyId)
            .in('customer_id', idChunk)
            .order('id', { ascending: true })
            .range(from, to)),
        fetchAllRowsForIds(customerIds, (idChunk, from, to) => supabaseAdmin
            .from('documents')
            .select('id, document_number, quotation_date, project_id, project_name, grand_total, booking_receipt_details(flat_no, block_tower, booking_status, agreement_value, balance_due), payment_schedules(amount, status)', { count: 'exact' })
            .eq('company_id', companyId)
            .eq('document_type', 'BookingReceipt')
            .eq('is_deleted', false)
            .in('customer_id', idChunk)
            .order('id', { ascending: true })
            .range(from, to)),
    ]);

    const invoiceIds = invoices.map((row: any) => String(row.id));
    const receiptIds = receipts.map((row: any) => String(row.id));
    const fetchAllocations = async (column: 'invoice_id' | 'receipt_id', ids: string[]) => {
        return fetchAllRowsForIds(ids, (idChunk, from, to) => supabaseAdmin
            .from('payment_allocations')
            .select('id, invoice_id, receipt_id, allocated_amount', { count: 'exact' })
            .eq('company_id', companyId)
            .in(column, idChunk)
            .order('id', { ascending: true })
            .range(from, to));
    };
    const [byInvoice, byReceipt] = await Promise.all([fetchAllocations('invoice_id', invoiceIds), fetchAllocations('receipt_id', receiptIds)]);
    const allocations = Array.from(new Map([...byInvoice, ...byReceipt].map((row: any) => [String(row.id), row])).values());

    // Receipts not on this customer that paid its invoices (older receipts with no customer): only their date and void state matter.
    const knownReceipts = new Set(receiptIds);
    const otherIds = [...new Set(allocations.map((row: any) => String(row.receipt_id)).filter((id) => !knownReceipts.has(id)))];
    let otherReceipts: any[] = [];
    if (otherIds.length > 0) {
        otherReceipts = await fetchAllRowsForIds(otherIds, (idChunk, from, to) => supabaseAdmin
            .from('project_receipts')
            .select('id, received_date, created_at, voided_at', { count: 'exact' })
            .eq('company_id', companyId)
            .in('id', idChunk)
            .order('id', { ascending: true })
            .range(from, to));
    }

    const projectIds = [...new Set([...invoices, ...receipts, ...bookingRows].map((row: any) => row.project_id).filter(Boolean))];
    const projectNames = new Map<string, string>();
    if (projectIds.length > 0) {
        const { data, error } = await supabaseAdmin.from('projects').select('id, name').eq('company_id', companyId).in('id', projectIds);
        if (error) throw error;
        for (const row of data ?? []) projectNames.set(String(row.id), row.name ?? 'Project');
    }
    const projectLabel = (projectId: unknown) => (projectId ? projectNames.get(String(projectId)) ?? 'Project' : 'Company level');

    const invoiceDate = (row: any) => dayOf(row.invoice_date) || dayOf(row.created_at);
    const receiptDate = (row: any) => dayOf(row.received_date) || dayOf(row.created_at);
    const issued = invoices.filter((row: any) => String(row.status ?? '').trim() === 'Issued');
    const activeReceipts = receipts.filter((row: any) => !row.voided_at);
    const numberById = new Map(invoices.map((row: any) => [String(row.id), row.invoice_number ?? 'Invoice']));

    // Opening balance: everything dated before the period. Voided receipts and non-issued invoices never count.
    const before = (day: string) => Boolean(from && day && day < from);
    const within = (day: string) => !(from && day < from) && !(to && day > to);
    const openingBalance =
        issued.filter((row: any) => before(invoiceDate(row))).reduce((sum: number, row: any) => sum + toMoney(row.grand_total), 0)
        - activeReceipts.filter((row: any) => before(receiptDate(row))).reduce((sum: number, row: any) => sum + toMoney(row.amount), 0);

    const entries: any[] = [];
    for (const row of issued) {
        const date = invoiceDate(row);
        if (!within(date)) continue;
        entries.push({
            type: 'invoice', id: row.id, date, reference: row.invoice_number ?? '',
            description: `Invoice · ${projectLabel(row.project_id)}`,
            debit: formatMoneyNumber(toMoney(row.grand_total)), credit: 0, voided: false,
        });
    }
    for (const row of receipts) {
        const date = receiptDate(row);
        if (!within(date)) continue;
        const appliedTo = allocations
            .filter((allocation: any) => String(allocation.receipt_id) === String(row.id))
            .map((allocation: any) => numberById.get(String(allocation.invoice_id)) ?? 'another invoice');
        const parts = [`Receipt · ${projectLabel(row.project_id)}`, String(row.payment_method ?? '').replace('_', ' ')];
        if (row.reference_number) parts.push(`Ref ${row.reference_number}`);
        if (appliedTo.length > 0) parts.push(`adjusted against ${[...new Set(appliedTo)].join(', ')}`);
        entries.push({
            type: 'receipt', id: row.id, date, reference: row.receipt_number ?? '',
            description: row.voided_at ? `${parts.join(' · ')} (cancelled, not counted)` : parts.filter(Boolean).join(' · '),
            debit: 0, credit: row.voided_at ? 0 : formatMoneyNumber(toMoney(row.amount)), voided: Boolean(row.voided_at),
        });
    }
    entries.sort((a, b) => (a.date === b.date ? (a.type === b.type ? 0 : a.type === 'invoice' ? -1 : 1) : a.date < b.date ? -1 : 1));
    let running = openingBalance;
    for (const entry of entries) {
        running += entry.debit - entry.credit;
        entry.balance = formatMoneyNumber(running);
    }

    const totalInvoiced = entries.reduce((sum, entry) => sum + entry.debit, 0);
    const totalPayments = entries.reduce((sum, entry) => sum + entry.credit, 0);

    // Outstanding and advances as at the end of the period, on the same rules as Reports.
    // The statement is one person, so their customer records net as one customer.
    const upToEnd = (day: string) => !(to && day > to);
    const asOnePerson = (row: any) => ({ ...row, customer_id: 'statement-customer' });
    const receivables = summarizeReceivables({
        invoices: invoices.filter((row: any) => upToEnd(invoiceDate(row))).map(asOnePerson),
        scopeReceipts: receipts.filter((row: any) => upToEnd(receiptDate(row))).map(asOnePerson),
        allReceipts: [...receipts, ...otherReceipts].filter((row: any) => upToEnd(receiptDate(row))),
        allocations,
    });

    const paidByInvoice = new Map<string, number>();
    const validReceipts = new Set([...receipts, ...otherReceipts].filter((row: any) => !row.voided_at).map((row: any) => String(row.id)));
    for (const allocation of allocations) {
        if (!validReceipts.has(String(allocation.receipt_id))) continue;
        const key = String(allocation.invoice_id);
        paidByInvoice.set(key, (paidByInvoice.get(key) ?? 0) + toMoney(allocation.allocated_amount));
    }
    const invoiceRows = issued
        .filter((row: any) => within(invoiceDate(row)) || Math.max(0, toMoney(row.grand_total) - (paidByInvoice.get(String(row.id)) ?? 0)) > 0)
        .sort((a: any, b: any) => (invoiceDate(a) < invoiceDate(b) ? -1 : 1))
        .map((row: any) => {
            const paid = paidByInvoice.get(String(row.id)) ?? 0;
            return {
                id: row.id, number: row.invoice_number ?? '', date: invoiceDate(row), dueDate: dayOf(row.due_date) || null,
                project: projectLabel(row.project_id), total: formatMoneyNumber(toMoney(row.grand_total)),
                paid: formatMoneyNumber(paid), outstanding: formatMoneyNumber(Math.max(0, toMoney(row.grand_total) - paid)),
            };
        });

    // Apartment bookings, one per flat. Their schedules are tracked on the booking, separate from receipts and invoices.
    const bookings = bookingRows.map((row: any) => {
        const details = Array.isArray(row.booking_receipt_details) ? row.booking_receipt_details[0] : row.booking_receipt_details;
        const schedules = Array.isArray(row.payment_schedules) ? row.payment_schedules : [];
        const schedulePaid = schedules
            .filter((schedule: any) => String(schedule.status ?? '').trim().toLowerCase() === 'paid')
            .reduce((sum: number, schedule: any) => sum + toMoney(schedule.amount), 0);
        const agreementValue = toMoney(details?.agreement_value ?? row.grand_total);
        return {
            id: row.id, number: row.document_number ?? '', date: dayOf(row.quotation_date) || null,
            project: row.project_id ? projectLabel(row.project_id) : row.project_name ?? 'Project',
            unit: [details?.block_tower, details?.flat_no].filter(Boolean).join(' · ') || null,
            status: details?.booking_status ?? 'Draft',
            agreementValue: formatMoneyNumber(agreementValue),
            schedulePaid: formatMoneyNumber(schedulePaid),
            balance: formatMoneyNumber(Math.max(0, agreementValue - schedulePaid)),
        };
    });

    return {
        customer: profile,
        period: { from, to },
        summary: {
            openingBalance: formatMoneyNumber(openingBalance),
            totalInvoiced: formatMoneyNumber(totalInvoiced),
            totalPayments: formatMoneyNumber(totalPayments),
            closingBalance: formatMoneyNumber(openingBalance + totalInvoiced - totalPayments),
            invoiceOutstanding: receivables.outstanding,
            unappliedAdvances: receivables.unapplied,
            netOutstanding: receivables.netOutstanding,
        },
        entries,
        invoices: invoiceRows,
        bookings,
    };
}
