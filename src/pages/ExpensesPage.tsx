import { formatDate, formatINR } from '@/lib/utils';
import ConfirmDialog from '@/components/ConfirmDialog';
import ExpenseDetailsDrawer from '@/components/projects/ExpenseDetailsDrawer';
import VoidReasonField from '@/components/VoidReasonField';
import NamePicker from '@/components/ui/NamePicker';
import { AppButton, Modal, PageHeader, PremiumCard, StatusPill } from '@/components/ui/DesignSystem';
import DataTable, { CellStack, CellText, RowActionButton, RowActions, type Column } from '@/components/ui/DataTable';
import RowMenu from '@/components/ui/RowMenu';
import { findSameBill } from '@/lib/sameBill';
import { gstChoiceOf, gstInside, type GstChoice } from '@/lib/billGst';
import { useCompany } from '@/context/CompanyContext';
import { useToast } from '@/context/ToastContext';
import { todayISODate } from '@/lib/defaults';
import { listMasterData, type MasterItem } from '@/services/masterData.service';
import { listParties, type PartyRecord } from '@/services/party.service';
import type { ProjectRecord } from '@/services/project.service';
import { listProjects } from '@/services/project.service';
import {
    createProjectExpensePaymentResult,
    createProjectExpenseResult,
    deleteProjectExpenseResult,
    listAllProjectExpensesResult,
    listProjectExpenses,
    type ProjectExpenseRecord,
    type ProjectExpenseType,
    updateProjectExpenseResult
} from '@/services/projectCost.service';
import { CreditCard, Eye, Pencil, Plus, ReceiptText, Trash2, TrendingUp, WalletCards, Wallet } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';

function formatCurrency(value: number) {
    return formatINR(Number(value ?? 0));
}

const emptyForm = {
    projectId: '',
    expenseType: 'direct' as ProjectExpenseType,
    category: 'Materials',
    description: '',
    supplierPartyId: '',
    supplierName: '',
    supplierBillNumber: '',
    billDate: '',
    dueDate: '',
    billAmount: '',
    gstChoice: '0' as GstChoice,
    gstTyped: '', // only for 'other'
    gstClaim: true,
    status: 'unpaid' as 'unpaid' | 'partially_paid' | 'paid' | 'void',
    visibilityStatus: 'internal' as 'internal' | 'published',
};

const emptyPaymentForm = {
    amount: '',
    paymentDate: '',
    paymentMethodId: '',
    paymentMethod: 'cash' as 'cash' | 'upi' | 'bank_transfer' | 'cheque' | 'other',
    referenceNumber: '',
    notes: '',
};

export default function ExpensesPage() {
    const { company } = useCompany();
    const { push } = useToast();
    const [searchParams, setSearchParams] = useSearchParams();
    const [sameBill, setSameBill] = useState<ProjectExpenseRecord | null>(null);
    const [expenses, setExpenses] = useState<ProjectExpenseRecord[]>([]);
    const [projects, setProjects] = useState<ProjectRecord[]>([]);
    const [loading, setLoading] = useState(true);
    const location = useLocation();
    const navigate = useNavigate();
    // After a project was added for an expense, the form opens again with it
    const [newForProject, setNewForProject] = useState(() => (location.state as { newProjectId?: string } | null)?.newProjectId ?? null);
    // A bill started from a purchase order. Kept here because the address updates below drop the navigation state.
    const [startingBill, setStartingBill] = useState(() => (location.state as { newBill?: Pick<typeof emptyForm, 'supplierPartyId' | 'supplierName' | 'billAmount' | 'description'> & { purchaseOrderId: string } } | null)?.newBill ?? null);
    const [purchaseOrderId, setPurchaseOrderId] = useState<string | null>(null); // the order the new bill is for
    const [modalOpen, setModalOpen] = useState(false);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [deleteId, setDeleteId] = useState<string | null>(null);
    const [voidReason, setVoidReason] = useState('');
    const [saving, setSaving] = useState(false);
    const [form, setForm] = useState(emptyForm);
    const resolveWorkflowFromParams = () => {
        const workflowParam = searchParams.get('workflow');
        if (workflowParam === 'all' || workflowParam === 'direct' || workflowParam === 'supplier') return workflowParam;
        return 'all';
    };
    const [workflow, setWorkflow] = useState<'all' | 'direct' | 'supplier'>(resolveWorkflowFromParams);
    const [expenseCategories, setExpenseCategories] = useState<MasterItem[]>([]);
    const [paymentMethods, setPaymentMethods] = useState<MasterItem[]>([]);
    const [showVoided, setShowVoided] = useState(false);
    const [statusAtModalOpen, setStatusAtModalOpen] = useState<'unpaid' | 'partially_paid' | 'paid' | 'void'>('unpaid');
    const [detailsExpenseId, setDetailsExpenseId] = useState<string | null>(null);
    const [paymentsRefreshKey, setPaymentsRefreshKey] = useState(0);
    const [availableSupplierContacts, setAvailableSupplierContacts] = useState<PartyRecord[]>([]);
    const [selectedSupplierContactId, setSelectedSupplierContactId] = useState('');
    const [paymentDialogExpenseId, setPaymentDialogExpenseId] = useState<string | null>(null);
    const [paymentForm, setPaymentForm] = useState(emptyPaymentForm);
    const [paymentSaving, setPaymentSaving] = useState(false);
    const [selectedProjectId, setSelectedProjectId] = useState(searchParams.get('projectId') ?? '');

    const hasGstNumber = Boolean(company?.settings.gstin?.trim());
    const gstAmount = form.gstChoice === 'other' ? Number(form.gstTyped || 0) : gstInside(Number(form.billAmount || 0), Number(form.gstChoice));

    const getPaidAmount = (expense: ProjectExpenseRecord) => {
        // The server computes paid and outstanding with the same rules as the reports (GET /api/project-expenses).
        if (expense.paidAmount !== undefined) return expense.paidAmount;
        if (expense.status === 'void') return 0;
        return expense.expenseType === 'direct' && expense.status === 'paid' ? Number(expense.billAmount ?? 0) : 0;
    };

    const getOutstandingAmount = (expense: ProjectExpenseRecord) => {
        if (expense.status === 'void') return 0;
        if (expense.outstandingAmount !== undefined) return expense.outstandingAmount;
        return Math.max(0, Number(expense.billAmount ?? 0) - getPaidAmount(expense));
    };

    const toIsoDate = (date: Date) => {
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    };

    const isValidDateInput = (value: string) => {
        if (!value) return true;
        return !Number.isNaN(new Date(value).getTime());
    };

    const refresh = async (projectFilter = selectedProjectId || undefined) => {
        if (!company) {
            setExpenses([]);
            setProjects([]);
            setLoading(false);
            return;
        }

        setLoading(true);
        const [billRows, projectRows, categoryRows, paymentMethodRows] = await Promise.all([
            listProjectExpenses(projectFilter),
            listProjects(),
            listMasterData('expenseCategories'),
            listMasterData('paymentMethods'),
        ]);

        setExpenses(billRows);
        setProjects(projectRows);
        setExpenseCategories(categoryRows);
        setPaymentMethods(paymentMethodRows);
        setLoading(false);
    };

    useEffect(() => {
        void refresh(selectedProjectId || undefined);
    }, [company?.companyId, selectedProjectId]);

    useEffect(() => {
        const projectId = searchParams.get('projectId') ?? '';
        const workflowParam = searchParams.get('workflow');
        setSelectedProjectId(projectId);
        if (workflowParam === 'all' || workflowParam === 'direct' || workflowParam === 'supplier') {
            setWorkflow(workflowParam);
        } else {
            setWorkflow('all');
        }
    }, [searchParams]);

    useEffect(() => {
        if (!selectedProjectId) return;
        // The project list loads after the page opens; clearing now would drop a ?projectId= link before it can match.
        if (projects.length === 0) return;
        if (projects.some((project) => project.id === selectedProjectId)) return;
        setSelectedProjectId('');
    }, [projects, selectedProjectId]);

    useEffect(() => {
        const next = new URLSearchParams(searchParams);
        if (selectedProjectId) next.set('projectId', selectedProjectId);
        else next.delete('projectId');
        next.set('workflow', workflow);
        setSearchParams(next, { replace: true });
    }, [selectedProjectId, workflow]);

    useEffect(() => {
        let active = true;
        const loadSupplierContacts = async () => {
            const contacts = await listParties(undefined, 'supplier', '', { activeOnly: true });
            if (!active) return;
            setAvailableSupplierContacts(contacts.filter((party) => party.isSupplier && party.isActive));
        };
        void loadSupplierContacts();
        return () => { active = false; };
    }, [company?.companyId, workflow]);

    const supplierExpenses = useMemo(() => expenses.filter((expense) => expense.expenseType === 'supplier_bill'), [expenses]);
    const directExpenses = useMemo(() => expenses.filter((expense) => expense.expenseType === 'direct'), [expenses]);
    const visibleExpenses = useMemo(() => {
        const rows = workflow === 'supplier' ? supplierExpenses : workflow === 'direct' ? directExpenses : expenses;
        const projectScopedRows = selectedProjectId ? rows.filter((expense) => expense.projectId === selectedProjectId) : rows;
        return showVoided ? projectScopedRows : projectScopedRows.filter((expense) => expense.status !== 'void');
    }, [workflow, supplierExpenses, directExpenses, expenses, showVoided, selectedProjectId]);

    const totals = useMemo(() => {
        const rows = visibleExpenses.filter((expense) => expense.status !== 'void');
        const totalBilled = rows.reduce((sum, expense) => sum + Number(expense.billAmount ?? 0), 0);
        const totalPaid = rows.reduce((sum, expense) => sum + getPaidAmount(expense), 0);
        const totalOutstanding = rows.reduce((sum, expense) => sum + getOutstandingAmount(expense), 0);
        return { totalBilled, totalPaid, totalOutstanding };
    }, [visibleExpenses]);

    const selectedExpense = useMemo(
        () => expenses.find((expense) => expense.id === paymentDialogExpenseId) ?? null,
        [expenses, paymentDialogExpenseId]
    );

    const detailsExpense = useMemo(
        () => expenses.find((expense) => expense.id === detailsExpenseId) ?? null,
        [expenses, detailsExpenseId]
    );
    const deleteExpense = useMemo(() => expenses.find((expense) => expense.id === deleteId) ?? null, [expenses, deleteId]);
    const deleteIsSupplier = deleteExpense?.expenseType === 'supplier_bill';

    const selectedExpensePaidAmount = selectedExpense ? getPaidAmount(selectedExpense) : 0;
    const selectedExpenseOutstandingAmount = selectedExpense ? getOutstandingAmount(selectedExpense) : 0;

    const chooseSupplier = (id: string, name?: string) => {
        setSelectedSupplierContactId(id);
        setForm((prev) => ({ ...prev, supplierPartyId: id, supplierName: name ?? prev.supplierName }));
    };

    const openCreateModal = () => {
        setEditingId(null);
        setPurchaseOrderId(null);
        setSelectedSupplierContactId('');
        setForm({
            ...emptyForm,
            projectId: selectedProjectId || (projects[0]?.id ?? ''),
            expenseType: workflow === 'supplier' ? 'supplier_bill' : 'direct',
            category: workflow === 'supplier' ? 'Materials' : 'Labour',
            billDate: todayISODate(),
            gstClaim: hasGstNumber,
            status: workflow === 'supplier' ? 'unpaid' : 'paid', // most small expenses are paid on the spot
        });
        setStatusAtModalOpen('unpaid');
        setModalOpen(true);
    };

    useEffect(() => {
        if (!newForProject || loading) return;
        setNewForProject(null);
        openCreateModal();
        setForm((prev) => ({ ...prev, projectId: newForProject }));
    }, [newForProject, loading]);

    useEffect(() => {
        if (!startingBill || loading) return;
        setStartingBill(null);
        openCreateModal();
        setSelectedSupplierContactId(startingBill.supplierPartyId);
        const { purchaseOrderId: orderId, ...bill } = startingBill;
        setPurchaseOrderId(orderId);
        setForm((prev) => ({ ...prev, ...bill, expenseType: 'supplier_bill', category: 'Materials', status: 'unpaid' }));
    }, [startingBill, loading]);

    const openEditModal = (expense: ProjectExpenseRecord) => {
        setEditingId(expense.id);
        setStatusAtModalOpen(expense.status);
        const activeSupplierId = expense.supplierPartyId ?? '';
        setSelectedSupplierContactId(activeSupplierId);
        setForm({
            projectId: expense.projectId,
            expenseType: expense.expenseType,
            category: expense.category,
            description: expense.description,
            supplierPartyId: activeSupplierId,
            supplierName: expense.supplierName ?? '',
            supplierBillNumber: expense.supplierBillNumber ?? '',
            billDate: expense.billDate ?? '',
            dueDate: expense.dueDate ?? '',
            billAmount: String(expense.billAmount ?? 0),
            gstChoice: gstChoiceOf(expense.billAmount, expense.gstAmount ?? 0),
            gstTyped: expense.gstAmount ? String(expense.gstAmount) : '',
            gstClaim: expense.gstAmount ? expense.gstClaim === true : hasGstNumber,
            status: expense.status,
            visibilityStatus: expense.visibilityStatus,
        });
        setModalOpen(true);
    };

    // sure: the warning about the same bill was read
    const handleSubmit = async (sure = false) => {
        const isSupplierExpense = form.expenseType === 'supplier_bill';
        if (!company) {
            push('error', 'Please select your company before saving expenses.');
            return;
        }
        if (!form.projectId) {
            push('error', 'Select a project before continuing.');
            return;
        }
        if (!form.category.trim()) {
            push('error', 'Select or enter an expense category.');
            return;
        }
        if (!form.description.trim()) {
            push('error', isSupplierExpense ? 'Enter a supplier bill description.' : 'Enter an expense description.');
            return;
        }
        if (Number(form.billAmount || 0) <= 0) {
            push('error', 'Enter a bill amount greater than zero.');
            return;
        }
        if (!isValidDateInput(form.billDate)) {
            push('error', 'Select a valid bill date.');
            return;
        }
        if (!isValidDateInput(form.dueDate)) {
            push('error', 'Select a valid due date.');
            return;
        }

        const billAmount = Number(form.billAmount || 0);
        if (gstAmount < 0 || gstAmount >= billAmount) {
            push('error', 'GST must be less than the bill amount.');
            return;
        }

        setSaving(true);
        const payload = {
            projectId: form.projectId,
            expenseType: form.expenseType,
            categoryId: expenseCategories.find((item) => item.name === form.category || item.id === form.category)?.id ?? null,
            category: form.category,
            description: form.description,
            supplierPartyId: isSupplierExpense ? (selectedSupplierContactId || form.supplierPartyId || null) : null,
            supplierName: form.supplierName || null,
            supplierBillNumber: form.supplierBillNumber || null,
            billDate: form.billDate || null,
            dueDate: form.dueDate || null,
            billAmount,
            gstAmount,
            gstClaim: gstAmount > 0 && form.gstClaim,
            // A supplier bill's status follows its payments; only a direct expense sends paid / unpaid.
            ...(isSupplierExpense ? {} : { status: form.status }),
            visibilityStatus: form.visibilityStatus,
        };

        try {
            const before = editingId ? expenses.find((one) => one.id === editingId) : undefined;
            const sameAsBefore = !!before && (before.supplierBillNumber ?? '') === form.supplierBillNumber && (before.supplierName ?? '') === form.supplierName && (before.supplierPartyId ?? null) === payload.supplierPartyId;
            if (!sure && !sameAsBefore && form.supplierBillNumber.trim()) {
                const all = await listAllProjectExpensesResult();
                if (!all.ok) {
                    push('error', all.error || 'We could not check this bill right now. Please try again.');
                    return;
                }
                const same = findSameBill({ ...payload, id: editingId }, all.data);
                if (same) {
                    setSameBill(same);
                    return;
                }
            }
            const result = editingId
                ? await updateProjectExpenseResult(editingId, payload)
                : await createProjectExpenseResult({ ...payload, purchaseOrderId: isSupplierExpense ? purchaseOrderId : null });

            if (!result.ok) {
                push('error', result.error || (isSupplierExpense
                    ? 'We could not save this supplier bill right now. Please try again.'
                    : 'We could not save this expense right now. Please try again.'));
                return;
            }

            push('success', editingId
                ? (isSupplierExpense ? 'Supplier bill updated successfully.' : 'Expense updated successfully.')
                : (isSupplierExpense ? 'Supplier bill created successfully.' : 'Expense created successfully.'));

            setModalOpen(false);
            setForm({ ...emptyForm, projectId: projects[0]?.id ?? '' });
            setEditingId(null);
            setStatusAtModalOpen('unpaid');
            await refresh();
        } catch (error) {
            console.error(error);
            push('error', isSupplierExpense
                ? 'We could not save this supplier bill right now. Please try again.'
                : 'We could not save this expense right now. Please try again.');
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async () => {
        if (!deleteId) return;
        if (!voidReason.trim()) {
            push('error', 'Enter a reason before cancelling.');
            return;
        }

        const result = await deleteProjectExpenseResult(deleteId, voidReason.trim());
        setDeleteId(null);
        setVoidReason('');
        if (result.ok) {
            await refresh();
            if (detailsExpenseId === deleteId) setDetailsExpenseId(null);
            push('success', deleteIsSupplier ? 'Supplier bill has been cancelled.' : 'Expense has been cancelled.');
        } else {
            push('error', result.status === 409 || result.status === 400 ? result.error : deleteIsSupplier ? 'Unable to cancel this supplier bill right now. Please try again.' : 'Unable to cancel this expense right now. Please try again.');
        }
    };

    const openRecordPaymentDialog = (expense: ProjectExpenseRecord) => {
        const defaultMethod = paymentMethods[0];
        setPaymentDialogExpenseId(expense.id);
        setPaymentForm({
            amount: '',
            paymentDate: toIsoDate(new Date()),
            paymentMethodId: defaultMethod?.id ?? '',
            paymentMethod: defaultMethod?.code === 'bank_transfer' || defaultMethod?.code === 'upi' || defaultMethod?.code === 'cheque' || defaultMethod?.code === 'other' || defaultMethod?.code === 'cash'
                ? defaultMethod.code
                : 'cash',
            referenceNumber: '',
            notes: '',
        });
    };

    const closeRecordPaymentDialog = () => {
        setPaymentDialogExpenseId(null);
        setPaymentForm({ ...emptyPaymentForm });
    };

    const handleSavePayment = async () => {
        if (!selectedExpense) {
            push('error', 'Please choose a supplier bill first.');
            return;
        }
        if (selectedExpense.status === 'void') {
            push('error', 'Payments cannot be recorded for a cancelled bill.');
            return;
        }
        if (selectedExpenseOutstandingAmount <= 0) {
            push('error', 'This bill has no balance due.');
            return;
        }

        const amount = Number(paymentForm.amount || 0);
        if (amount <= 0) {
            push('error', 'Enter a valid payment amount.');
            return;
        }
        if (amount > selectedExpenseOutstandingAmount) {
            push('error', `Amount cannot exceed the current pending amount of ${formatCurrency(selectedExpenseOutstandingAmount)}.`);
            return;
        }
        if (paymentSaving) return;

        setPaymentSaving(true);
        try {
            const result = await createProjectExpensePaymentResult({
                projectExpenseId: selectedExpense.id,
                amount,
                paymentDate: paymentForm.paymentDate || toIsoDate(new Date()),
                paymentMethodId: paymentForm.paymentMethodId || null,
                paymentMethod: paymentForm.paymentMethod,
                referenceNumber: paymentForm.referenceNumber || null,
                notes: paymentForm.notes || null,
            });

            if (!result.ok) {
                push('error', result.error || 'We could not record this supplier payment right now. Please try again.');
                return;
            }

            push('success', 'Supplier payment added successfully.');
            await refresh();
            setPaymentsRefreshKey((key) => key + 1);
            closeRecordPaymentDialog();
        } catch (error) {
            console.error(error);
            push('error', 'We could not record this supplier payment right now. Please try again.');
        } finally {
            setPaymentSaving(false);
        }
    };

    const summaryTitle = workflow === 'supplier' ? 'Supplier Bills' : workflow === 'direct' ? 'Direct Expenses' : 'Project Expenses';
    const summaryDescription = workflow === 'supplier'
        ? 'Track supplier bills, payments, and balance due from real payment records.'
        : workflow === 'direct'
            ? 'Track day-to-day project expenses without supplier-bill specific fields.'
            : 'View all project expenses in one place across direct and supplier records.';

    const showExpenseDateColumn = workflow !== 'supplier' && visibleExpenses.some((expense) => Boolean(expense.billDate));
    const modalIsSupplier = form.expenseType === 'supplier_bill';


    type ExpenseRow = (typeof visibleExpenses)[number];
    const statusPill = (expense: ExpenseRow) => (
        <StatusPill
            label={expense.status === 'paid' ? 'Paid' : expense.status === 'partially_paid' ? 'Partially paid' : expense.status === 'void' ? 'Cancelled' : 'Unpaid'}
            tone={expense.status === 'paid' ? 'success' : expense.status === 'partially_paid' ? 'warning' : expense.status === 'void' ? 'neutral' : 'info'}
        />
    );
    const projectCell = (expense: ExpenseRow) => <CellStack title={expense.projectName || expense.projectNumber || 'Project'} />;
    const amountCell = (value: number) => <span className="font-medium tabular-nums text-[var(--text)]">{formatCurrency(value)}</span>;

    const supplierColumns: Column<ExpenseRow>[] = [
        { key: 'project', header: 'Project', sortValue: (e) => e.projectName || e.projectNumber || '', cell: projectCell },
        { key: 'supplier', header: 'Supplier', sortValue: (e) => e.supplierName || null, cell: (e) => <CellStack title={e.supplierName} subtitle={e.supplierBillNumber ? `Bill ${e.supplierBillNumber}` : ''} /> },
        { key: 'billDate', header: 'Bill date', sortValue: (e) => (e.billDate ? Date.parse(e.billDate) || null : null), cell: (e) => <CellText>{e.billDate ? formatDate(e.billDate) : ''}</CellText> },
        { key: 'billAmount', header: 'Bill amount', align: 'right', sortValue: (e) => e.billAmount, cell: (e) => amountCell(e.billAmount) },
        { key: 'paid', header: 'Paid', align: 'right', sortValue: (e) => getPaidAmount(e), cell: (e) => amountCell(getPaidAmount(e)) },
        { key: 'balance', header: 'Pending', align: 'right', sortValue: (e) => getOutstandingAmount(e), cell: (e) => amountCell(getOutstandingAmount(e)) },
        {
            key: 'status',
            header: 'Status / due',
            sortValue: (e) => (e.dueDate ? Date.parse(e.dueDate) || null : null),
            cell: (e) => (
                <div>
                    {statusPill(e)}
                    {e.dueDate ? <p className="mt-1 whitespace-nowrap text-xs text-[var(--text-muted)]">Due {formatDate(e.dueDate)}</p> : null}
                </div>
            ),
        },
        {
            key: 'actions',
            header: 'Actions',
            kind: 'actions',
            cell: (e) => {
                const canRecordPayment = e.status !== 'void' && getOutstandingAmount(e) > 0;
                return (
                    <RowActions>
                        <AppButton
                            variant="outline"
                            className="!min-h-[32px] !px-2.5 !py-1 whitespace-nowrap text-xs"
                            onClick={(ev) => { ev.stopPropagation(); openRecordPaymentDialog(e); }}
                            disabled={!canRecordPayment}
                            aria-label="Record payment"
                            title={e.status === 'void' ? 'Payments are disabled for cancelled bills' : 'Record payment and view transactions'}
                        >
                            <CreditCard className="h-3.5 w-3.5" />
                            Record payment
                        </AppButton>
                        <RowMenu
                            label={`More actions for ${e.supplierName || 'this bill'}`}
                            items={[
                                { label: 'View bill and payments', icon: <Eye className="h-4 w-4" />, onSelect: () => setDetailsExpenseId(e.id) },
                                { label: 'Edit supplier bill', icon: <Pencil className="h-4 w-4" />, onSelect: () => openEditModal(e) },
                                ...(e.status !== 'void' ? [{ label: 'Cancel supplier bill', icon: <Trash2 className="h-4 w-4" />, danger: true, onSelect: () => setDeleteId(e.id) }] : []),
                            ]}
                        />
                    </RowActions>
                );
            },
        },
    ];

    const directColumns: Column<ExpenseRow>[] = [
        { key: 'project', header: 'Project', sortValue: (e) => e.projectName || e.projectNumber || '', cell: projectCell },
        ...(workflow === 'all'
            ? [
                  {
                      key: 'type',
                      header: 'Type',
                      cell: (e: ExpenseRow) => (
                          <StatusPill label={e.expenseType === 'supplier_bill' ? 'Supplier bill' : 'Direct'} tone={e.expenseType === 'supplier_bill' ? 'warning' : 'info'} />
                      ),
                  },
                  { key: 'supplier', header: 'Supplier', cell: (e: ExpenseRow) => <CellText>{e.supplierName}</CellText> },
              ]
            : []),
        { key: 'category', header: 'Expense category', sortValue: (e) => e.category, cell: (e) => <CellText>{e.category}</CellText> },
        { key: 'description', header: 'Description', cell: (e) => <CellText>{e.description}</CellText> },
        ...(showExpenseDateColumn
            ? [{ key: 'date', header: 'Expense date', sortValue: (e: ExpenseRow) => (e.billDate ? Date.parse(e.billDate) || null : null), cell: (e: ExpenseRow) => <CellText>{e.billDate ? formatDate(e.billDate) : ''}</CellText> }]
            : []),
        { key: 'amount', header: 'Amount', align: 'right', sortValue: (e) => e.billAmount, cell: (e) => amountCell(e.billAmount) },
        { key: 'status', header: 'Payment status', cell: statusPill },
        {
            key: 'actions',
            header: 'Actions',
            kind: 'actions',
            cell: (e) => (
                <RowActions>
                    <RowActionButton label="View details" icon={<Eye className="h-4 w-4" />} onClick={() => setDetailsExpenseId(e.id)} />
                    <RowActionButton label="Edit expense" icon={<Pencil className="h-4 w-4" />} onClick={() => openEditModal(e)} />
                    <RowActionButton
                        label={e.status === 'void' ? 'This expense is already cancelled' : 'Cancel expense'}
                        tone="danger"
                        icon={<Trash2 className="h-4 w-4" />}
                        disabled={e.status === 'void'}
                        onClick={() => setDeleteId(e.id)}
                    />
                </RowActions>
            ),
        },
    ];
    const columns = workflow === 'supplier' ? supplierColumns : directColumns;

    return (
        <div className="space-y-6">
            <PageHeader
                title={summaryTitle}
                actions={
                    <>
                        <AppButton onClick={openCreateModal}>
                            <Plus className="h-4 w-4" />
                            {workflow === 'supplier' ? 'Add Supplier Bill' : 'Add Expense'}
                        </AppButton>
                    </>
                }
            />

            <p className="text-sm text-[var(--text-muted)]">{summaryDescription}</p>

            <div className="inline-flex rounded-xl bg-[var(--surface-muted)] p-1">
                <button
                    type="button"
                    onClick={() => setWorkflow('all')}
                    className={`rounded-lg px-3 py-2 text-sm font-medium transition ${workflow === 'all' ? 'bg-[var(--navy)] text-white shadow-sm' : 'text-[var(--text-secondary)] hover:text-[var(--text)]'}`}
                >
                    All Expenses
                </button>
                <button
                    type="button"
                    onClick={() => setWorkflow('direct')}
                    className={`rounded-lg px-3 py-2 text-sm font-medium transition ${workflow === 'direct' ? 'bg-[var(--navy)] text-white shadow-sm' : 'text-[var(--text-secondary)] hover:text-[var(--text)]'}`}
                >
                    Direct Expenses
                </button>
                <button
                    type="button"
                    onClick={() => setWorkflow('supplier')}
                    className={`rounded-lg px-3 py-2 text-sm font-medium transition ${workflow === 'supplier' ? 'bg-[var(--navy)] text-white shadow-sm' : 'text-[var(--text-secondary)] hover:text-[var(--text)]'}`}
                >
                    Supplier Bills
                </button>
            </div>

            <PremiumCard className="p-4 sm:p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                    <label className="block flex-1">
                        <span className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">Project filter</span>
                        <select
                            value={selectedProjectId}
                            onChange={(event) => setSelectedProjectId(event.target.value)}
                            className="w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2.5 text-sm text-[var(--text)]"
                        >
                            <option value="">All projects</option>
                            {projects.map((project) => (
                                <option key={project.id} value={project.id}>{project.name}</option>
                            ))}
                        </select>
                    </label>
                    <div className="flex items-center gap-2">
                        {selectedProjectId ? (
                            <button
                                type="button"
                                onClick={() => setSelectedProjectId('')}
                                className="rounded-lg border border-[var(--border)] px-3 py-2 text-sm font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-soft)]"
                            >
                                Clear filter
                            </button>
                        ) : null}
                    </div>
                </div>
            </PremiumCard>

            <div className="grid gap-4 md:grid-cols-3">
                <PremiumCard className="p-5">
                    <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">{workflow === 'supplier' ? 'Total Bills' : 'Total Expenses'}</p>
                    <div className="mt-4 flex items-center justify-between">
                        <p className="text-3xl font-semibold text-[var(--text)]">{formatCurrency(totals.totalBilled)}</p>
                        <WalletCards className="h-10 w-10 rounded-xl bg-[var(--primary-soft)] p-2 text-[var(--primary)]" />
                    </div>
                    <p className="mt-2 text-sm text-[var(--text-muted)]">{workflow === 'supplier' ? 'Active supplier bill value across projects.' : workflow === 'direct' ? 'Direct expense value recorded across projects.' : 'Combined expense value across all record types.'}</p>
                </PremiumCard>

                <PremiumCard className="p-5">
                    <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">Paid</p>
                    <div className="mt-4 flex items-center justify-between">
                        <p className="text-3xl font-semibold text-[var(--text)]">{formatCurrency(totals.totalPaid)}</p>
                        <TrendingUp className="h-10 w-10 rounded-xl bg-[var(--success-soft)] p-2 text-[var(--success-fg)]" />
                    </div>
                    <p className="mt-2 text-sm text-[var(--text-muted)]">Supplier payments recorded, plus direct expenses marked paid.</p>
                </PremiumCard>

                <PremiumCard className="p-5">
                    <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">{workflow === 'supplier' ? 'Pending to Supplier' : 'Pending Payment'}</p>
                    <div className="mt-4 flex items-center justify-between">
                        <p className="text-3xl font-semibold text-[var(--text)]">{formatCurrency(totals.totalOutstanding)}</p>
                        <CreditCard className="h-10 w-10 rounded-xl bg-[var(--surface-alt)] p-2 text-[var(--primary)]" />
                    </div>
                    <p className="mt-2 text-sm text-[var(--text-muted)]">Pending amount after excluding cancelled records.</p>
                </PremiumCard>
            </div>

            <PremiumCard className="overflow-hidden">
                <div className="border-b border-[var(--border)] px-5 py-4">
                    <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                        <div>
                            <p className="text-base font-semibold text-[var(--text)]">{workflow === 'supplier' ? 'Supplier Bills' : workflow === 'direct' ? 'Direct Expenses' : 'Project Expenses'}</p>
                            <p className="mt-1 text-sm text-[var(--text-muted)]">Select a row to see its details{workflow === 'direct' ? '.' : ' and payment history.'}</p>
                        </div>
                        <label className="inline-flex items-center gap-2 text-sm text-[var(--text-secondary)]">
                            <input
                                type="checkbox"
                                checked={showVoided}
                                onChange={(event) => setShowVoided(event.target.checked)}
                                className="h-4 w-4 rounded border-[var(--border-strong)] text-[var(--primary)] focus:ring-[var(--primary)]"
                            />
                            Show cancelled records
                        </label>
                    </div>
                </div>

                <DataTable
                    bare
                    className="table-tight"
                    caption={workflow === 'supplier' ? 'Supplier bills' : workflow === 'direct' ? 'Direct expenses' : 'Expenses'}
                    columns={columns}
                    rows={visibleExpenses}
                    rowKey={(expense) => expense.id}
                    onRowClick={(expense) => setDetailsExpenseId(expense.id)}
                    rowTone={(expense) => {
                        if (expense.status === 'void') return 'muted';
                        const overdue = workflow === 'supplier' && expense.dueDate && Date.parse(expense.dueDate) < new Date().setHours(0, 0, 0, 0) && getOutstandingAmount(expense) > 0;
                        return overdue ? 'danger' : undefined;
                    }}
                    loading={loading}
                    empty={{
                        title: workflow === 'supplier' ? 'No supplier bills added yet' : workflow === 'direct' ? 'No direct expenses added yet' : 'No expenses added yet',
                        description: 'Records you add will show up here.',
                    }}
                />
            </PremiumCard>

            {modalOpen && (
                <Modal eyebrow="Expense" title={editingId ? (modalIsSupplier ? 'Edit supplier bill' : 'Edit expense') : (modalIsSupplier ? 'Add supplier bill' : 'Add expense')} onClose={() => setModalOpen(false)} size="xl">
                    <div className="space-y-4">
                        {!loading && projects.length === 0 ? (
                            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-card)] border border-[var(--warning-border)] bg-[var(--warning-soft)] px-4 py-3">
                                <p className="text-sm text-[var(--text)]">An expense belongs to a project, and you have none yet.</p>
                                <AppButton onClick={() => navigate(`/projects/new?back=${encodeURIComponent(`/expenses?workflow=${workflow}`)}`)}>Add project</AppButton>
                            </div>
                        ) : null}
                        <div className="grid gap-3 md:grid-cols-2">
                            <label className="block">
                                <span className="mb-1.5 block text-sm font-medium text-[var(--text-secondary)]">Project <span className="text-[var(--danger-fg)]">*</span></span>
                                <select value={form.projectId} onChange={(event) => setForm((prev) => ({ ...prev, projectId: event.target.value }))} className="w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2.5 text-sm text-[var(--text)] outline-none ring-0 focus:border-[var(--primary)]">
                                    <option value="">Select project</option>
                                    {projects.map((project) => (
                                        <option key={project.id} value={project.id}>{project.name}</option>
                                    ))}
                                </select>
                            </label>

                        </div>

                        <fieldset>
                            <legend className="mb-1.5 block text-sm font-medium text-[var(--text-secondary)]">What are you recording? <span className="text-[var(--danger-fg)]">*</span></legend>
                            <div className="grid gap-3 sm:grid-cols-2" role="radiogroup">
                                {([
                                    { value: 'direct', title: 'Direct Expense', text: 'Paid or to be paid in one go: labour, transport, small purchases.', icon: <Wallet className="h-5 w-5" /> },
                                    { value: 'supplier_bill', title: 'Supplier Bill', text: 'A bill from a supplier, paid over time. Record payments against it.', icon: <ReceiptText className="h-5 w-5" /> },
                                ] as const).map((option) => {
                                    const selected = form.expenseType === option.value;
                                    return (
                                        <button
                                            key={option.value}
                                            type="button"
                                            role="radio"
                                            aria-checked={selected}
                                            onClick={() => setForm((prev) => {
                                                const expenseType = option.value as ProjectExpenseType;
                                                // A direct expense is paid or unpaid only; a supplier bill's status follows its payments.
                                                const status = expenseType === 'direct' && prev.status === 'partially_paid' ? 'unpaid' : prev.status;
                                                return { ...prev, expenseType, status };
                                            })}
                                            className={`flex items-start gap-3 rounded-[var(--radius-card)] border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${selected ? 'border-[var(--primary)] bg-[var(--primary-soft)]' : 'border-[var(--border)] bg-white hover:bg-[var(--surface-soft)]'}`}
                                        >
                                            <span className={`mt-0.5 ${selected ? 'text-[var(--primary)]' : 'text-[var(--text-muted)]'}`}>{option.icon}</span>
                                            <span>
                                                <span className="block text-sm font-semibold text-[var(--text)]">{option.title}</span>
                                                <span className="mt-0.5 block text-xs text-[var(--text-muted)]">{option.text}</span>
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>
                            {editingId && (
                                <p className="mt-1.5 text-xs text-[var(--text-muted)]">The type can only change while no payment has been recorded. Changing it resets the status to unpaid.</p>
                            )}
                        </fieldset>

                        <div className="grid gap-3 md:grid-cols-2">

                            <label className="block">
                                <span className="mb-1.5 block text-sm font-medium text-[var(--text-secondary)]">{modalIsSupplier ? 'Expense Category' : 'Category'} <span className="text-[var(--danger-fg)]">*</span></span>
                                <select value={form.category} onChange={(event) => setForm((prev) => ({ ...prev, category: event.target.value }))} className="w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2.5 text-sm text-[var(--text)] outline-none focus:border-[var(--primary)]">
                                    {expenseCategories.length === 0 ? (
                                        <option value={form.category}>{form.category}</option>
                                    ) : (
                                        expenseCategories.map((category) => (
                                            <option key={category.id} value={category.name}>{category.name}</option>
                                        ))
                                    )}
                                </select>
                            </label>

                            <label className="block">
                                <span className="mb-1.5 block text-sm font-medium text-[var(--text-secondary)]">{modalIsSupplier ? 'Bill Amount' : 'Amount'} <span className="text-[var(--danger-fg)]">*</span></span>
                                <input type="number" min="0" step="0.01" value={form.billAmount} onChange={(event) => setForm((prev) => ({ ...prev, billAmount: event.target.value }))} placeholder="Example: 45000" className="w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2.5 text-sm text-[var(--text)] outline-none focus:border-[var(--primary)]" />
                            </label>

                            <div className="space-y-2">
                                <span className="block text-sm font-medium text-[var(--text-secondary)]">GST in this amount</span>
                                <div className="flex gap-2">
                                    <select aria-label="GST in this amount" value={form.gstChoice} onChange={(event) => setForm((prev) => ({ ...prev, gstChoice: event.target.value as GstChoice }))} className="w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2.5 text-sm text-[var(--text)] outline-none focus:border-[var(--primary)]">
                                        <option value="0">No GST</option>
                                        <option value="5">5%</option>
                                        <option value="18">18%</option>
                                        <option value="other">Other amount</option>
                                    </select>
                                    {form.gstChoice === 'other' ? (
                                        <input type="number" min="0" step="0.01" aria-label="GST amount" placeholder="GST (₹)" value={form.gstTyped} onChange={(event) => setForm((prev) => ({ ...prev, gstTyped: event.target.value }))} className="w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2.5 text-sm text-[var(--text)] outline-none focus:border-[var(--primary)]" />
                                    ) : gstAmount > 0 ? <span className="flex min-w-24 items-center justify-end text-sm font-semibold tabular-nums text-[var(--text)]">{formatINR(gstAmount)}</span> : null}
                                </div>
                                {gstAmount > 0 && (
                                    <label className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
                                        <input type="checkbox" className="h-4 w-4 accent-[var(--primary)]" checked={form.gstClaim} onChange={(event) => setForm((prev) => ({ ...prev, gstClaim: event.target.checked }))} />
                                        We claim this GST back (then it is not a cost)
                                    </label>
                                )}
                            </div>

                            {modalIsSupplier ? (
                                <div className="block">
                                    <span className="mb-1.5 block text-sm font-medium text-[var(--text-secondary)]">Payment status</span>
                                    <p className="rounded-xl border border-dashed border-[var(--border)] px-3 py-2.5 text-sm text-[var(--text-muted)]">
                                        Set automatically from the payments you record against this bill.
                                    </p>
                                </div>
                            ) : (
                                <div className="block">
                                    <span className="mb-1.5 block text-sm font-medium text-[var(--text-secondary)]">Is it paid?</span>
                                    <div className="inline-flex rounded-xl bg-[var(--surface-muted)] p-1" role="radiogroup" aria-label="Payment status">
                                        {(['paid', 'unpaid'] as const).map((value) => (
                                            <button
                                                key={value}
                                                type="button"
                                                role="radio"
                                                aria-checked={form.status === value}
                                                onClick={() => setForm((prev) => ({ ...prev, status: value }))}
                                                className={`rounded-lg px-4 py-1.5 text-sm font-medium transition ${form.status === value ? 'bg-[var(--navy)] text-white shadow-sm' : 'text-[var(--text-secondary)] hover:text-[var(--text)]'}`}
                                            >
                                                {value === 'paid' ? 'Paid' : 'Unpaid'}
                                            </button>
                                        ))}
                                    </div>
                                    {form.status === 'partially_paid' && (
                                        <p className="mt-1 text-xs text-[var(--warning-fg)]">This older record is marked partially paid. It counts as unpaid until you choose Paid or Unpaid.</p>
                                    )}
                                </div>
                            )}

                            <label className="block">
                                <span className="mb-1.5 block text-sm font-medium text-[var(--text-secondary)]">{modalIsSupplier ? 'Bill date' : 'Expense date'}</span>
                                <input type="date" value={form.billDate} onChange={(event) => setForm((prev) => ({ ...prev, billDate: event.target.value }))} className="w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2.5 text-sm text-[var(--text)] outline-none focus:border-[var(--primary)]" />
                            </label>

                            {form.expenseType === 'direct' && (
                                <label className="block">
                                    <span className="mb-1.5 block text-sm font-medium text-[var(--text-secondary)]">Invoice / bill no.</span>
                                    <input value={form.supplierBillNumber} onChange={(event) => setForm((prev) => ({ ...prev, supplierBillNumber: event.target.value }))} className="w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2.5 text-sm text-[var(--text)] outline-none focus:border-[var(--primary)]" />
                                    <span className="mt-1 block text-xs text-[var(--text-muted)]">Optional reference number for this expense.</span>
                                </label>
                            )}

                            {form.expenseType === 'supplier_bill' && (
                                <>
                                    <div className="md:col-span-2">
                                        <span className="mb-1.5 block text-sm font-medium text-[var(--text-secondary)]">Supplier</span>
                                        <NamePicker
                                            kind="supplier"
                                            label="Supplier"
                                            clearable
                                            options={availableSupplierContacts}
                                            value={selectedSupplierContactId}
                                            onChange={(id) => chooseSupplier(id, availableSupplierContacts.find((party) => party.id === id)?.name)}
                                            onAdded={(party) => {
                                                setAvailableSupplierContacts((prev) => [...prev.filter((one) => one.id !== party.id), party]);
                                                chooseSupplier(party.id, party.name);
                                            }}
                                        />
                                    </div>
                                    {selectedSupplierContactId ? null : (
                                    <label className="block">
                                        <span className="mb-1.5 block text-sm font-medium text-[var(--text-secondary)]">Supplier name</span>
                                        <input value={form.supplierName} onChange={(event) => setForm((prev) => ({ ...prev, supplierName: event.target.value }))} className="w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2.5 text-sm text-[var(--text)] outline-none focus:border-[var(--primary)]" />
                                    </label>
                                    )}
                                    <label className="block">
                                        <span className="mb-1.5 block text-sm font-medium text-[var(--text-secondary)]">Supplier invoice / bill no.</span>
                                        <input value={form.supplierBillNumber} onChange={(event) => setForm((prev) => ({ ...prev, supplierBillNumber: event.target.value }))} className="w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2.5 text-sm text-[var(--text)] outline-none focus:border-[var(--primary)]" />
                                        <span className="mt-1 block text-xs text-[var(--text-muted)]">Use the supplier’s actual invoice or bill number, not a project internal reference.</span>
                                    </label>
                                    <label className="block">
                                        <span className="mb-1.5 block text-sm font-medium text-[var(--text-secondary)]">Due date</span>
                                        <input type="date" value={form.dueDate} onChange={(event) => setForm((prev) => ({ ...prev, dueDate: event.target.value }))} className="w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2.5 text-sm text-[var(--text)] outline-none focus:border-[var(--primary)]" />
                                    </label>
                                </>
                            )}

                            <label className="block md:col-span-2">
                                <span className="mb-1.5 block text-sm font-medium text-[var(--text-secondary)]">Description <span className="text-[var(--danger-fg)]">*</span></span>
                                <textarea value={form.description} onChange={(event) => setForm((prev) => ({ ...prev, description: event.target.value }))} rows={2} placeholder="Example: Steel bars for 2nd floor columns" className="w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-sm text-[var(--text)] outline-none focus:border-[var(--primary)]" />
                            </label>
                        </div>

                        <div className="mt-2 flex justify-end gap-2 border-t border-[var(--border)] pt-4">
                            <AppButton variant="secondary" onClick={() => setModalOpen(false)}>
                                Cancel
                            </AppButton>
                            <AppButton onClick={() => void handleSubmit()} disabled={saving}>
                                {saving ? 'Saving…' : editingId ? (modalIsSupplier ? 'Update bill' : 'Update expense') : (modalIsSupplier ? 'Save bill' : 'Save expense')}
                            </AppButton>
                        </div>
                    </div>
                </Modal>
            )}

            <ConfirmDialog
                open={!!sameBill}
                title="This bill is saved already"
                message={sameBill ? (
                    <>
                        <p>{sameBill.supplierName || 'This supplier'}, bill {sameBill.supplierBillNumber}</p>
                        <p>{[formatCurrency(sameBill.billAmount), sameBill.billDate ? formatDate(sameBill.billDate) : null, sameBill.projectName].filter(Boolean).join(', ')}</p>
                    </>
                ) : null}
                confirmLabel="Save this one too"
                cancelLabel="Go back"
                onConfirm={() => { setSameBill(null); void handleSubmit(true); }}
                onCancel={() => setSameBill(null)}
            />

            <ConfirmDialog
                open={!!deleteId}
                title={deleteIsSupplier ? 'Cancel supplier bill?' : 'Cancel expense?'}
                message={(
                    <>
                        <p>
                            {deleteIsSupplier
                                ? 'The bill stays in the project history but no longer counts as spend or as an amount owed. A bill with payments must have its payments cancelled first.'
                                : 'The expense stays in the project history but no longer counts as spend.'}
                        </p>
                        <VoidReasonField value={voidReason} onChange={setVoidReason} />
                    </>
                )}
                danger
                confirmLabel={deleteIsSupplier ? 'Cancel supplier bill' : 'Cancel expense'}
                cancelLabel={deleteIsSupplier ? 'Keep bill' : 'Keep expense'}
                onConfirm={handleDelete}
                onCancel={() => { setDeleteId(null); setVoidReason(''); }}
            />

            {detailsExpense && !selectedExpense && !modalOpen && (
                <ExpenseDetailsDrawer
                    expense={detailsExpense}
                    refreshKey={paymentsRefreshKey}
                    onClose={() => setDetailsExpenseId(null)}
                    onChanged={() => refresh()}
                    onRecordPayment={(expense) => openRecordPaymentDialog(expense)}
                    onEdit={(expense) => openEditModal(expense)}
                    onVoid={(expense) => setDeleteId(expense.id)}
                />
            )}

            {selectedExpense && (
                <Modal eyebrow="Supplier payment" title="Record Payment" onClose={closeRecordPaymentDialog} size="xl">
                    <div className="space-y-4">
                        <div className="rounded-xl border border-[var(--border)] bg-slate-50/70 p-4">
                            <p className="text-sm font-semibold text-[var(--text)]">Selected bill</p>
                            <div className="mt-3 grid gap-3 text-sm text-[var(--text-secondary)] md:grid-cols-2">
                                <p><span className="font-medium text-[var(--text)]">Project:</span> {selectedExpense.projectName || selectedExpense.projectNumber || 'Project'}</p>
                                <p><span className="font-medium text-[var(--text)]">Counterparty:</span> {selectedExpense.supplierName || 'Direct expense / no supplier record'}</p>
                                {selectedExpense.supplierBillNumber ? (
                                    <p><span className="font-medium text-[var(--text)]">Supplier invoice / bill no.:</span> {selectedExpense.supplierBillNumber}</p>
                                ) : null}
                                <p><span className="font-medium text-[var(--text)]">Bill amount:</span> {formatCurrency(selectedExpense.billAmount)}</p>
                                <p><span className="font-medium text-[var(--text)]">Amount already paid:</span> {formatCurrency(selectedExpensePaidAmount)}</p>
                                <p><span className="font-medium text-[var(--text)]">Pending to Supplier:</span> {formatCurrency(selectedExpenseOutstandingAmount)}</p>
                            </div>
                        </div>

                        <div className="grid gap-3 md:grid-cols-2">
                            <label className="block">
                                <span className="mb-1 block text-xs text-[var(--text-muted)]">Amount to Pay</span>
                                <input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    value={paymentForm.amount}
                                    onChange={(event) => setPaymentForm((prev) => ({ ...prev, amount: event.target.value }))}
                                    className="w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2.5 text-sm text-[var(--text)]"
                                />
                            </label>
                            <label className="block">
                                <span className="mb-1 block text-xs text-[var(--text-muted)]">Payment Date</span>
                                <input
                                    type="date"
                                    value={paymentForm.paymentDate}
                                    onChange={(event) => setPaymentForm((prev) => ({ ...prev, paymentDate: event.target.value }))}
                                    className="w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2.5 text-sm text-[var(--text)]"
                                />
                            </label>
                            <label className="block">
                                <span className="mb-1 block text-xs text-[var(--text-muted)]">Payment Mode</span>
                                <select
                                    value={paymentForm.paymentMethodId || paymentForm.paymentMethod}
                                    onChange={(event) => {
                                        const selected = paymentMethods.find((method) => method.id === event.target.value);
                                        setPaymentForm((prev) => ({
                                            ...prev,
                                            paymentMethodId: selected?.id ?? '',
                                            paymentMethod: selected?.code === 'bank_transfer' || selected?.code === 'upi' || selected?.code === 'cheque' || selected?.code === 'other' || selected?.code === 'cash'
                                                ? (selected.code as any)
                                                : prev.paymentMethod,
                                        }));
                                    }}
                                    className="w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2.5 text-sm text-[var(--text)]"
                                >
                                    {paymentMethods.length === 0 ? (
                                        <>
                                            <option value="cash">Cash</option>
                                            <option value="upi">UPI</option>
                                            <option value="bank_transfer">Bank transfer</option>
                                            <option value="cheque">Cheque</option>
                                            <option value="other">Other</option>
                                        </>
                                    ) : (
                                        paymentMethods.map((method) => <option key={method.id} value={method.id}>{method.name}</option>)
                                    )}
                                </select>
                            </label>
                            <label className="block">
                                <span className="mb-1 block text-xs text-[var(--text-muted)]">UPI / Transaction Reference No. (optional)</span>
                                <input
                                    value={paymentForm.referenceNumber}
                                    onChange={(event) => setPaymentForm((prev) => ({ ...prev, referenceNumber: event.target.value }))}
                                    className="w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2.5 text-sm text-[var(--text)]"
                                />
                            </label>
                            <label className="block md:col-span-2">
                                <span className="mb-1 block text-xs text-[var(--text-muted)]">Notes (optional)</span>
                                <textarea
                                    rows={2}
                                    value={paymentForm.notes}
                                    onChange={(event) => setPaymentForm((prev) => ({ ...prev, notes: event.target.value }))}
                                    className="w-full rounded-xl border border-[var(--border)] bg-white px-3 py-2.5 text-sm text-[var(--text)]"
                                />
                            </label>
                        </div>

                        <div className="flex justify-end gap-2">
                            <AppButton variant="secondary" onClick={closeRecordPaymentDialog}>Cancel</AppButton>
                            <AppButton onClick={handleSavePayment} disabled={paymentSaving || selectedExpense.status === 'void'}>
                                {paymentSaving ? 'Recording…' : 'Record Payment'}
                            </AppButton>
                        </div>
                        <p className="text-xs text-[var(--text-muted)]">All payments on this bill are listed in its details (select the bill in the table).</p>
                    </div>
                </Modal>
            )}
        </div>
    );
}
