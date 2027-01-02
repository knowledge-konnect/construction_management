import { supabaseAdmin } from './auth.js';
import { buildCustomerStatement, parseStatementDate } from './customerStatement.js';
import { fetchAllRows } from './fetchAll.js';
import { listFlatBillingsForCompany } from './flatBilling.js';
import { customerReport, dayBook, expenseReport, flatSales, gstReport, monthSummary, projectProfit, supplierStatement, toCollect, toPay, type ReportSource } from './reportBuilders.js';
import { loadCompanyFinancialSource } from './routeHelpers.js';
import type { Report } from './shared/report.js';

export type ReportQuery = { from?: string; to?: string; projectId?: string; person?: string; contact?: string };
const isId = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value);
const problem = (message: string, statusCode: number) => Object.assign(new Error(message), { statusCode });

/** One report of one company. projectId and person are only ever looked up inside that company. */
export async function makeReport(id: string, companyId: string, query: ReportQuery): Promise<Report> {
    const period = { from: parseStatementDate(query.from, 'From'), to: parseStatementDate(query.to, 'To') };
    if (period.from && period.to && period.from > period.to) throw problem('The start date must be on or before the end date.', 400);
    if (query.projectId && !isId(query.projectId)) throw problem('Project not found.', 404);
    if ([query.person, query.contact].some((value) => value && !isId(value))) throw problem('Not found.', 404);

    // person is a customer record. contact is their contact, with every customer record of theirs, as the app asks it.
    if (id === 'customer') return customerReport(await buildCustomerStatement(companyId, query.contact ? { partyId: query.contact } : { customerId: query.person ?? null }, period.from, period.to));
    if (!['month', 'projects', 'daybook', 'collect', 'pay', 'expenses', 'gst', 'flats', 'supplier'].includes(id)) throw problem('This report does not exist.', 404);

    const [source, investors, supplier, suppliers, bookings] = await Promise.all([
        loadCompanyFinancialSource(companyId, true) as unknown as Promise<ReportSource>,
        id === 'daybook'
            ? fetchAllRows((from, to) => supabaseAdmin.from('project_investors').select('id, name', { count: 'exact' }).eq('company_id', companyId).order('id', { ascending: true }).range(from, to))
            : [],
        // person is a contact
        id === 'supplier' && query.person ? supabaseAdmin.from('parties').select('id, name').eq('id', query.person).eq('company_id', companyId).maybeSingle() : null,
        id === 'gst'
            ? fetchAllRows((from, to) => supabaseAdmin.from('parties').select('id, gstin', { count: 'exact' }).eq('company_id', companyId).not('gstin', 'is', null).order('id', { ascending: true }).range(from, to))
            : [],
        id === 'flats' ? listFlatBillingsForCompany(companyId, query.projectId || null) : [],
    ]);
    source.supplierGstins = new Map(suppliers.map((row: any) => [String(row.id), String(row.gstin)]));
    source.investorNames = new Map(investors.map((row: any) => [String(row.id), String(row.name ?? '')]));
    const projectId = query.projectId || null;
    if (projectId && !source.projects.some((row) => row.id === projectId)) throw problem('Project not found.', 404);

    if (id === 'month') return monthSummary(source, period);
    if (id === 'projects') return projectProfit(source, period, projectId);
    if (id === 'daybook') return dayBook(source, period, projectId);
    if (id === 'collect') return toCollect(source, projectId);
    if (id === 'pay') return toPay(source, projectId);
    if (id === 'expenses') return expenseReport(source, period, projectId);
    if (id === 'gst') return gstReport(source, period);
    if (id === 'flats') return flatSales(source, bookings as any[], projectId);
    if (supplier?.error) throw supplier.error;
    if (!supplier?.data) throw problem('Supplier not found.', 404);
    return supplierStatement(source, { id: String(supplier.data.id), name: String(supplier.data.name ?? 'Supplier') }, period);
}
