import ConfirmDialog from '@/components/ConfirmDialog';
import DataTable, { CellText, RowActionButton, RowActions, type Column } from '@/components/ui/DataTable';
import { AppButton, EmptyState, Modal, PremiumCard } from '@/components/ui/DesignSystem';
import { useToast } from '@/context/ToastContext';
import { formatDate, formatINR } from '@/lib/utils';
import { createProjectReceipt, deleteProjectReceipt, listProjectReceipts, updateProjectReceipt, type ProjectReceiptPaymentMethod, type ProjectReceiptRecord } from '@/services/projectCost.service';
import { CalendarClock, MessageCircle, Pencil, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Field, asInputDate, inputClass, parseNumber, receiptMethods } from './shared';

export function ProjectReceiptPanel({ projectId, customerMobile, projectName, readOnly = false }: { projectId: string; customerMobile?: string | null; projectName?: string; readOnly?: boolean }) {
    const [receipts, setReceipts] = useState<ProjectReceiptRecord[]>([]);
    const [loading, setLoading] = useState(true);
    const [modalOpen, setModalOpen] = useState(false);
    const [editing, setEditing] = useState<ProjectReceiptRecord | null>(null);
    const [deleteId, setDeleteId] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [form, setForm] = useState({
        receiptNumber: '',
        amount: '',
        paymentMethod: 'cash' as ProjectReceiptPaymentMethod,
        receivedDate: '',
        referenceNumber: '',
        notes: '',
    });
    const { push } = useToast();

    const loadReceipts = async () => {
        setLoading(true);
        setReceipts(await listProjectReceipts(projectId));
        setLoading(false);
    };

    useEffect(() => {
        void loadReceipts();
    }, [projectId]);

    const openCreate = () => {
        setEditing(null);
        setForm({ receiptNumber: `RCP-${Date.now()}`, amount: '', paymentMethod: 'cash', receivedDate: '', referenceNumber: '', notes: '' });
        setModalOpen(true);
    };

    const openEdit = (receipt: ProjectReceiptRecord) => {
        setEditing(receipt);
        setForm({
            receiptNumber: receipt.receiptNumber,
            amount: String(receipt.amount ?? ''),
            paymentMethod: receipt.paymentMethod,
            receivedDate: asInputDate(receipt.receivedDate),
            referenceNumber: receipt.referenceNumber || '',
            notes: receipt.notes || '',
        });
        setModalOpen(true);
    };

    const handleSave = async (event: React.FormEvent) => {
        event.preventDefault();
        const amount = parseNumber(form.amount);
        if (amount === null || amount <= 0) {
            push('error', 'Amount must be greater than 0.');
            return;
        }
        if (!form.receiptNumber.trim()) {
            push('error', 'Receipt number is required.');
            return;
        }

        setSaving(true);
        const payload = {
            receiptNumber: form.receiptNumber.trim(),
            amount,
            paymentMethod: form.paymentMethod,
            receivedDate: form.receivedDate || null,
            referenceNumber: form.referenceNumber.trim() || null,
            notes: form.notes.trim() || null,
        };

        const result = editing
            ? await updateProjectReceipt(editing.id, payload)
            : await createProjectReceipt({ projectId, ...payload });
        setSaving(false);

        if (!result) {
            push('error', editing ? 'Could not update this receipt right now. Please try again.' : 'Could not create this receipt right now. Please try again.');
            return;
        }

        push('success', editing ? 'Receipt updated successfully.' : 'Receipt created successfully.');
        setModalOpen(false);
        await loadReceipts();
    };

    const handleDelete = async () => {
        if (!deleteId) return;
        const ok = await deleteProjectReceipt(deleteId);
        setDeleteId(null);
        if (!ok) {
            push('error', 'Could not delete this receipt right now. Please try again.');
            return;
        }
        push('success', 'Receipt deleted successfully.');
        await loadReceipts();
    };

    if (loading) return <div className="rounded-2xl border border-[var(--border)] bg-white p-6 text-sm text-[var(--text-muted)]">Loading payments received...</div>;

    const receiptActionsColumn: Column<ProjectReceiptRecord> = {
        key: 'actions',
        header: 'Actions',
        kind: 'actions',
        cell: (receipt) => (
            <RowActions>
                <RowActionButton label="Edit" icon={<Pencil className="h-4 w-4" />} onClick={() => openEdit(receipt)} />
                <RowActionButton label="Delete" tone="danger" icon={<Trash2 className="h-4 w-4" />} onClick={() => setDeleteId(receipt.id)} />
            </RowActions>
        ),
    };

    const receiptsColumns: Column<ProjectReceiptRecord>[] = [
        { key: 'receipt', header: 'Receipt', cell: (receipt) => <span className="font-medium text-[var(--text)]">{receipt.receiptNumber}</span> },
        { key: 'date', header: 'Date', cell: (receipt) => <CellText>{receipt.receivedDate ? formatDate(receipt.receivedDate) : '-'}</CellText> },
        { key: 'method', header: 'Method', cell: (receipt) => <CellText>{receipt.paymentMethod}</CellText> },
        { key: 'amount', header: 'Amount', align: 'right', cell: (receipt) => <span className="font-medium text-[var(--text)]">{formatINR(Number(receipt.amount ?? 0))}</span> },
        ...(!readOnly ? [receiptActionsColumn] : []),
    ];

    return (
        <>
            <PremiumCard className="p-5">
                <div className="flex items-center justify-between gap-3">
                    <div>
                        <p className="text-base font-semibold text-[var(--text)]">Payments received</p>
                        <p className="mt-1 text-sm text-[var(--text-muted)]">{readOnly ? 'Read-only view.' : 'Customer receipts and payment references.'}</p>
                    </div>
                    <div className="flex items-center gap-2">
                        {!readOnly && <AppButton variant="primary" onClick={openCreate}><Plus className="h-4 w-4" /> Add receipt</AppButton>}
                        {!readOnly && customerMobile ? (
                            <a href={`https://wa.me/${customerMobile}?text=${encodeURIComponent(`Project: ${projectName || 'Project'}\nPayment received summary\nTotal collected: ${formatINR(receipts.reduce((sum, item) => sum + Number(item.amount ?? 0), 0))}`)}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-xl border border-[var(--success-border)] bg-[var(--success-soft)] px-3 py-2 text-sm font-medium text-[var(--success-fg)]">
                                <MessageCircle className="h-4 w-4" /> Share summary
                            </a>
                        ) : null}
                    </div>
                </div>

                {receipts.length === 0 ? (
                    <div className="mt-4"><EmptyState icon={<CalendarClock className="h-5 w-5" />} title="No payments recorded" description="Add customer receipts for this project." /></div>
                ) : (
                    <DataTable className="mt-4" caption="Receipts" columns={receiptsColumns} rows={receipts} rowKey={(receipt) => String(receipt.id)} />
                )}
            </PremiumCard>

            {!readOnly && modalOpen && (
                <Modal eyebrow="Receipt" title={editing ? 'Edit receipt' : 'Add receipt'} onClose={() => setModalOpen(false)} size="lg">
                    <form onSubmit={handleSave} className="space-y-4">
                        <div className="grid gap-3 md:grid-cols-2">
                            <Field label="Receipt number" required>
                                <input className={inputClass} value={form.receiptNumber} onChange={(event) => setForm((prev) => ({ ...prev, receiptNumber: event.target.value }))} />
                            </Field>
                            <Field label="Amount" required>
                                <input type="number" min="0" step="0.01" className={inputClass} value={form.amount} onChange={(event) => setForm((prev) => ({ ...prev, amount: event.target.value }))} />
                            </Field>
                            <Field label="Payment method">
                                <select className={inputClass} value={form.paymentMethod} onChange={(event) => setForm((prev) => ({ ...prev, paymentMethod: event.target.value as ProjectReceiptPaymentMethod }))}>
                                    {receiptMethods.map((method) => <option key={method} value={method}>{method}</option>)}
                                </select>
                            </Field>
                            <Field label="Received date">
                                <input type="date" className={inputClass} value={form.receivedDate} onChange={(event) => setForm((prev) => ({ ...prev, receivedDate: event.target.value }))} />
                            </Field>
                            <Field label="Reference number">
                                <input className={inputClass} value={form.referenceNumber} onChange={(event) => setForm((prev) => ({ ...prev, referenceNumber: event.target.value }))} />
                            </Field>
                            <Field label="Notes">
                                <textarea className={`${inputClass} min-h-[96px]`} value={form.notes} onChange={(event) => setForm((prev) => ({ ...prev, notes: event.target.value }))} />
                            </Field>
                        </div>

                        <div className="flex justify-end gap-2 pt-1">
                            <AppButton variant="secondary" onClick={() => setModalOpen(false)}>Cancel</AppButton>
                            <AppButton type="submit" disabled={saving}>{saving ? 'Saving...' : editing ? 'Save changes' : 'Add receipt'}</AppButton>
                        </div>
                    </form>
                </Modal>
            )}

            <ConfirmDialog
                open={!!deleteId}
                title="Delete receipt?"
                message="This will remove the selected receipt from project records."
                danger
                confirmLabel="Delete receipt"
                onConfirm={handleDelete}
                onCancel={() => setDeleteId(null)}
            />
        </>
    );
}
