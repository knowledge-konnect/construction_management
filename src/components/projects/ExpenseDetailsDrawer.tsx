import { formatDate, formatINR } from '@/lib/utils';
import ConfirmDialog from '@/components/ConfirmDialog';
import VoidReasonField from '@/components/VoidReasonField';
import ExpenseBillFiles from '@/components/projects/ExpenseBillFiles';
import { AppButton, Modal, StatusPill } from '@/components/ui/DesignSystem';
import { useToast } from '@/context/ToastContext';
import {
    deleteProjectExpensePaymentResult,
    listProjectExpensePayments,
    updateProjectExpensePaymentResult,
    type ProjectExpensePaymentRecord,
    type ProjectExpenseRecord,
} from '@/services/projectCost.service';
import { Ban, CreditCard, Pencil } from 'lucide-react';
import { useEffect, useState } from 'react';

function formatCurrency(value: number) {
    return formatINR(Number(value ?? 0));
}

const METHOD_LABELS: Record<string, string> = { cash: 'Cash', upi: 'UPI', bank_transfer: 'Bank transfer', cheque: 'Cheque', other: 'Other' };

type Props = {
    expense: ProjectExpenseRecord;
    onClose: () => void;
    /** Called after a payment was changed or cancelled, so the list can reload paid and balance figures. */
    onChanged: () => void | Promise<void>;
    onRecordPayment: (expense: ProjectExpenseRecord) => void;
    onEdit: (expense: ProjectExpenseRecord) => void;
    onVoid: (expense: ProjectExpenseRecord) => void;
    /** Bumped by the page after a new payment is recorded, to reload the history. */
    refreshKey?: number;
};

/**
 * Details of one project expense. For a supplier bill: the bill, what is paid and due, and the full payment
 * history, including cancelled payments with their reason. A recorded payment can be corrected or cancelled,
 * always with a reason; both are kept in the expense audit log.
 */
export default function ExpenseDetailsDrawer({ expense, onClose, onChanged, onRecordPayment, onEdit, onVoid, refreshKey = 0 }: Props) {
    const { push } = useToast();
    const isSupplier = expense.expenseType === 'supplier_bill';
    const isVoid = expense.status === 'void';
    const [payments, setPayments] = useState<ProjectExpensePaymentRecord[]>([]);
    const [loading, setLoading] = useState(isSupplier);
    const [editing, setEditing] = useState<ProjectExpensePaymentRecord | null>(null);
    const [editForm, setEditForm] = useState({ amount: '', paymentDate: '', referenceNumber: '', notes: '', reason: '' });
    const [savingEdit, setSavingEdit] = useState(false);
    const [cancelling, setCancelling] = useState<ProjectExpensePaymentRecord | null>(null);
    const [cancelReason, setCancelReason] = useState('');

    const loadPayments = async () => {
        if (!isSupplier) return;
        setLoading(true);
        setPayments(await listProjectExpensePayments(expense.id));
        setLoading(false);
    };

    useEffect(() => { void loadPayments(); }, [expense.id, refreshKey]);

    const paid = expense.paidAmount ?? payments.filter((p) => !p.voidedAt).reduce((sum, p) => sum + Number(p.amount ?? 0), 0);
    const outstanding = isVoid ? 0 : expense.outstandingAmount ?? Math.max(0, Number(expense.billAmount ?? 0) - paid);
    const canRecordPayment = isSupplier && !isVoid && outstanding > 0;
    const activePaymentCount = payments.filter((p) => !p.voidedAt).length;

    const startEdit = (payment: ProjectExpensePaymentRecord) => {
        setEditing(payment);
        setEditForm({
            amount: String(payment.amount ?? ''),
            paymentDate: payment.paymentDate ?? '',
            referenceNumber: payment.referenceNumber ?? '',
            notes: payment.notes ?? '',
            reason: '',
        });
    };

    const saveEdit = async () => {
        if (!editing) return;
        const amount = Number(editForm.amount || 0);
        if (!(amount > 0)) { push('error', 'Enter a payment amount greater than zero.'); return; }
        if (!editForm.paymentDate) { push('error', 'Select the payment date.'); return; }
        if (!editForm.reason.trim()) { push('error', 'Enter a reason for this change.'); return; }

        const changes: Record<string, unknown> = {};
        if (amount !== Number(editing.amount)) changes.amount = amount;
        if (editForm.paymentDate !== (editing.paymentDate ?? '')) changes.paymentDate = editForm.paymentDate;
        if (editForm.referenceNumber !== (editing.referenceNumber ?? '')) changes.referenceNumber = editForm.referenceNumber || null;
        if (editForm.notes !== (editing.notes ?? '')) changes.notes = editForm.notes || null;
        if (Object.keys(changes).length === 0) { setEditing(null); return; }

        setSavingEdit(true);
        const result = await updateProjectExpensePaymentResult(editing.id, changes, editForm.reason.trim());
        setSavingEdit(false);
        if (!result.ok) { push('error', result.error || 'We could not update this payment right now.'); return; }
        push('success', 'Payment updated.');
        setEditing(null);
        await Promise.all([loadPayments(), onChanged()]);
    };

    const confirmCancel = async () => {
        if (!cancelling) return;
        if (!cancelReason.trim()) { push('error', 'Enter a reason before cancelling.'); return; }
        const result = await deleteProjectExpensePaymentResult(cancelling.id, cancelReason.trim());
        setCancelling(null);
        setCancelReason('');
        if (!result.ok) { push('error', result.error || 'We could not cancel this payment right now.'); return; }
        push('success', 'Payment cancelled. It stays in the history.');
        await Promise.all([loadPayments(), onChanged()]);
    };

    const statusLabel = expense.status === 'paid' ? 'Paid' : expense.status === 'partially_paid' ? 'Partially paid' : isVoid ? 'Cancelled' : 'Unpaid';
    const statusTone = expense.status === 'paid' ? 'success' : expense.status === 'partially_paid' ? 'warning' : isVoid ? 'neutral' : 'info';

    return (
        <Modal eyebrow={isSupplier ? 'Supplier bill' : 'Direct expense'} title={expense.description || (isSupplier ? 'Supplier bill' : 'Expense')} onClose={onClose} size="xl">
            <div className="space-y-5">
                <div className="flex flex-wrap items-center gap-2">
                    <StatusPill label={statusLabel} tone={statusTone as any} />
                    <span className="text-sm text-[var(--text-muted)]">{expense.projectName || expense.projectNumber || 'Project'}</span>
                </div>

                <dl className="grid gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] p-4 text-sm sm:grid-cols-2">
                    <div><dt className="text-[var(--text-muted)]">Category</dt><dd className="font-medium text-[var(--text)]">{expense.category || '—'}</dd></div>
                    <div><dt className="text-[var(--text-muted)]">{isSupplier ? 'Bill date' : 'Expense date'}</dt><dd className="font-medium text-[var(--text)]">{expense.billDate ? formatDate(expense.billDate) : '—'}</dd></div>
                    {isSupplier ? (
                        <>
                            <div><dt className="text-[var(--text-muted)]">Supplier</dt><dd className="font-medium text-[var(--text)]">{expense.supplierName || '—'}</dd></div>
                            <div><dt className="text-[var(--text-muted)]">Supplier bill no.</dt><dd className="font-medium text-[var(--text)]">{expense.supplierBillNumber || '—'}</dd></div>
                            <div><dt className="text-[var(--text-muted)]">Due date</dt><dd className="font-medium text-[var(--text)]">{expense.dueDate ? formatDate(expense.dueDate) : '—'}</dd></div>
                        </>
                    ) : expense.supplierBillNumber ? (
                        <div><dt className="text-[var(--text-muted)]">Bill no.</dt><dd className="font-medium text-[var(--text)]">{expense.supplierBillNumber}</dd></div>
                    ) : null}
                </dl>

                <div className="grid gap-3 sm:grid-cols-3">
                    <div className="rounded-xl border border-[var(--border)] p-3">
                        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">{isSupplier ? 'Bill amount' : 'Amount'}</p>
                        <p className="mt-1 text-lg font-semibold tabular-nums text-[var(--text)]">{formatCurrency(expense.billAmount)}</p>
                        {expense.gstAmount ? <p className="mt-0.5 text-xs text-[var(--text-muted)]">GST {formatCurrency(expense.gstAmount)}{expense.gstClaim ? ', claimed back' : ''}</p> : null}
                    </div>
                    <div className="rounded-xl border border-[var(--border)] p-3">
                        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">Paid</p>
                        <p className="mt-1 text-lg font-semibold tabular-nums text-[var(--success-fg)]">{formatCurrency(isVoid ? 0 : paid)}</p>
                    </div>
                    <div className="rounded-xl border border-[var(--border)] p-3">
                        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">{isSupplier ? 'Pending to Supplier' : 'Unpaid'}</p>
                        <p className="mt-1 text-lg font-semibold tabular-nums text-[var(--text)]">{formatCurrency(outstanding)}</p>
                    </div>
                </div>

                <ExpenseBillFiles expense={expense} locked={isVoid} />

                {!isSupplier && (
                    <p className="text-sm text-[var(--text-muted)]">
                        A direct expense is either paid in full or unpaid. For part payments to a supplier, record a supplier bill instead.
                    </p>
                )}

                {isSupplier && (
                    <section>
                        <div className="mb-2 flex items-center justify-between gap-3">
                            <h3 className="text-sm font-semibold text-[var(--text)]">Payment history</h3>
                            {canRecordPayment && (
                                <AppButton variant="outline" className="!min-h-[32px] !px-2.5 !py-1 text-xs" onClick={() => onRecordPayment(expense)}>
                                    <CreditCard className="h-3.5 w-3.5" />
                                    Record payment
                                </AppButton>
                            )}
                        </div>
                        {loading ? (
                            <p className="text-sm text-[var(--text-muted)]">Loading payments…</p>
                        ) : payments.length === 0 ? (
                            <p className="rounded-xl border border-dashed border-[var(--border)] p-4 text-sm text-[var(--text-muted)]">No payments recorded for this bill yet.</p>
                        ) : (
                            <ul className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">
                                {payments.map((payment) => {
                                    const voided = Boolean(payment.voidedAt);
                                    return (
                                        <li key={payment.id} className={`flex flex-wrap items-start justify-between gap-3 px-4 py-3 text-sm ${voided ? 'bg-[var(--surface-soft)] text-[var(--text-muted)]' : ''}`}>
                                            <div className="min-w-0">
                                                <p className={`font-semibold tabular-nums ${voided ? 'line-through' : 'text-[var(--text)]'}`}>{formatCurrency(payment.amount)}</p>
                                                <p className="text-xs text-[var(--text-muted)]">
                                                    {payment.paymentDate ? formatDate(payment.paymentDate) : '—'} · {METHOD_LABELS[payment.paymentMethod] ?? payment.paymentMethod}
                                                    {payment.referenceNumber ? ` · Ref ${payment.referenceNumber}` : ''}
                                                </p>
                                                {payment.notes ? <p className="mt-0.5 text-xs">{payment.notes}</p> : null}
                                                {voided ? <p className="mt-0.5 text-xs">Cancelled{payment.voidReason ? `: ${payment.voidReason}` : ''}</p> : null}
                                            </div>
                                            {voided ? (
                                                <StatusPill label="Cancelled" tone="neutral" />
                                            ) : !isVoid ? (
                                                <div className="flex gap-1.5">
                                                    <AppButton variant="secondary" className="!min-h-[30px] !px-2 !py-1 text-xs" onClick={() => startEdit(payment)}>
                                                        <Pencil className="h-3.5 w-3.5" /> Edit
                                                    </AppButton>
                                                    <AppButton variant="secondary" className="!min-h-[30px] !px-2 !py-1 text-xs" onClick={() => setCancelling(payment)}>
                                                        <Ban className="h-3.5 w-3.5" /> Cancel
                                                    </AppButton>
                                                </div>
                                            ) : null}
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </section>
                )}

                {editing && (
                    <section className="space-y-3 rounded-xl border border-[var(--border)] p-4">
                        <h3 className="text-sm font-semibold text-[var(--text)]">Correct payment</h3>
                        <div className="grid gap-3 sm:grid-cols-2">
                            <label className="block text-sm">
                                <span className="mb-1 block text-xs text-[var(--text-muted)]">Amount</span>
                                <input type="number" min="0" step="0.01" value={editForm.amount} onChange={(e) => setEditForm((f) => ({ ...f, amount: e.target.value }))} className="input-shell w-full" />
                            </label>
                            <label className="block text-sm">
                                <span className="mb-1 block text-xs text-[var(--text-muted)]">Payment date</span>
                                <input type="date" value={editForm.paymentDate} onChange={(e) => setEditForm((f) => ({ ...f, paymentDate: e.target.value }))} className="input-shell w-full" />
                            </label>
                            <label className="block text-sm">
                                <span className="mb-1 block text-xs text-[var(--text-muted)]">Reference no.</span>
                                <input value={editForm.referenceNumber} onChange={(e) => setEditForm((f) => ({ ...f, referenceNumber: e.target.value }))} className="input-shell w-full" />
                            </label>
                            <label className="block text-sm">
                                <span className="mb-1 block text-xs text-[var(--text-muted)]">Notes</span>
                                <input value={editForm.notes} onChange={(e) => setEditForm((f) => ({ ...f, notes: e.target.value }))} className="input-shell w-full" />
                            </label>
                        </div>
                        <VoidReasonField value={editForm.reason} onChange={(reason) => setEditForm((f) => ({ ...f, reason }))} label="Reason for the change (required)" placeholder="For example: wrong amount entered, date corrected" />
                        <div className="flex justify-end gap-2">
                            <AppButton variant="secondary" onClick={() => setEditing(null)}>Discard</AppButton>
                            <AppButton onClick={saveEdit} disabled={savingEdit}>{savingEdit ? 'Saving…' : 'Save change'}</AppButton>
                        </div>
                    </section>
                )}

                {!isVoid && (
                    <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--border)] pt-4">
                        <AppButton variant="secondary" onClick={() => onEdit(expense)}>
                            <Pencil className="h-4 w-4" /> Edit {isSupplier ? 'bill' : 'expense'}
                        </AppButton>
                        <AppButton
                            variant="secondary"
                            onClick={() => onVoid(expense)}
                            disabled={activePaymentCount > 0}
                            title={activePaymentCount > 0 ? 'Cancel the payments on this bill first.' : undefined}
                        >
                            <Ban className="h-4 w-4" /> Cancel {isSupplier ? 'bill' : 'expense'}
                        </AppButton>
                    </div>
                )}
                {!isVoid && activePaymentCount > 0 && (
                    <p className="text-right text-xs text-[var(--text-muted)]">This bill has payments. Cancel the payments first, then cancel the bill.</p>
                )}
            </div>

            <ConfirmDialog
                open={!!cancelling}
                title="Cancel this payment?"
                message={(
                    <>
                        <p>The payment stays in the history marked as cancelled, and the bill balance goes back up by {formatCurrency(cancelling?.amount ?? 0)}. A cancelled payment cannot be changed again.</p>
                        <VoidReasonField value={cancelReason} onChange={setCancelReason} />
                    </>
                )}
                danger
                confirmLabel="Cancel payment"
                cancelLabel="Keep payment"
                onConfirm={confirmCancel}
                onCancel={() => { setCancelling(null); setCancelReason(''); }}
            />
        </Modal>
    );
}
