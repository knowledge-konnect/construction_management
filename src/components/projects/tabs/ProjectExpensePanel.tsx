import ConfirmDialog from '@/components/ConfirmDialog';
import DataTable, { CellText, RowActionButton, RowActions, type Column } from '@/components/ui/DataTable';
import { AppButton, EmptyState, Modal, PremiumCard, StatusPill } from '@/components/ui/DesignSystem';
import { useToast } from '@/context/ToastContext';
import { formatINR } from '@/lib/utils';
import { createProjectExpense, deleteProjectExpense, listProjectExpenses, updateProjectExpense, type ProjectExpenseRecord, type ProjectExpenseStatus } from '@/services/projectCost.service';
import { FileText, Pencil, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Field, expenseStatuses, inputClass, parseNumber } from './shared';

export function ProjectExpensePanel({ projectId, readOnly = false }: { projectId: string; readOnly?: boolean }) {
    const [expenses, setExpenses] = useState<ProjectExpenseRecord[]>([]);
    const [loading, setLoading] = useState(true);
    const [modalOpen, setModalOpen] = useState(false);
    const [editing, setEditing] = useState<ProjectExpenseRecord | null>(null);
    const [deleteId, setDeleteId] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [form, setForm] = useState({
        supplierName: '',
        category: 'General',
        description: 'Supplier expense',
        billAmount: '',
        status: 'unpaid' as ProjectExpenseStatus,
    });
    const { push } = useToast();

    const loadExpenses = async () => {
        setLoading(true);
        setExpenses(await listProjectExpenses(projectId));
        setLoading(false);
    };

    useEffect(() => {
        void loadExpenses();
    }, [projectId]);

    const openCreate = () => {
        setEditing(null);
        setForm({ supplierName: '', category: 'General', description: 'Supplier expense', billAmount: '', status: 'unpaid' });
        setModalOpen(true);
    };

    const openEdit = (expense: ProjectExpenseRecord) => {
        setEditing(expense);
        setForm({
            supplierName: expense.supplierName || '',
            category: expense.category || 'General',
            description: expense.description || '',
            billAmount: String(expense.billAmount ?? ''),
            status: expense.status,
        });
        setModalOpen(true);
    };

    const handleSave = async (event: React.FormEvent) => {
        event.preventDefault();
        const billAmount = parseNumber(form.billAmount);
        if (billAmount === null || billAmount <= 0) {
            push('error', 'Bill amount must be greater than 0.');
            return;
        }
        if (!form.category.trim()) {
            push('error', 'Category is required.');
            return;
        }

        setSaving(true);
        const payload = {
            supplierName: form.supplierName.trim() || null,
            category: form.category.trim(),
            description: form.description.trim() || 'Supplier expense',
            billAmount,
            status: form.status,
        };

        const result = editing
            ? await updateProjectExpense(editing.id, payload)
            : await createProjectExpense({ projectId, ...payload });
        setSaving(false);

        if (!result) {
            push('error', editing ? 'Could not update this expense right now. Please try again.' : 'Could not create this expense right now. Please try again.');
            return;
        }
        push('success', editing ? 'Expense updated successfully.' : 'Expense created successfully.');
        setModalOpen(false);
        await loadExpenses();
    };

    const handleDelete = async () => {
        if (!deleteId) return;
        const ok = await deleteProjectExpense(deleteId);
        setDeleteId(null);
        if (!ok) {
            push('error', 'Could not delete this expense right now. Please try again.');
            return;
        }
        push('success', 'Expense deleted successfully.');
        await loadExpenses();
    };

    if (loading) return <div className="rounded-2xl border border-[var(--border)] bg-white p-6 text-sm text-[var(--text-muted)]">Loading expenses...</div>;

    const expenseActionsColumn: Column<ProjectExpenseRecord> = {
        key: 'actions',
        header: 'Actions',
        kind: 'actions',
        cell: (expense) => (
            <RowActions>
                <RowActionButton label="Edit" icon={<Pencil className="h-4 w-4" />} onClick={() => openEdit(expense)} />
                <RowActionButton label="Delete" tone="danger" icon={<Trash2 className="h-4 w-4" />} onClick={() => setDeleteId(expense.id)} />
            </RowActions>
        ),
    };

    const expensesColumns: Column<ProjectExpenseRecord>[] = [
        { key: 'supplier', header: 'Supplier', cell: (expense) => <span className="font-medium text-[var(--text)]">{expense.supplierName || 'Unassigned'}</span> },
        { key: 'category', header: 'Category', cell: (expense) => <CellText>{expense.category || 'General'}</CellText> },
        { key: 'amount', header: 'Amount', align: 'right', cell: (expense) => <>{formatINR(Number(expense.billAmount ?? 0))}</> },
        { key: 'status', header: 'Status', cell: (expense) => <StatusPill label={expense.status} tone={expense.status === 'paid' ? 'success' : expense.status === 'partially_paid' ? 'info' : expense.status === 'void' ? 'warning' : 'neutral'} /> },
        ...(!readOnly ? [expenseActionsColumn] : []),
    ];

    return (
        <>
            <PremiumCard className="p-5">
                <div className="flex items-center justify-between gap-3">
                    <div>
                        <p className="text-base font-semibold text-[var(--text)]">Expenses</p>
                        <p className="mt-1 text-sm text-[var(--text-muted)]">{readOnly ? 'Read-only view.' : 'Supplier bills and internal costs.'}</p>
                    </div>
                    {!readOnly && <AppButton variant="primary" onClick={openCreate}><Plus className="h-4 w-4" /> Add expense</AppButton>}
                </div>

                {expenses.length === 0 ? (
                    <div className="mt-4"><EmptyState icon={<FileText className="h-5 w-5" />} title="No expenses logged" description="Keep the supplier bills and site expenses tracked against this project." /></div>
                ) : (
                    <DataTable className="mt-4" caption="Expenses" columns={expensesColumns} rows={expenses} rowKey={(expense) => String(expense.id)} />
                )}
            </PremiumCard>

            {!readOnly && modalOpen && (
                <Modal eyebrow="Expense" title={editing ? 'Edit expense' : 'Add expense'} onClose={() => setModalOpen(false)} size="lg">
                    <form onSubmit={handleSave} className="space-y-4">
                        <div className="grid gap-3 md:grid-cols-2">
                            <Field label="Supplier">
                                <input className={inputClass} value={form.supplierName} onChange={(event) => setForm((prev) => ({ ...prev, supplierName: event.target.value }))} />
                            </Field>
                            <Field label="Category" required>
                                <input className={inputClass} value={form.category} onChange={(event) => setForm((prev) => ({ ...prev, category: event.target.value }))} />
                            </Field>
                            <Field label="Amount" required>
                                <input type="number" min="0" step="0.01" className={inputClass} value={form.billAmount} onChange={(event) => setForm((prev) => ({ ...prev, billAmount: event.target.value }))} />
                            </Field>
                            <Field label="Status">
                                <select className={inputClass} value={form.status} onChange={(event) => setForm((prev) => ({ ...prev, status: event.target.value as ProjectExpenseStatus }))}>
                                    {expenseStatuses.map((status) => <option key={status} value={status}>{status}</option>)}
                                </select>
                            </Field>
                            <Field label="Description">
                                <textarea className={`${inputClass} min-h-[96px]`} value={form.description} onChange={(event) => setForm((prev) => ({ ...prev, description: event.target.value }))} />
                            </Field>
                        </div>

                        <div className="flex justify-end gap-2 pt-1">
                            <AppButton variant="secondary" onClick={() => setModalOpen(false)}>Cancel</AppButton>
                            <AppButton type="submit" disabled={saving}>{saving ? 'Saving...' : editing ? 'Save changes' : 'Add expense'}</AppButton>
                        </div>
                    </form>
                </Modal>
            )}

            <ConfirmDialog
                open={!!deleteId}
                title="Delete expense?"
                message="This will remove the selected expense record from this project."
                danger
                confirmLabel="Delete expense"
                onConfirm={handleDelete}
                onCancel={() => setDeleteId(null)}
            />
        </>
    );
}
