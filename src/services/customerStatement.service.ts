import { apiGet } from '@/services/apiClient';

export interface CustomerStatementEntry {
    type: 'invoice' | 'receipt';
    id: string;
    date: string;
    reference: string;
    description: string;
    debit: number;
    credit: number;
    balance: number;
    voided: boolean;
}

export interface CustomerStatement {
    customer: { name: string; mobile: string | null; email: string | null };
    period: { from: string | null; to: string | null };
    summary: {
        openingBalance: number;
        totalInvoiced: number;
        totalPayments: number;
        closingBalance: number;
        invoiceOutstanding: number;
        unappliedAdvances: number;
        netOutstanding: number;
    };
    entries: CustomerStatementEntry[];
    invoices: Array<{ id: string; number: string; date: string; dueDate: string | null; project: string; total: number; paid: number; outstanding: number }>;
    bookings: Array<{ id: string; number: string; date: string | null; project: string; unit: string | null; status: string; agreementValue: number; schedulePaid: number; balance: number }>;
}

export async function getCustomerStatement(
    target: { partyId?: string; customerId?: string },
    range: { from?: string; to?: string } = {},
): Promise<{ statement: CustomerStatement | null; error: string | null }> {
    const query = new URLSearchParams();
    if (target.partyId) query.set('partyId', target.partyId);
    if (target.customerId) query.set('customerId', target.customerId);
    if (range.from) query.set('from', range.from);
    if (range.to) query.set('to', range.to);
    const { data, error } = await apiGet<{ statement?: CustomerStatement }>(`/api/customer-statement?${query.toString()}`);
    if (error || !data?.statement) return { statement: null, error: error ?? 'Could not load the statement.' };
    return { statement: data.statement, error: null };
}
