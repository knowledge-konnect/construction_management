import DataTable, { CellText, type Column } from '@/components/ui/DataTable';
import { AppButton, StatCard, StatusPill } from '@/components/ui/DesignSystem';
import { formatDate, formatINR } from '@/lib/utils';
import { getCustomerStatement, type CustomerStatement, type CustomerStatementEntry } from '@/services/customerStatement.service';
import { FileText } from 'lucide-react';
import { useEffect, useState } from 'react';

type Props = { partyId?: string; customerId?: string };

const money = (value: number) => formatINR(Number(value ?? 0));
const day = (value: string | null | undefined) => (value ? formatDate(value) : '—');

export default function CustomerStatementPanel({ partyId, customerId }: Props) {
    const [from, setFrom] = useState('');
    const [to, setTo] = useState('');
    const [statement, setStatement] = useState<CustomerStatement | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const load = async (range: { from?: string; to?: string } = { from, to }) => {
        setLoading(true);
        setError(null);
        const result = await getCustomerStatement({ partyId, customerId }, range);
        setStatement(result.statement);
        setError(result.error);
        setLoading(false);
    };

    useEffect(() => {
        void load({});
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [partyId, customerId]);

    const entryColumns: Column<CustomerStatementEntry>[] = [
        { key: 'date', header: 'Date', cell: (row) => <CellText>{day(row.date)}</CellText> },
        {
            key: 'reference',
            header: 'Reference',
            cell: (row) => (
                <span className="inline-flex flex-wrap items-center gap-1.5">
                    <span className={row.voided ? 'font-medium text-[var(--text-muted)] line-through' : 'font-medium text-[var(--text)]'}>{row.reference || '—'}</span>
                    {row.voided && <StatusPill label="Cancelled" tone="danger" />}
                </span>
            ),
        },
        { key: 'description', header: 'Description', cell: (row) => <CellText>{row.description}</CellText> },
        { key: 'debit', header: 'Debit', align: 'right', cell: (row) => <span className="tabular-nums">{row.debit ? money(row.debit) : '—'}</span> },
        { key: 'credit', header: 'Credit', align: 'right', cell: (row) => <span className="tabular-nums">{row.credit ? money(row.credit) : '—'}</span> },
        { key: 'balance', header: 'Balance', align: 'right', cell: (row) => <span className="font-medium tabular-nums text-[var(--text)]">{money(row.balance)}</span> },
    ];

    const invoiceColumns: Column<CustomerStatement['invoices'][number]>[] = [
        { key: 'number', header: 'Invoice', cell: (row) => <span className="font-medium text-[var(--text)]">{row.number}</span> },
        { key: 'date', header: 'Date', cell: (row) => <CellText>{day(row.date)}</CellText> },
        { key: 'project', header: 'Project', cell: (row) => <CellText>{row.project}</CellText> },
        { key: 'total', header: 'Total', align: 'right', cell: (row) => <span className="tabular-nums">{money(row.total)}</span> },
        { key: 'paid', header: 'Paid', align: 'right', cell: (row) => <span className="tabular-nums">{money(row.paid)}</span> },
        { key: 'outstanding', header: 'Pending from Customer', align: 'right', cell: (row) => <span className="font-medium tabular-nums text-[var(--text)]">{money(row.outstanding)}</span> },
    ];

    const bookingColumns: Column<CustomerStatement['bookings'][number]>[] = [
        { key: 'number', header: 'Booking', cell: (row) => <span className="font-medium text-[var(--text)]">{row.number}</span> },
        { key: 'project', header: 'Project / unit', cell: (row) => <CellText>{[row.project, row.unit].filter(Boolean).join(' · ')}</CellText> },
        { key: 'status', header: 'Status', cell: (row) => <CellText>{row.status}</CellText> },
        { key: 'agreement', header: 'Agreement', align: 'right', cell: (row) => <span className="tabular-nums">{money(row.agreementValue)}</span> },
        { key: 'paid', header: 'Schedules paid', align: 'right', cell: (row) => <span className="tabular-nums">{money(row.schedulePaid)}</span> },
        { key: 'balance', header: 'Balance', align: 'right', cell: (row) => <span className="tabular-nums">{money(row.balance)}</span> },
    ];

    const summary = statement?.summary;
    const closing = summary?.closingBalance ?? 0;

    return (
        <div className="space-y-5">
            <form
                className="flex flex-wrap items-end gap-3"
                onSubmit={(event) => {
                    event.preventDefault();
                    void load();
                }}
            >
                <label className="space-y-1 text-sm text-[var(--text)]">
                    <span>From</span>
                    <input type="date" className="input-shell" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} />
                </label>
                <label className="space-y-1 text-sm text-[var(--text)]">
                    <span>To</span>
                    <input type="date" className="input-shell" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} />
                </label>
                <AppButton type="submit" variant="secondary" loading={loading} loadingText="Loading…">Apply</AppButton>
                {(from || to) && (
                    <AppButton type="button" variant="secondary" onClick={() => { setFrom(''); setTo(''); void load({}); }}>All dates</AppButton>
                )}
            </form>

            {error && (
                <div role="alert" className="rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] px-4 py-3 text-sm text-[var(--danger-fg)]">{error}</div>
            )}

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <StatCard compact label="Opening balance" value={loading ? null : money(summary?.openingBalance ?? 0)} sub={from ? `Before ${day(from)}` : 'Start of records'} />
                <StatCard compact label="Total invoiced" value={loading ? null : money(summary?.totalInvoiced ?? 0)} sub="Issued invoices in the period" />
                <StatCard compact label="Total payments" value={loading ? null : money(summary?.totalPayments ?? 0)} sub="Receipts in the period, cancelled excluded" />
                <StatCard
                    compact
                    label="Closing balance"
                    value={loading ? null : money(Math.abs(closing))}
                    sub={closing < 0 ? 'In credit: paid ahead of invoices' : to ? `As at ${day(to)}` : 'Due from customer'}
                />
                <StatCard compact label="Pending from Customer" value={loading ? null : money(summary?.invoiceOutstanding ?? 0)} sub={`Net of advances ${money(summary?.netOutstanding ?? 0)}`} />
                <StatCard compact label="Advances not yet adjusted" value={loading ? null : money(summary?.unappliedAdvances ?? 0)} sub="Received, not yet adjusted against an invoice" />
            </div>

            <div className="space-y-2">
                <p className="text-sm font-semibold text-[var(--text)]">Transactions</p>
                <DataTable
                    caption="Statement transactions"
                    columns={entryColumns}
                    rows={statement?.entries ?? []}
                    rowKey={(row) => `${row.type}-${row.id}`}
                    loading={loading}
                    empty={{ icon: <FileText className="h-5 w-5" />, title: 'No transactions', description: 'No issued invoices or receipts for this customer in the selected period.' }}
                />
            </div>

            {(statement?.invoices.length ?? 0) > 0 && (
                <div className="space-y-2">
                    <p className="text-sm font-semibold text-[var(--text)]">Invoices and payments adjusted</p>
                    <DataTable caption="Invoice balances" columns={invoiceColumns} rows={statement?.invoices ?? []} rowKey={(row) => row.id} />
                </div>
            )}

            {(statement?.bookings.length ?? 0) > 0 && (
                <div className="space-y-2">
                    <p className="text-sm font-semibold text-[var(--text)]">Apartment bookings</p>
                    <p className="text-xs text-[var(--text-muted)]">Booking schedules are tracked on each booking, separately from the invoices and receipts above, and are not included in the balances.</p>
                    <DataTable caption="Bookings" columns={bookingColumns} rows={statement?.bookings ?? []} rowKey={(row) => row.id} />
                </div>
            )}
        </div>
    );
}
