import { formatDate, formatINR } from '@/lib/utils';
import ConfirmDialog from '@/components/ConfirmDialog';
import VoidReasonField from '@/components/VoidReasonField';
import { AppButton, Modal, PageHeader, PremiumCard, StatusPill } from '@/components/ui/DesignSystem';
import DataTable, { CellStack, CellText, RowActionButton, RowActions, type Column } from '@/components/ui/DataTable';
import { useCompany } from '@/context/CompanyContext';
import { useToast } from '@/context/ToastContext';
import {
    cancelCompanyExpenseResult,
    createCompanyExpenseResult,
    listCompanyExpenseCategories,
    listCompanyExpensesResult,
    updateCompanyExpenseResult,
    type CompanyExpenseCategory,
    type CompanyExpensePaymentMethod,
    type CompanyExpenseRecord,
    type CompanyExpenseSummary,
} from '@/services/companyExpense.service';
import { listMasterData, type MasterItem } from '@/services/masterData.service';
import { Building2, CheckCircle2, Clock, Pencil, Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

function formatCurrency(value: number) {
    return formatINR(Number(value ?? 0));
}

const PAYMENT_METHODS: Array<{ value: CompanyExpensePaymentMethod; label: string }> = [
    { value: 'cash', label: 'Cash' },
    { value: 'upi', label: 'UPI' },
    { value: 'bank_transfer', label: 'Bank transfer' },
    { value: 'cheque', label: 'Cheque' },
    { value: 'other', label: 'Other' },
];
const methodLabel = (value: string | null) => PAYMENT_METHODS.find((m) => m.value === value)?.label ?? '';

function isoToday() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function monthStart() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

const emptyForm = {
    categoryId: '',
    category: '',
    description: '',
    amount: '',
    expenseDate: '',
    vendorName: '',
    referenceNumber: '',
    status: 'unpaid' as 'paid' | 'unpaid',
    paidDate: '',
    paymentMethod: 'cash' as CompanyExpensePaymentMethod,
    paymentMethodId: '',
    notes: '',
    reason: '',
};

/**
 * Company overhead: rent, salaries, utilities and other costs that belong to no project. Owner/admin only.
 * These amounts are never added to project costs or project cash flow.
 */
export default function CompanyExpensesPage() {
    const { company } = useCompany();
    const { push } = useToast();
    const [expenses, setExpenses] = useState<CompanyExpenseRecord[]>([]);
    const [summary, setSummary] = useState<CompanyExpenseSummary>({ total: 0, paid: 0, unpaid: 0 });
    const [categories, setCategories] = useState<CompanyExpenseCategory[]>([]);
    const [paymentMethods, setPaymentMethods] = useState<MasterItem[]>([]);
    const [loading, setLoading] = useState(true);
    const [forbidden, setForbidden] = useState(false);
    const [from, setFrom] = useState(monthStart());
    const [to, setTo] = useState('');
    const [statusFilter, setStatusFilter] = useState<'' | 'paid' | 'unpaid'>('');
    const [showCancelled, setShowCancelled] = useState(false);
    const [modalOpen, setModalOpen] = useState(false);
    const [editing, setEditing] = useState<CompanyExpenseRecord | null>(null);
    const [form, setForm] = useState(emptyForm);
    const [saving, setSaving] = useState(false);
    const [cancelId, setCancelId] = useState<string | null>(null);
    const [cancelReason, setCancelReason] = useState('');

    const refresh = async () => {
        if (!company) return;
        setLoading(true);
        const result = await listCompanyExpensesResult({ from: from || undefined, to: to || undefined, status: statusFilter || undefined, includeVoid: showCancelled });
        if (result.ok) {
            setForbidden(false);
            setExpenses(result.data.expenses);
            setSummary(result.data.summary);
        } else {
            setExpenses([]);
            setSummary({ total: 0, paid: 0, unpaid: 0 });
            if (result.status === 403) setForbidden(true);
            else push('error', result.error || 'Could not load office & general expenses.');
        }
        setLoading(false);
    };

    useEffect(() => { void refresh(); }, [company?.companyId, from, to, statusFilter, showCancelled]);

    useEffect(() => {
        if (!company) return;
        void listCompanyExpenseCategories().then(setCategories);
        // Only methods a office & general expense can store; a method with another code could not be saved.
        void listMasterData('paymentMethods').then((rows) => setPaymentMethods(rows.filter((m) => PAYMENT_METHODS.some((p) => p.value === m.code))));
    }, [company?.companyId]);

    const editingPaid = editing?.status === 'paid';

    const openCreate = () => {
        setEditing(null);
        const first = categories[0];
        setForm({ ...emptyForm, categoryId: first?.id ?? '', category: first?.name ?? '', expenseDate: isoToday(), paidDate: isoToday() });
        setModalOpen(true);
    };

    const openEdit = (expense: CompanyExpenseRecord) => {
        setEditing(expense);
        setForm({
            categoryId: expense.categoryId ?? '',
            category: expense.category,
            description: expense.description,
            amount: String(expense.amount),
            expenseDate: expense.expenseDate,
            vendorName: expense.vendorName ?? '',
            referenceNumber: expense.referenceNumber ?? '',
            status: expense.status === 'paid' ? 'paid' : 'unpaid',
            paidDate: expense.paidDate ?? isoToday(),
            paymentMethod: expense.paymentMethod ?? 'cash',
            paymentMethodId: expense.paymentMethodId ?? '',
            notes: expense.notes ?? '',
            reason: '',
        });
        setModalOpen(true);
    };

    const handleSave = async () => {
        const amount = Number(form.amount || 0);
        if (!form.category.trim()) { push('error', 'Choose a category.'); return; }
        if (!form.description.trim()) { push('error', 'Enter what the expense was for.'); return; }
        if (!(amount > 0)) { push('error', 'Enter an amount greater than zero.'); return; }
        if (!form.expenseDate) { push('error', 'Select the expense date.'); return; }
        if (form.status === 'paid' && !form.paidDate) { push('error', 'Select the date it was paid.'); return; }
        if (editingPaid && !form.reason.trim()) { push('error', 'This expense is already paid. Enter a reason for the change.'); return; }

        const payload = {
            categoryId: form.categoryId || null,
            category: form.category,
            description: form.description,
            amount,
            expenseDate: form.expenseDate,
            vendorName: form.vendorName || null,
            referenceNumber: form.referenceNumber || null,
            status: form.status,
            ...(form.status === 'paid' ? { paidDate: form.paidDate, paymentMethod: form.paymentMethod, paymentMethodId: form.paymentMethodId || null } : {}),
            notes: form.notes || null,
            ...(editing ? { reason: form.reason.trim() || undefined } : {}),
        };

        setSaving(true);
        const result = editing ? await updateCompanyExpenseResult(editing.id, payload) : await createCompanyExpenseResult(payload);
        setSaving(false);
        if (!result.ok) { push('error', result.error || 'We could not save this expense right now.'); return; }
        push('success', editing ? 'Office expense updated.' : 'Office expense added.');
        setModalOpen(false);
        setEditing(null);
        await refresh();
    };

    const handleCancel = async () => {
        if (!cancelId) return;
        if (!cancelReason.trim()) { push('error', 'Enter a reason before cancelling.'); return; }
        const result = await cancelCompanyExpenseResult(cancelId, cancelReason.trim());
        setCancelId(null);
        setCancelReason('');
        if (!result.ok) { push('error', result.error || 'We could not cancel this expense right now.'); return; }
        push('success', 'Office expense cancelled. It stays in the history.');
        await refresh();
    };

    const columns: Column<CompanyExpenseRecord>[] = useMemo(() => [
        { key: 'date', header: 'Date', sortValue: (e) => Date.parse(e.expenseDate) || null, cell: (e) => <CellText>{formatDate(e.expenseDate)}</CellText> },
        { key: 'category', header: 'Category', sortValue: (e) => e.category, cell: (e) => <CellText>{e.category}</CellText> },
        { key: 'description', header: 'Description', cell: (e) => <CellStack title={e.description} subtitle={[e.vendorName, e.referenceNumber ? `Ref ${e.referenceNumber}` : null].filter(Boolean).join(' · ') || undefined} /> },
        { key: 'amount', header: 'Amount', align: 'right', sortValue: (e) => e.amount, cell: (e) => <span className="font-medium tabular-nums text-[var(--text)]">{formatCurrency(e.amount)}</span> },
        {
            key: 'status',
            header: 'Status',
            cell: (e) => (
                <div className="space-y-0.5">
                    <StatusPill label={e.status === 'paid' ? 'Paid' : e.status === 'void' ? 'Cancelled' : 'Unpaid'} tone={e.status === 'paid' ? 'success' : e.status === 'void' ? 'neutral' : 'info'} />
                    {e.status === 'paid' && <p className="text-xs text-[var(--text-muted)]">{e.paidDate ? formatDate(e.paidDate) : ''} · {methodLabel(e.paymentMethod)}</p>}
                    {e.status === 'void' && e.voidReason && <p className="text-xs text-[var(--text-muted)]">{e.voidReason}</p>}
                </div>
            ),
        },
        {
            key: 'actions',
            header: 'Actions',
            kind: 'actions',
            cell: (e) => (
                <RowActions>
                    <RowActionButton label="Edit expense" icon={<Pencil className="h-4 w-4" />} disabled={e.status === 'void'} onClick={() => openEdit(e)} />
                    <RowActionButton label={e.status === 'void' ? 'Already cancelled' : 'Cancel expense'} tone="danger" icon={<Trash2 className="h-4 w-4" />} disabled={e.status === 'void'} onClick={() => setCancelId(e.id)} />
                </RowActions>
            ),
        },
    ], [categories]);

    if (forbidden) {
        return (
            <div className="space-y-6">
                <PageHeader title="Office Expenses" />
                <PremiumCard className="p-6 text-sm text-[var(--text-muted)]">Only the company owner or an admin can see office expenses.</PremiumCard>
            </div>
        );
    }

    return (
        <div className="space-y-6">
            <PageHeader
                title="Office Expenses"
                actions={<AppButton onClick={openCreate}><Plus className="h-4 w-4" /> Add expense</AppButton>}
            />
            <p className="text-sm text-[var(--text-muted)]">
                Office and running costs that belong to no project, such as rent, salaries and utilities. They are not added to any project's costs.
            </p>

            <PremiumCard className="p-4 sm:p-5">
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:items-end">
                    <label className="block">
                        <span className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">From</span>
                        <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="input-shell w-full" />
                    </label>
                    <label className="block">
                        <span className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">To</span>
                        <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="input-shell w-full" />
                    </label>
                    <label className="block">
                        <span className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">Status</span>
                        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as any)} className="input-shell w-full">
                            <option value="">Paid and unpaid</option>
                            <option value="paid">Paid</option>
                            <option value="unpaid">Unpaid</option>
                        </select>
                    </label>
                    <label className="inline-flex items-center gap-2 text-sm text-[var(--text-secondary)]">
                        <input type="checkbox" checked={showCancelled} onChange={(e) => setShowCancelled(e.target.checked)} className="h-4 w-4 rounded border-[var(--border-strong)] text-[var(--primary)]" />
                        Show cancelled
                    </label>
                </div>
            </PremiumCard>

            <div className="grid gap-4 md:grid-cols-3">
                {[
                    { label: 'Total', value: summary.total, icon: <Building2 className="h-10 w-10 rounded-xl bg-[var(--primary-soft)] p-2 text-[var(--primary)]" />, hint: 'Office expenses in this period, excluding cancelled.' },
                    { label: 'Paid', value: summary.paid, icon: <CheckCircle2 className="h-10 w-10 rounded-xl bg-[var(--success-soft)] p-2 text-[var(--success-fg)]" />, hint: 'Overhead already paid.' },
                    { label: 'Unpaid', value: summary.unpaid, icon: <Clock className="h-10 w-10 rounded-xl bg-[var(--surface-alt)] p-2 text-[var(--primary)]" />, hint: 'Still to be paid.' },
                ].map((card) => (
                    <PremiumCard key={card.label} className="p-5">
                        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">{card.label}</p>
                        <div className="mt-4 flex items-center justify-between">
                            <p className="text-3xl font-semibold text-[var(--text)]">{formatCurrency(card.value)}</p>
                            {card.icon}
                        </div>
                        <p className="mt-2 text-sm text-[var(--text-muted)]">{card.hint}</p>
                    </PremiumCard>
                ))}
            </div>

            <PremiumCard className="overflow-hidden">
                <DataTable
                    bare
                    caption="Office expenses"
                    columns={columns}
                    rows={expenses}
                    rowKey={(e) => e.id}
                    rowTone={(e) => (e.status === 'void' ? 'muted' : undefined)}
                    loading={loading}
                    empty={{ title: 'No office & general expenses in this period', description: 'Add rent, salaries, utilities and other office costs here.' }}
                />
            </PremiumCard>

            {modalOpen && (
                <Modal eyebrow="Office expense" title={editing ? 'Edit office expense' : 'Add office expense'} onClose={() => setModalOpen(false)} size="lg">
                    <div className="space-y-4">
                        <div className="grid gap-3 md:grid-cols-2">
                            <label className="block">
                                <span className="mb-1.5 block text-sm font-medium text-[var(--text-secondary)]">Category <span className="text-[var(--danger-fg)]">*</span></span>
                                <select
                                    value={form.categoryId}
                                    onChange={(e) => {
                                        const selected = categories.find((c) => c.id === e.target.value);
                                        setForm((f) => ({ ...f, categoryId: e.target.value, category: selected?.name ?? f.category }));
                                    }}
                                    className="input-shell w-full"
                                >
                                    {categories.length === 0 && <option value="">{form.category || 'No categories available'}</option>}
                                    {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                                </select>
                            </label>
                            <label className="block">
                                <span className="mb-1.5 block text-sm font-medium text-[var(--text-secondary)]">Amount <span className="text-[var(--danger-fg)]">*</span></span>
                                <input type="number" min="0" step="0.01" value={form.amount} onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))} className="input-shell w-full" placeholder="Example: 25000" />
                            </label>
                            <label className="block md:col-span-2">
                                <span className="mb-1.5 block text-sm font-medium text-[var(--text-secondary)]">What was it for? <span className="text-[var(--danger-fg)]">*</span></span>
                                <input value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} className="input-shell w-full" placeholder="Example: Office rent for December" />
                            </label>
                            <label className="block">
                                <span className="mb-1.5 block text-sm font-medium text-[var(--text-secondary)]">Expense date <span className="text-[var(--danger-fg)]">*</span></span>
                                <input type="date" value={form.expenseDate} onChange={(e) => setForm((f) => ({ ...f, expenseDate: e.target.value }))} className="input-shell w-full" />
                            </label>
                            <label className="block">
                                <span className="mb-1.5 block text-sm font-medium text-[var(--text-secondary)]">Paid to (optional)</span>
                                <input value={form.vendorName} onChange={(e) => setForm((f) => ({ ...f, vendorName: e.target.value }))} className="input-shell w-full" placeholder="Landlord, vendor or employee" />
                            </label>
                            <label className="block">
                                <span className="mb-1.5 block text-sm font-medium text-[var(--text-secondary)]">Bill / reference no. (optional)</span>
                                <input value={form.referenceNumber} onChange={(e) => setForm((f) => ({ ...f, referenceNumber: e.target.value }))} className="input-shell w-full" />
                            </label>
                            <div className="block">
                                <span className="mb-1.5 block text-sm font-medium text-[var(--text-secondary)]">Is it paid?</span>
                                <div className="inline-flex rounded-xl border border-[var(--border)] bg-white p-1" role="radiogroup" aria-label="Payment status">
                                    {(['paid', 'unpaid'] as const).map((value) => (
                                        <button
                                            key={value}
                                            type="button"
                                            role="radio"
                                            aria-checked={form.status === value}
                                            onClick={() => setForm((f) => ({ ...f, status: value }))}
                                            className={`rounded-lg px-4 py-1.5 text-sm font-medium transition ${form.status === value ? 'bg-[var(--primary)] text-white' : 'text-[var(--text-secondary)] hover:text-[var(--text)]'}`}
                                        >
                                            {value === 'paid' ? 'Paid' : 'Unpaid'}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        </div>

                        {form.status === 'paid' && (
                            <div className="grid gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] p-3 md:grid-cols-2">
                                <label className="block">
                                    <span className="mb-1.5 block text-sm font-medium text-[var(--text-secondary)]">Paid on <span className="text-[var(--danger-fg)]">*</span></span>
                                    <input type="date" value={form.paidDate} onChange={(e) => setForm((f) => ({ ...f, paidDate: e.target.value }))} className="input-shell w-full" />
                                </label>
                                <label className="block">
                                    <span className="mb-1.5 block text-sm font-medium text-[var(--text-secondary)]">Paid by <span className="text-[var(--danger-fg)]">*</span></span>
                                    <select
                                        value={form.paymentMethodId || (paymentMethods.find((m) => m.code === form.paymentMethod)?.id ?? form.paymentMethod)}
                                        onChange={(e) => {
                                            const selected = paymentMethods.find((m) => m.id === e.target.value);
                                            const code = (selected?.code ?? e.target.value) as CompanyExpensePaymentMethod;
                                            setForm((f) => ({
                                                ...f,
                                                paymentMethodId: selected?.id ?? '',
                                                paymentMethod: PAYMENT_METHODS.some((m) => m.value === code) ? code : 'other',
                                            }));
                                        }}
                                        className="input-shell w-full"
                                    >
                                        {/* Keep the saved method visible when the company has no active master row for it. */}
                                        {paymentMethods.length > 0 && !paymentMethods.some((m) => m.id === form.paymentMethodId || m.code === form.paymentMethod) && (
                                            <option value={form.paymentMethodId || form.paymentMethod}>{methodLabel(form.paymentMethod)}</option>
                                        )}
                                        {paymentMethods.length === 0
                                            ? PAYMENT_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)
                                            : paymentMethods.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                                    </select>
                                </label>
                            </div>
                        )}

                        <label className="block">
                            <span className="mb-1.5 block text-sm font-medium text-[var(--text-secondary)]">Notes (optional)</span>
                            <textarea rows={2} value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} className="input-shell w-full resize-none" />
                        </label>

                        {editingPaid && (
                            <VoidReasonField
                                value={form.reason}
                                onChange={(reason) => setForm((f) => ({ ...f, reason }))}
                                label="Reason for the change (required, this expense is already paid)"
                                placeholder="For example: wrong amount, paid by UPI not cash"
                            />
                        )}

                        <div className="flex justify-end gap-2 border-t border-[var(--border)] pt-4">
                            <AppButton variant="secondary" onClick={() => setModalOpen(false)}>Close</AppButton>
                            <AppButton onClick={handleSave} disabled={saving}>{saving ? 'Saving…' : editing ? 'Save changes' : 'Add expense'}</AppButton>
                        </div>
                    </div>
                </Modal>
            )}

            <ConfirmDialog
                open={!!cancelId}
                title="Cancel this office & general expense?"
                message={(
                    <>
                        <p>The expense stays in the history marked as cancelled and no longer counts in the totals. It cannot be changed again.</p>
                        <VoidReasonField value={cancelReason} onChange={setCancelReason} />
                    </>
                )}
                danger
                confirmLabel="Cancel expense"
                cancelLabel="Keep expense"
                onConfirm={handleCancel}
                onCancel={() => { setCancelId(null); setCancelReason(''); }}
            />
        </div>
    );
}
