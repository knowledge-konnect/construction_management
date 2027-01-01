import ConfirmDialog from '@/components/ConfirmDialog';
import VoidReasonField from '@/components/VoidReasonField';
import { netCustomerOutstanding, invoicePaymentStatus, invoicePaymentStatusTone, invoicesForReceiptAllocation, projectCustomerOptionId, projectsForCustomer } from '@/lib/financeDisplay';
import { todayInIndia } from '@/lib/quotationStatus';
import DataTable, { CellText, RowActions, type Column } from '@/components/ui/DataTable';
import RowMenu from '@/components/ui/RowMenu';
import { AppButton, Modal, PageHeader, PremiumCard, StatCard, StatusPill } from '@/components/ui/DesignSystem';
import { useCompany } from '@/context/CompanyContext';
import { useToast } from '@/context/ToastContext';
import { apiDelete, apiGet, apiPost, apiPut } from '@/services/apiClient';
import { createCustomerResult, listCustomers } from '@/services/customer.service';
import { listParties, type PartyRecord } from '@/services/party.service';
import { listProjects } from '@/services/project.service';
import type jsPDF from 'jspdf';
import { Download, Pencil, Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

function formatCurrency(value: unknown) {
    return money.format(Number(value ?? 0));
}

const RECEIPT_PAYMENT_METHODS = [
    { value: 'cash', label: 'Cash' },
    { value: 'upi', label: 'UPI' },
    { value: 'bank_transfer', label: 'Bank transfer' },
    { value: 'cheque', label: 'Cheque' },
    { value: 'other', label: 'Other' },
];

function paymentMethodLabel(value: unknown) {
    const found = RECEIPT_PAYMENT_METHODS.find((method) => method.value === value);
    return found?.label ?? String(value ?? 'Cash');
}

function isSimpleInvoice(invoice: any) {
    const items = Array.isArray(invoice?.items) ? invoice.items : [];
    if (items.length !== 1) return false;
    const [item] = items;
    return Number(item?.quantity ?? 0) === 1
        && Number(item?.tax_percentage ?? 0) === 0
        && Number(invoice?.discount_amount ?? 0) === 0
        && Number(invoice?.discount_percentage ?? 0) === 0
        && !invoice?.is_gst_invoice;
}

// Default form dates use the India calendar day, not UTC (UTC is still the previous day before 5:30 am IST).
function getToday() {
    return todayInIndia();
}

function invoicePdfFilename(invoiceNumber: string | null | undefined, fallback: string) {
    const base = (invoiceNumber || fallback).toString().trim();
    return `${base.replace(/[^a-zA-Z0-9_-]+/g, '-') || fallback}.pdf`;
}

function receiptPdfFilename(receiptNumber: string | null | undefined, fallback: string) {
    const base = (receiptNumber || fallback).toString().trim();
    return `${base.replace(/[^a-zA-Z0-9_-]+/g, '-') || fallback}.pdf`;
}

function formatDate(value: unknown) {
    if (!value) return '—';
    const date = new Date(String(value));
    if (Number.isNaN(date.getTime())) return String(value);
    return new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }).format(date);
}

/** Says where the money went, so nobody has to look for it. */
function receiptSavedWords(receipt: any) {
    const used = Number(receipt?.allocatedAmount ?? 0);
    const advance = Number(receipt?.unallocatedAmount ?? 0);
    if (used > 0 && advance > 0) return `Payment saved. ${formatCurrency(used)} paid invoices and ${formatCurrency(advance)} is kept as advance.`;
    if (used > 0) return 'Payment saved and taken off the pending invoice.';
    return 'Payment saved as an advance. It is used for the next invoice.';
}

export default function InvoicesPage() {
    const { company } = useCompany();
    const canManageFinance = company?.callerRole === 'owner' || company?.callerRole === 'admin';
    const { push } = useToast();
    const [searchParams, setSearchParams] = useSearchParams();
    const selectedProjectId = searchParams.get('projectId') ?? '';
    const [invoices, setInvoices] = useState<any[]>([]);
    const [receipts, setReceipts] = useState<any[]>([]);
    const [customers, setCustomers] = useState<any[]>([]);
    const [partyCustomers, setPartyCustomers] = useState<PartyRecord[]>([]);
    const [projects, setProjects] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [showCreateInvoiceForm, setShowCreateInvoiceForm] = useState(false);
    const [showCreateReceiptForm, setShowCreateReceiptForm] = useState(false);
    const [editingInvoiceId, setEditingInvoiceId] = useState<string | null>(null);
    const [editingInvoiceSnapshot, setEditingInvoiceSnapshot] = useState<any | null>(null);
    const [editingReceiptId, setEditingReceiptId] = useState<string | null>(null);
    const [deleteInvoiceId, setDeleteInvoiceId] = useState<string | null>(null);
    const [deleteReceiptId, setDeleteReceiptId] = useState<string | null>(null);
    const [receiptVoidReason, setReceiptVoidReason] = useState('');
    const [nextInvoiceNumber, setNextInvoiceNumber] = useState<string | null>(null);
    const [placeOfSupply, setPlaceOfSupply] = useState('');
    const [nextReceiptNumber, setNextReceiptNumber] = useState<string | null>(null);
    const [editingReceiptNumber, setEditingReceiptNumber] = useState('');
    const [appliedTarget, setAppliedTarget] = useState<{ receiptId: string; receiptNumber: string } | null>(null);
    const [appliedRows, setAppliedRows] = useState<Array<{ id: string; invoiceId: string; allocatedAmount: number; createdAt: string | null }>>([]);
    const [appliedLoading, setAppliedLoading] = useState(false);
    const [removeAllocation, setRemoveAllocation] = useState<{ id: string; invoiceId: string; allocatedAmount: number } | null>(null);
    const [removeReason, setRemoveReason] = useState('');
    const [pendingInvoiceAction, setPendingInvoiceAction] = useState<{ type: 'issue' | 'cancel'; invoice: any } | null>(null);
    const [savingInvoice, setSavingInvoice] = useState(false);
    const [savingReceipt, setSavingReceipt] = useState(false);
    const [allocationTarget, setAllocationTarget] = useState<{ receiptId: string; receiptNumber: string; customerId: string | null; projectId: string | null } | null>(null);
    const [allocationAmount, setAllocationAmount] = useState('');
    const [allocationInvoiceId, setAllocationInvoiceId] = useState('');
    const [invoiceForm, setInvoiceForm] = useState({
        customerId: '',
        projectId: '',
        invoiceNumber: '',
        invoiceDate: getToday(),
        dueDate: '',
        amount: '',
        notes: '',
    });
    const [receiptForm, setReceiptForm] = useState({
        customerId: '',
        projectId: '',
        amount: '',
        paymentMethod: 'cash',
        receivedDate: getToday(),
        referenceNumber: '',
        notes: '',
    });

    const { customerOptions, customerMap, customerAlias, inactiveOptionIds } = useMemo(() => {
        type Option = { id: string; name: string; email?: string; mobile?: string; address?: string; city?: string; state?: string; pincode?: string };
        const toOption = (row: any): Option => ({
            id: row.id,
            name: row.name ?? 'Unknown customer',
            email: row.email ?? '',
            mobile: row.mobile ?? '',
            address: row.address ?? '',
            city: row.city ?? '',
            state: row.state ?? '',
            pincode: row.pincode ?? '',
        });
        const identityKey = (row: any, option: Option) => {
            const partyId = row.partyId ?? row.party_id ?? null;
            if (partyId) return `party:${partyId}`;
            const name = option.name.trim().toLowerCase();
            const contact = (option.mobile || option.email || '').trim().toLowerCase();
            return `name:${name}|${contact}`;
        };

        // Customer records and party records describe the same person, so one person gets one dropdown entry.
        const byKey = new Map<string, Option>();
        const lookup = new Map<string, Option>();
        const alias = new Map<string, string>();
        const register = (row: any, keys: string[]) => {
            if (!row?.id) return;
            const option = toOption(row);
            lookup.set(option.id, option);
            const existing = keys.map((key) => byKey.get(key)).find(Boolean);
            if (existing) {
                alias.set(option.id, existing.id);
                keys.forEach((key) => { if (!byKey.has(key)) byKey.set(key, existing); });
                return;
            }
            keys.forEach((key) => byKey.set(key, option));
        };

        for (const customer of customers) {
            const option = toOption(customer);
            const keys = [identityKey(customer, option)];
            if (customer?.partyId) keys.push(`party:${customer.partyId}`);
            register(customer, keys);
        }
        for (const party of partyCustomers) {
            const option = toOption(party);
            register(party, [`party:${party.id}`, identityKey({}, option)]);
        }

        const options = Array.from(new Set(byKey.values())).sort((left, right) => left.name.localeCompare(right.name));

        // A person whose contact was marked inactive is not offered for new invoices (history is untouched).
        const inactive = new Set<string>();
        for (const party of partyCustomers) {
            if (party.isActive === false) {
                const canonical = byKey.get(`party:${party.id}`);
                if (canonical) inactive.add(canonical.id);
            }
        }
        return { customerOptions: options, customerMap: lookup, customerAlias: alias, inactiveOptionIds: inactive };
    }, [customers, partyCustomers]);

    const allocatableInvoices = allocationTarget ? invoicesForReceiptAllocation(invoices, allocationTarget) : [];

    const invoiceAmountLocked = Boolean(editingInvoiceId && editingInvoiceSnapshot && !isSimpleInvoice(editingInvoiceSnapshot));

    const projectMap = useMemo(() => new Map(projects.map((project) => [project.id, project])), [projects]);

    const setProjectScope = (nextProjectId: string) => {
        const params = new URLSearchParams(searchParams);
        if (nextProjectId) {
            params.set('projectId', nextProjectId);
        } else {
            params.delete('projectId');
        }
        setSearchParams(params, { replace: true });
        setInvoiceForm((previous) => ({ ...previous, projectId: nextProjectId }));
        setReceiptForm((previous) => ({ ...previous, projectId: nextProjectId }));
    };

    const loadData = async () => {
        if (!company) {
            setInvoices([]);
            setReceipts([]);
            setCustomers([]);
            setProjects([]);
            setLoading(false);
            return;
        }

        setLoading(true);
        const query = new URLSearchParams();
        if (selectedProjectId) query.set('projectId', selectedProjectId);

        const [invoiceResult, receiptResult, customerResult, partyResult, projectResult] = await Promise.all([
            apiGet<{ invoices: any[] }>(`/api/invoices${query.toString() ? `?${query.toString()}` : ''}`),
            apiGet<{ receipts: any[] }>(`/api/receipts${query.toString() ? `?${query.toString()}` : ''}`),
            listCustomers(),
            listParties(undefined, 'customer'),
            listProjects(),
        ]);

        setInvoices(invoiceResult.data?.invoices ?? []);
        setReceipts(receiptResult.data?.receipts ?? []);
        setCustomers(customerResult);
        setPartyCustomers(partyResult);
        setProjects(projectResult);
        setLoading(false);
    };

    useEffect(() => {
        void loadData();
    }, [company?.companyId, selectedProjectId]);

    const totals = useMemo(() => {
        // Same rules as Reports: only issued invoices are billed or owed; drafts and cancelled invoices are not.
        const issued = invoices.filter((invoice) => String(invoice.status ?? '').trim() === 'Issued');
        const outstanding = issued.reduce((sum, invoice) => {
            const grandTotal = Number(invoice.grand_total ?? 0);
            const paid = Number(invoice.paid_amount ?? invoice.paidAmount ?? 0);
            const invoiceOutstanding = Number(invoice.outstanding_amount ?? invoice.outstandingAmount ?? Math.max(0, grandTotal - paid));
            return sum + Math.max(0, invoiceOutstanding);
        }, 0);

        const cashReceived = receipts.filter((receipt) => !receipt.voidedAt && !receipt.voided_at).reduce((sum, receipt) => sum + Number(receipt.amount ?? 0), 0);
        const allocated = receipts.filter((receipt) => !receipt.voidedAt && !receipt.voided_at).reduce((sum, receipt) => sum + Number(receipt.allocatedAmount ?? receipt.allocated_amount ?? 0), 0);
        const unallocated = receipts.filter((receipt) => !receipt.voidedAt && !receipt.voided_at).reduce((sum, receipt) => sum + Number(receipt.unallocatedAmount ?? receipt.unallocated_amount ?? 0), 0);
        const netOutstanding = netCustomerOutstanding(issued, receipts);

        return {
            count: issued.length,
            billed: issued.reduce((sum, invoice) => sum + Number(invoice.grand_total ?? 0), 0),
            outstanding,
            netOutstanding,
            cashReceived,
            allocated,
            unallocated,
        };
    }, [invoices, receipts]);

    const resetInvoiceForm = () => {
        setInvoiceForm({
            customerId: '',
            projectId: selectedProjectId || '',
            invoiceNumber: '',
            invoiceDate: getToday(),
            dueDate: '',
            amount: '',
            notes: '',
        });
        setEditingInvoiceId(null);
        setEditingInvoiceSnapshot(null);
        setPlaceOfSupply('');
    };

    const resetReceiptForm = () => {
        setReceiptForm({
            customerId: '',
            projectId: selectedProjectId || '',
            amount: '',
            paymentMethod: 'cash',
            receivedDate: getToday(),
            referenceNumber: '',
            notes: '',
        });
        setEditingReceiptId(null);
    };

    const ensureCustomerSelection = async (customerId: string) => {
        if (!customerId) {
            throw new Error('Select a customer before creating an invoice.');
        }

        if (customers.some((customer) => customer.id === customerId)) {
            return customerId;
        }

        const party = partyCustomers.find((candidate) => candidate.id === customerId);
        if (!party) {
            throw new Error('Selected customer could not be found.');
        }

        // Contacts may be saved without a mobile number, but invoices and receipts need one on the finance record.
        if (!(party.mobile ?? '').trim()) {
            throw new Error(`Add a 10-digit mobile number to ${party.name} on the Customers page before invoicing them.`);
        }

        const createdResult = await createCustomerResult(company?.companyId ?? '', {
            name: party.name,
            email: party.email ?? '',
            mobile: party.mobile ?? '',
            address: party.address ?? '',
            city: party.city ?? '',
            state: party.state ?? '',
            pincode: party.pincode ?? '',
            gstin: party.gstin ?? '',
            gstRegistrationType: party.gstRegistrationType ?? '',
            gstStateCode: party.gstStateCode ?? '',
            partyId: party.id,
        });

        if (!createdResult.ok) {
            throw new Error(createdResult.error || 'We could not sync this customer with the finance records.');
        }
        const created = createdResult.data;

        setCustomers((previous) => (previous.some((item) => item.id === created.id) ? previous : [...previous, created]));
        return created.id;
    };

    const loadNextInvoiceNumber = () => {
        setNextInvoiceNumber(null);
        void apiGet<{ nextNumber?: string | null }>('/api/invoices/next-sequence').then((result) => {
            setNextInvoiceNumber(result.data?.nextNumber ?? null);
        });
    };

    const loadNextReceiptNumber = () => {
        setNextReceiptNumber(null);
        void apiGet<{ nextNumber?: string | null }>('/api/receipts/next-number').then((result) => {
            setNextReceiptNumber(result.data?.nextNumber ?? null);
        });
    };

    const handleOpenInvoiceForm = (invoice?: any) => {
        if (invoice) {
            setEditingInvoiceId(invoice.id);
            setEditingInvoiceSnapshot(invoice);
            setPlaceOfSupply(invoice.place_of_supply_state_code ?? '');
            setInvoiceForm({
                customerId: customerAlias.get(invoice.customer_id) ?? invoice.customer_id ?? '',
                projectId: invoice.project_id ?? '',
                invoiceNumber: invoice.invoice_number ?? '',
                invoiceDate: invoice.invoice_date ?? getToday(),
                dueDate: invoice.due_date ?? '',
                amount: String(invoice.grand_total ?? 0),
                notes: invoice.notes ?? '',
            });
        } else {
            resetInvoiceForm();
            loadNextInvoiceNumber();
        }
        setShowCreateInvoiceForm(true);
        setShowCreateReceiptForm(false);
    };

    const handleOpenReceiptForm = (receipt?: any) => {
        if (receipt) {
            setEditingReceiptId(receipt.id);
            setEditingReceiptNumber(receipt.receiptNumber ?? receipt.receipt_number ?? '');
            setReceiptForm({
                customerId: customerAlias.get(receipt.customerId ?? receipt.customer_id) ?? receipt.customerId ?? receipt.customer_id ?? '',
                projectId: receipt.projectId ?? receipt.project_id ?? '',
                amount: String(receipt.amount ?? 0),
                paymentMethod: receipt.paymentMethod ?? receipt.payment_method ?? 'cash',
                receivedDate: receipt.receivedDate ?? receipt.received_date ?? getToday(),
                referenceNumber: receipt.referenceNumber ?? receipt.reference_number ?? '',
                notes: receipt.notes ?? '',
            });
        } else {
            resetReceiptForm();
            setEditingReceiptNumber('');
            loadNextReceiptNumber();
        }
        setShowCreateReceiptForm(true);
        setShowCreateInvoiceForm(false);
    };

    const downloadInvoicePdf = async (invoice: any) => {
        const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
            import('jspdf'),
            import('jspdf-autotable'),
        ]);

        const customerName = (customerMap.get(invoice.customer_id ?? '') ?? invoice.customer ?? null)?.name ?? 'Customer';
        const projectName = (projectMap.get(invoice.project_id ?? '') ?? invoice.project ?? null)?.name ?? 'Project';
        const doc = new jsPDF({ unit: 'mm', format: 'a4' });
        const pageWidth = doc.internal.pageSize.getWidth();
        const pageHeight = doc.internal.pageSize.getHeight();
        const margin = 16;

        doc.setFillColor(23, 36, 58);
        doc.rect(0, 0, pageWidth, 26, 'F');
        doc.setTextColor(255, 255, 255);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(18);
        doc.text('INVOICE', margin, 16);
        doc.setFontSize(9);
        doc.text(String(invoice.invoice_number ?? 'Draft Invoice'), pageWidth - margin, 16, { align: 'right' });

        doc.setTextColor(24, 35, 58);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(10);
        const lines = [
            `Customer: ${customerName}`,
            `Project: ${projectName}`,
            `Issue date: ${formatDate(invoice.invoice_date ?? invoice.invoiceDate)}`,
            `Due date: ${formatDate(invoice.due_date ?? invoice.dueDate) || '—'}`,
        ];
        lines.forEach((line, index) => {
            doc.text(line, margin, 40 + index * 7);
        });

        const rows = (Array.isArray(invoice.items) && invoice.items.length > 0 ? invoice.items : [{
            description: 'Professional service / supply item',
            quantity: 1,
            rate: Number(invoice.grand_total ?? 0),
            total_amount: Number(invoice.grand_total ?? 0),
        }]).map((item: any) => [
            item.description ?? 'Item',
            String(item.quantity ?? 1),
            formatCurrency(item.rate ?? 0),
            formatCurrency(item.total_amount ?? item.rate ?? 0),
        ]);

        autoTable(doc, {
            startY: 82,
            head: [['Description', 'Qty', 'Rate', 'Amount']],
            body: rows,
            styles: { fontSize: 9, cellPadding: 3, textColor: [25, 35, 58], lineColor: [215, 220, 230] },
            headStyles: { fillColor: [23, 36, 58], textColor: [255, 255, 255], fontStyle: 'bold' },
            alternateRowStyles: { fillColor: [245, 247, 250] },
            margin: { left: margin, right: margin },
        });

        const finalY = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 90;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10);
        doc.text('Total invoice', pageWidth - 70, finalY + 14);
        doc.setFont('helvetica', 'normal');
        doc.text(formatCurrency(invoice.grand_total ?? 0), pageWidth - margin, finalY + 14, { align: 'right' });

        doc.setDrawColor(225, 230, 235);
        doc.line(margin, pageHeight - 18, pageWidth - margin, pageHeight - 18);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(92, 101, 117);
        doc.text('BuilderDocs Finance — generated from the construction ledger', margin, pageHeight - 10);

        doc.save(invoicePdfFilename(invoice.invoice_number ?? invoice.id, 'invoice'));
    };

    const downloadReceiptPdf = async (receipt: any) => {
        const { default: jsPDF } = await import('jspdf');
        const customerName = (customerMap.get(receipt.customerId ?? receipt.customer_id ?? '') ?? receipt.customer ?? null)?.name ?? 'Customer';
        const projectName = (projectMap.get(receipt.projectId ?? receipt.project_id ?? '') ?? receipt.project ?? null)?.name ?? 'Project';
        const doc = new jsPDF({ unit: 'mm', format: 'a4' });
        const pageWidth = doc.internal.pageSize.getWidth();
        const margin = 16;

        doc.setFillColor(23, 36, 58);
        doc.rect(0, 0, pageWidth, 26, 'F');
        doc.setTextColor(255, 255, 255);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(18);
        doc.text('RECEIPT', margin, 16);
        doc.setFontSize(9);
        doc.text(String(receipt.receiptNumber ?? 'Receipt'), pageWidth - margin, 16, { align: 'right' });

        doc.setTextColor(24, 35, 58);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(10);
        const lines = [
            `Customer: ${customerName}`,
            `Project: ${projectName}`,
            `Date: ${formatDate(receipt.receivedDate ?? receipt.received_date ?? '')}`,
            `Payment method: ${paymentMethodLabel(receipt.paymentMethod ?? receipt.payment_method)}`,
            `Reference: ${receipt.referenceNumber ?? receipt.reference_number ?? '—'}`,
        ];
        lines.forEach((line, index) => {
            doc.text(line, margin, 42 + index * 7);
        });

        doc.setFillColor(244, 247, 250);
        doc.roundedRect(margin, 110, pageWidth - margin * 2, 26, 3, 3, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(11);
        doc.text('Receipt amount', margin + 6, 122);
        doc.text('Used for invoices', margin + 6, 129);
        doc.text('Advance left', margin + 6, 136);
        doc.setFont('helvetica', 'normal');
        doc.text(formatCurrency(receipt.amount ?? 0), pageWidth - margin - 6, 122, { align: 'right' });
        doc.text(formatCurrency(receipt.allocatedAmount ?? receipt.allocated_amount ?? 0), pageWidth - margin - 6, 129, { align: 'right' });
        doc.text(formatCurrency(receipt.unallocatedAmount ?? receipt.unallocated_amount ?? 0), pageWidth - margin - 6, 136, { align: 'right' });

        doc.setDrawColor(225, 230, 235);
        doc.line(margin, 166, pageWidth - margin, 166);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(92, 101, 117);
        doc.text('BuilderDocs Finance — generated from the construction ledger', margin, 175);

        doc.save(receiptPdfFilename(receipt.receiptNumber ?? receipt.id, 'receipt'));
    };

    const openInvoiceFormForCreate = () => {
        resetInvoiceForm();
        loadNextInvoiceNumber();
        setShowCreateInvoiceForm(true);
        setShowCreateReceiptForm(false);
    };

    const openReceiptFormForCreate = () => {
        resetReceiptForm();
        const owner = projectCustomerOptionId(projectMap.get(selectedProjectId), customerAlias);
        if (owner) setReceiptForm((previous) => ({ ...previous, customerId: owner }));
        setEditingReceiptNumber('');
        loadNextReceiptNumber();
        setShowCreateReceiptForm(true);
        setShowCreateInvoiceForm(false);
    };

    // "Payment received" on a project opens this page with the form ready: ?projectId=…&new=receipt&amount=…
    useEffect(() => {
        if (loading || searchParams.get('new') !== 'receipt') return;
        openReceiptFormForCreate();
        const amount = searchParams.get('amount');
        if (amount) setReceiptForm((previous) => ({ ...previous, amount }));
        const rest = new URLSearchParams(searchParams);
        rest.delete('new');
        rest.delete('amount');
        setSearchParams(rest, { replace: true });
    }, [loading, searchParams]);

    const handleDeleteInvoice = async () => {
        if (!deleteInvoiceId) return;
        const result = await apiDelete<{ ok?: boolean; error?: string }>(`/api/invoices/${deleteInvoiceId}`);
        if (result.error) {
            push('error', result.error);
            return;
        }
        push('success', 'Invoice deleted.');
        setDeleteInvoiceId(null);
        await loadData();
    };

    const handleDeleteReceipt = async () => {
        if (!deleteReceiptId) return;
        if (!receiptVoidReason.trim()) {
            push('error', 'Enter a reason before cancelling this payment.');
            return;
        }

        const result = await apiDelete<{ ok?: boolean; error?: string }>(`/api/receipts/${deleteReceiptId}`, { reason: receiptVoidReason.trim() });
        if (result.error) {
            push('error', result.error);
            return;
        }
        push('success', 'Payment cancelled. It no longer counts as money received.');
        setDeleteReceiptId(null);
        setReceiptVoidReason('');
        await loadData();
    };

    const openAppliedPayments = async (receiptId: string, receiptNumber: string) => {
        setAppliedTarget({ receiptId, receiptNumber });
        setAppliedRows([]);
        setAppliedLoading(true);
        const result = await apiGet<{ allocations?: any[] }>(`/api/receipts/${receiptId}/allocations`);
        setAppliedLoading(false);
        if (result.error) {
            push('error', result.error);
            return;
        }
        setAppliedRows((result.data?.allocations ?? []).map((row: any) => ({
            id: row.id,
            invoiceId: row.invoiceId ?? row.invoice_id,
            allocatedAmount: Number(row.allocatedAmount ?? row.allocated_amount ?? 0),
            createdAt: row.createdAt ?? row.created_at ?? null,
        })));
    };

    const handleRemoveAllocation = async () => {
        if (!removeAllocation || !appliedTarget) return;
        if (!removeReason.trim()) {
            push('error', 'Enter a reason before removing this payment.');
            return;
        }
        const result = await apiDelete<{ removedAmount?: number }>(
            `/api/receipts/${appliedTarget.receiptId}/allocations/${removeAllocation.id}`,
            { reason: removeReason.trim() },
        );
        if (result.error) {
            push('error', result.error);
            return;
        }
        push('success', `${formatCurrency(result.data?.removedAmount ?? removeAllocation.allocatedAmount)} taken off the invoice and returned to ${appliedTarget.receiptNumber}.`);
        setRemoveAllocation(null);
        setRemoveReason('');
        await loadData();
        await openAppliedPayments(appliedTarget.receiptId, appliedTarget.receiptNumber);
    };

    const handleSaveInvoice = async () => {
        if (!invoiceForm.customerId) {
            push('error', 'Select a customer before creating an invoice.');
            return;
        }

        if (!invoiceForm.amount || Number(invoiceForm.amount) <= 0) {
            push('error', 'Invoice amount must be greater than zero.');
            return;
        }

        setSavingInvoice(true);
        try {
            const resolvedCustomerId = await ensureCustomerSelection(invoiceForm.customerId);
            setInvoiceForm((previous) => ({ ...previous, customerId: resolvedCustomerId }));

            const common = {
                customer_id: resolvedCustomerId,
                project_id: invoiceForm.projectId || null,
                invoice_date: invoiceForm.invoiceDate || getToday(),
                due_date: invoiceForm.dueDate || null,
                notes: invoiceForm.notes || null,
            };
            const amount = Number(invoiceForm.amount);
            if (editingInvoiceSnapshot?.is_gst_invoice) {
                if (!/^\d{2}$/.test(placeOfSupply.trim())) {
                    push('error', 'Enter the place of supply as a two-digit GST state code, for example 27.');
                    return;
                }
                Object.assign(common, { place_of_supply_state_code: placeOfSupply.trim() });
            }

            let result;
            if (editingInvoiceId && editingInvoiceSnapshot) {
                // An edit sends only what this form can change; saved line items, tax, discount and GST stay as stored.
                const amountChanged = isSimpleInvoice(editingInvoiceSnapshot)
                    && Math.round(amount * 100) !== Math.round(Number(editingInvoiceSnapshot.grand_total ?? 0) * 100);
                const [existingItem] = editingInvoiceSnapshot.items ?? [];
                const updatePayload = amountChanged
                    ? {
                        ...common,
                        items: [{
                            description: existingItem?.description || 'Professional service / supply item',
                            quantity: 1,
                            unit: existingItem?.unit || 'nos',
                            rate: amount,
                            tax_percentage: 0,
                            total_amount: amount,
                        }],
                    }
                    : common;
                result = await apiPut<{ invoice: any }>(`/api/invoices/${editingInvoiceId}`, updatePayload);
            } else {
                result = await apiPost<{ invoice: any }>('/api/invoices', {
                    invoice: {
                        ...common,
                        status: 'Draft',
                        supply_type: 'intra_state',
                        is_gst_invoice: false,
                        tax_inclusive: false,
                        items: [
                            {
                                description: 'Professional service / supply item',
                                quantity: 1,
                                unit: 'nos',
                                rate: amount,
                                tax_percentage: 0,
                                total_amount: amount,
                            },
                        ],
                    },
                });
            }

            if (result.error) {
                push('error', result.error);
                return;
            }

            push('success', editingInvoiceId ? 'Invoice updated successfully.' : 'Invoice saved successfully.');
            setShowCreateInvoiceForm(false);
            resetInvoiceForm();
            await loadData();
        } finally {
            setSavingInvoice(false);
        }
    };

    const handleSaveReceipt = async () => {
        if (!receiptForm.customerId || !receiptForm.amount || Number(receiptForm.amount) <= 0) {
            push('error', 'Customer and receipt amount are required.');
            return;
        }

        const existingReceipt = editingReceiptId ? receipts.find((item) => item.id === editingReceiptId) : null;
        const allocatedAmount = Number(existingReceipt?.allocatedAmount ?? existingReceipt?.allocated_amount ?? 0);
        if (editingReceiptId && allocatedAmount > 0) {
            push('error', 'This payment has paid an invoice, so it cannot be edited. Cancel it and record it again.');
            return;
        }

        setSavingReceipt(true);
        try {
            const resolvedCustomerId = await ensureCustomerSelection(receiptForm.customerId);
            setReceiptForm((previous) => ({ ...previous, customerId: resolvedCustomerId }));

            const body = {
                customerId: resolvedCustomerId,
                projectId: receiptForm.projectId || null,
                amount: Number(receiptForm.amount),
                receivedDate: receiptForm.receivedDate || getToday(),
                paymentMethod: receiptForm.paymentMethod || 'cash',
                referenceNumber: receiptForm.referenceNumber || null,
                notes: receiptForm.notes || null,
            };

            const result = editingReceiptId
                ? await apiPut<{ receipt: any }>(`/api/receipts/${editingReceiptId}`, body)
                : await apiPost<{ receipt: any }>('/api/receipts', { receipt: body });

            if (result.error) {
                push('error', result.error);
                return;
            }

            push('success', editingReceiptId ? 'Payment updated.' : receiptSavedWords(result.data?.receipt));
            setShowCreateReceiptForm(false);
            resetReceiptForm();
            await loadData();
        } finally {
            setSavingReceipt(false);
        }
    };

    const handleCreateInvoice = async () => {
        await handleSaveInvoice();
    };

    const handleIssueInvoice = async (id: string) => {
        const result = await apiPost<{ invoice: any }>(`/api/invoices/${id}/issue`, {});
        if (result.error) {
            push('error', result.error);
            return;
        }
        push('success', 'Invoice issued.');
        await loadData();
    };

    const handleCancelInvoice = async (id: string) => {
        const result = await apiPost<{ invoice: any }>(`/api/invoices/${id}/cancel`, {});
        if (result.error) {
            push('error', result.error);
            return;
        }
        push('success', 'Invoice cancelled.');
        await loadData();
    };

    const handleConfirmInvoiceAction = async () => {
        if (!pendingInvoiceAction) return;
        const { type, invoice } = pendingInvoiceAction;
        setPendingInvoiceAction(null);
        if (type === 'issue') await handleIssueInvoice(invoice.id);
        else await handleCancelInvoice(invoice.id);
    };

    const handleCreateReceipt = async () => {
        await handleSaveReceipt();
    };

    const handleAllocate = async () => {
        if (!allocationTarget || !allocationInvoiceId || !allocationAmount || Number(allocationAmount) <= 0) {
            push('error', 'Choose an invoice and enter a valid amount to adjust.');
            return;
        }

        const result = await apiPost<{
            allocation?: any;
            receiptRemaining?: number;
            invoiceOutstanding?: number;
            receiptRemainingAfter?: number;
            invoiceOutstandingAfter?: number;
            allocatedAmount?: number;
            error?: string;
        }>(`/api/receipts/${allocationTarget.receiptId}/allocations`, {
            invoiceId: allocationInvoiceId,
            amount: Number(allocationAmount),
        });

        if (result.error) {
            push('error', result.error);
            return;
        }

        const allocationData = result.data;

        const receiptRemainingAfter = Number(allocationData?.receiptRemainingAfter ?? allocationData?.receiptRemaining);
        if (Number.isFinite(receiptRemainingAfter)) {
            setReceipts((previous) => previous.map((receipt) => {
                if ((receipt.id ?? receipt.receiptId) !== allocationTarget.receiptId) return receipt;
                const amount = Number(receipt.amount ?? 0);
                const unallocatedAmount = Math.max(0, receiptRemainingAfter);
                return {
                    ...receipt,
                    unallocatedAmount,
                    allocatedAmount: Math.max(0, amount - unallocatedAmount),
                };
            }));
        }

        const invoiceOutstandingAfter = Number(allocationData?.invoiceOutstandingAfter ?? allocationData?.invoiceOutstanding);
        if (Number.isFinite(invoiceOutstandingAfter)) {
            setInvoices((previous) => previous.map((invoice) => {
                if ((invoice.id ?? invoice.invoiceId) !== allocationInvoiceId) return invoice;
                const grandTotal = Number(invoice.grand_total ?? invoice.grandTotal ?? 0);
                const outstanding = Math.max(0, invoiceOutstandingAfter);
                return {
                    ...invoice,
                    outstanding_amount: outstanding,
                    outstandingAmount: outstanding,
                    paid_amount: Math.max(0, grandTotal - outstanding),
                    paidAmount: Math.max(0, grandTotal - outstanding),
                };
            }));
        }

        const appliedAmount = Number(allocationData?.allocatedAmount ?? allocationData?.allocation?.amount);
        const requestedAmount = Number(allocationAmount);
        if (Number.isFinite(appliedAmount) && appliedAmount > 0 && appliedAmount < requestedAmount) {
            push('success', `${formatCurrency(appliedAmount)} adjusted from ${allocationTarget.receiptNumber}, less than the ${formatCurrency(requestedAmount)} requested, because that is all the receipt or invoice had left.`);
        } else if (Number.isFinite(appliedAmount) && appliedAmount > 0) {
            push('success', `${formatCurrency(appliedAmount)} adjusted from ${allocationTarget.receiptNumber} against the invoice.`);
        } else {
            push('success', `Adjusted against invoice: ${allocationTarget.receiptNumber}`);
        }
        setAllocationTarget(null);
        setAllocationInvoiceId('');
        setAllocationAmount('');
        await loadData();
    };


    type InvoiceRow = (typeof invoices)[number];
    type ReceiptRow = (typeof receipts)[number];

    const invoiceColumns: Column<InvoiceRow>[] = [
        {
            key: 'invoice',
            header: 'Invoice',
            sortValue: (i) => i.invoice_number ?? null,
            cell: (i) => <span className="font-semibold text-[var(--text)]">{i.invoice_number ?? '—'}</span>,
        },
        {
            key: 'customer',
            header: 'Customer',
            cell: (i) => <CellText>{(customerMap.get(i.customer_id ?? '') ?? i.customer ?? null)?.name ?? 'Unknown customer'}</CellText>,
        },
        {
            key: 'project',
            header: 'Project',
            cell: (i) => <CellText>{(projectMap.get(i.project_id ?? '') ?? i.project ?? null)?.name ?? 'General'}</CellText>,
        },
        {
            key: 'amount',
            header: 'Amount',
            align: 'right',
            sortValue: (i) => Number(i.grand_total ?? 0),
            cell: (i) => <span className="font-medium tabular-nums text-[var(--text)]">{formatCurrency(i.grand_total ?? 0)}</span>,
        },
        {
            key: 'paid',
            header: 'Paid',
            align: 'right',
            sortValue: (i) => Number(i.paid_amount ?? i.paidAmount ?? 0),
            cell: (i) => <span className="tabular-nums text-[var(--text)]">{formatCurrency(i.paid_amount ?? i.paidAmount ?? 0)}</span>,
        },
        {
            key: 'outstanding',
            header: 'Pending',
            align: 'right',
            sortValue: (i) => Number(i.outstanding_amount ?? i.outstandingAmount ?? Math.max(0, Number(i.grand_total ?? 0) - Number(i.paid_amount ?? i.paidAmount ?? 0))),
            cell: (i) => {
                const grandTotal = Number(i.grand_total ?? 0);
                const paid = Number(i.paid_amount ?? i.paidAmount ?? 0);
                const outstanding = Number(i.outstanding_amount ?? i.outstandingAmount ?? Math.max(0, grandTotal - paid));
                return <span className="tabular-nums text-[var(--text)]">{formatCurrency(outstanding)}</span>;
            },
        },
        {
            key: 'status',
            header: 'Status',
            cell: (i) => {
                const paymentStatus = invoicePaymentStatus(i, getToday());
                return (
                    <span className="inline-flex flex-wrap items-center gap-1.5">
                        <StatusPill label={String(i.status ?? 'Draft')} tone={i.status === 'Cancelled' ? 'danger' : i.status === 'Issued' ? 'success' : 'info'} />
                        {paymentStatus && <StatusPill label={paymentStatus} tone={invoicePaymentStatusTone(paymentStatus)} />}
                    </span>
                );
            },
        },
        {
            key: 'actions',
            header: 'Actions',
            kind: 'actions',
            cell: (i) => (
                <RowActions>
                    {String(i.status ?? 'Draft') === 'Draft' && (
                        <>
                            <AppButton variant="secondary" className="!min-h-[36px] !px-2.5 !py-1 text-xs" onClick={() => handleOpenInvoiceForm(i)}>
                                <Pencil className="h-3.5 w-3.5" />
                                Edit
                            </AppButton>
                            <AppButton variant="outline" className="!min-h-[36px] !px-2.5 !py-1 text-xs" onClick={() => setPendingInvoiceAction({ type: 'issue', invoice: i })}>
                                Issue
                            </AppButton>
                            <RowMenu
                                label={`More actions for invoice ${i.invoice_number ?? ''}`.trim()}
                                items={[
                                    { label: 'Download PDF', icon: <Download className="h-4 w-4" />, onSelect: () => void downloadInvoicePdf(i) },
                                    { label: 'Delete draft', icon: <Trash2 className="h-4 w-4" />, danger: true, onSelect: () => setDeleteInvoiceId(i.id) },
                                ]}
                            />
                        </>
                    )}
                    {String(i.status ?? 'Draft') === 'Issued' && (
                        <>
                            <AppButton variant="secondary" className="!min-h-[36px] !px-2.5 !py-1 text-xs" onClick={() => void downloadInvoicePdf(i)}>
                                <Download className="h-3.5 w-3.5" />
                                PDF
                            </AppButton>
                            <AppButton variant="outline" className="!min-h-[36px] !px-2.5 !py-1 text-xs" onClick={() => setPendingInvoiceAction({ type: 'cancel', invoice: i })}>
                                Cancel
                            </AppButton>
                        </>
                    )}
                </RowActions>
            ),
        },
    ];

    const receiptColumns: Column<ReceiptRow>[] = [
        {
            key: 'receipt',
            header: 'Receipt',
            sortValue: (r) => r.receiptNumber ?? null,
            cell: (r) => (
                <span className="inline-flex items-center gap-2">
                    <span className={`font-semibold ${r.voidedAt || r.voided_at ? 'text-[var(--text-muted)] line-through' : 'text-[var(--text)]'}`}>{r.receiptNumber ?? '—'}</span>
                    {(r.voidedAt || r.voided_at) && <StatusPill label="Cancelled" tone="danger" />}
                </span>
            ),
        },
        {
            key: 'customer',
            header: 'Customer',
            cell: (r) => <CellText>{(customerMap.get(r.customerId ?? '') ?? r.customer ?? null)?.name ?? 'Unknown customer'}</CellText>,
        },
        {
            key: 'project',
            header: 'Project',
            cell: (r) => <CellText>{(projectMap.get(r.projectId ?? '') ?? r.project ?? null)?.name ?? 'General'}</CellText>,
        },
        {
            key: 'date',
            header: 'Date',
            align: 'right',
            sortValue: (r) => String(r.receivedDate ?? r.received_date ?? ''),
            cell: (r) => <span className="tabular-nums text-[var(--text)]">{formatDate(r.receivedDate ?? r.received_date ?? '')}</span>,
        },
        {
            key: 'method',
            header: 'Method',
            cell: (r) => <CellText>{paymentMethodLabel(r.paymentMethod ?? r.payment_method)}</CellText>,
        },
        {
            key: 'amount',
            header: 'Received',
            align: 'right',
            sortValue: (r) => Number(r.amount ?? 0),
            cell: (r) => <span className="font-medium tabular-nums text-[var(--text)]">{formatCurrency(r.amount ?? 0)}</span>,
        },
        {
            key: 'allocated',
            header: 'Used for invoices',
            align: 'right',
            sortValue: (r) => Number(r.allocatedAmount ?? r.allocated_amount ?? 0),
            cell: (r) => <span className="tabular-nums text-[var(--text)]">{formatCurrency(r.allocatedAmount ?? r.allocated_amount ?? 0)}</span>,
        },
        {
            key: 'unallocated',
            header: 'Advance left',
            align: 'right',
            sortValue: (r) => Number(r.unallocatedAmount ?? r.unallocated_amount ?? 0),
            cell: (r) => <span className="tabular-nums text-[var(--text)]">{formatCurrency(r.unallocatedAmount ?? r.unallocated_amount ?? 0)}</span>,
        },
        {
            key: 'actions',
            header: 'Actions',
            kind: 'actions',
            cell: (r) => {
                const allocatedAmount = Number(r.allocatedAmount ?? r.allocated_amount ?? 0);
                const unallocatedAmount = Number(r.unallocatedAmount ?? r.unallocated_amount ?? 0);
                const isVoided = Boolean(r.voidedAt || r.voided_at);
                const readOnlyReceipt = allocatedAmount > 0 || isVoided;
                const readOnlyReason = isVoided ? 'Cancelled receipts are read-only.' : 'This payment has paid an invoice. To correct it, cancel it and record it again.';

                return (
                    <RowActions>
                        <AppButton
                            variant="secondary"
                            className="!min-h-[32px] !px-2 !py-1 text-xs"
                            disabled={readOnlyReceipt}
                            title={readOnlyReceipt ? readOnlyReason : 'Edit this receipt'}
                            onClick={() => handleOpenReceiptForm(r)}
                        >
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
                        </AppButton>
                        <AppButton
                            variant="secondary"
                            className="!min-h-[32px] !px-2 !py-1 text-xs"
                            disabled={isVoided}
                            title={isVoided ? 'This payment is already cancelled.' : 'Cancel this payment'}
                            onClick={() => setDeleteReceiptId(r.id)}
                        >
                            <Trash2 className="h-3.5 w-3.5" />
                            Cancel
                        </AppButton>
                        <AppButton variant="secondary" className="!min-h-[32px] !px-2 !py-1 text-xs" onClick={() => void downloadReceiptPdf(r)}>
                            <Download className="h-3.5 w-3.5" />
                            PDF
                        </AppButton>
                        <AppButton
                            variant="secondary"
                            className="!min-h-[32px] !px-2.5 !py-1 text-xs"
                            disabled={unallocatedAmount <= 0 || isVoided}
                            title={isVoided ? 'Cancelled receipts cannot be adjusted against invoices.' : unallocatedAmount <= 0 ? 'This receipt has no remaining balance to adjust.' : 'Adjust this receipt against an invoice'}
                            onClick={() => {
                                setAllocationTarget({
                                    receiptId: r.id,
                                    receiptNumber: r.receiptNumber ?? 'Receipt',
                                    customerId: r.customerId ?? r.customer_id ?? null,
                                    projectId: r.projectId ?? r.project_id ?? null,
                                });
                                setAllocationInvoiceId('');
                                setAllocationAmount('');
                            }}
                        >
                            <Plus className="h-3.5 w-3.5" />
                            Use for invoice
                        </AppButton>
                        {allocatedAmount > 0 && (
                            <AppButton
                                variant="secondary"
                                className="!min-h-[32px] !px-2.5 !py-1 text-xs"
                                title="See which invoices this payment paid"
                                onClick={() => void openAppliedPayments(r.id, r.receiptNumber ?? 'Receipt')}
                            >
                                See invoices
                            </AppButton>
                        )}
                    </RowActions>
                );
            },
        },
    ];

    return (
        <div className="space-y-5">
            <ConfirmDialog
                open={!!deleteInvoiceId}
                title="Delete draft invoice"
                message="This draft will be removed from your invoice list. It is kept in your records as a cancelled invoice, and its number is not reused."
                confirmLabel="Delete draft"
                danger
                onConfirm={() => void handleDeleteInvoice()}
                onCancel={() => setDeleteInvoiceId(null)}
            />
            <ConfirmDialog
                open={pendingInvoiceAction?.type === 'issue'}
                title={`Issue invoice ${pendingInvoiceAction?.invoice?.invoice_number ?? ''}`.trim()}
                message={pendingInvoiceAction ? (
                    <>
                        <p>
                            {formatCurrency(pendingInvoiceAction.invoice.grand_total)} will be invoiced to {customerMap.get(pendingInvoiceAction.invoice.customer_id)?.name ?? 'this customer'}
                            {' '}and counted in invoiced totals and pending from customer.
                        </p>
                        <p className="mt-2">An issued invoice can no longer be edited. It can only be cancelled, and only while no payments are adjusted against it.</p>
                    </>
                ) : null}
                confirmLabel="Issue invoice"
                onConfirm={() => void handleConfirmInvoiceAction()}
                onCancel={() => setPendingInvoiceAction(null)}
            />
            <ConfirmDialog
                open={pendingInvoiceAction?.type === 'cancel'}
                title={`Cancel invoice ${pendingInvoiceAction?.invoice?.invoice_number ?? ''}`.trim()}
                message={pendingInvoiceAction ? (
                    <>
                        <p>
                            {formatCurrency(pendingInvoiceAction.invoice.grand_total)} for {customerMap.get(pendingInvoiceAction.invoice.customer_id)?.name ?? 'this customer'} will be removed from billed totals and outstanding.
                        </p>
                        <p className="mt-2">The invoice stays in your records as cancelled and cannot be re-issued. If payments are adjusted against it, remove them first from the receipt's Applied list.</p>
                    </>
                ) : null}
                confirmLabel="Cancel invoice"
                cancelLabel="Keep invoice"
                danger
                onConfirm={() => void handleConfirmInvoiceAction()}
                onCancel={() => setPendingInvoiceAction(null)}
            />
            <ConfirmDialog
                open={!!deleteReceiptId}
                title="Cancel this payment?"
                message={(
                    <>
                        <p>The payment stays in your records, marked cancelled, and stops counting as money received. If it paid an invoice, that amount becomes pending again.</p>
                        <VoidReasonField value={receiptVoidReason} onChange={setReceiptVoidReason} />
                    </>
                )}
                confirmLabel="Cancel payment" cancelLabel="Keep payment"
                danger
                onConfirm={() => void handleDeleteReceipt()}
                onCancel={() => { setDeleteReceiptId(null); setReceiptVoidReason(''); }}
            />
            <ConfirmDialog
                open={!!removeAllocation}
                title="Remove adjustment"
                message={removeAllocation ? (
                    <>
                        <p>
                            {formatCurrency(removeAllocation.allocatedAmount)} will be taken off invoice {invoices.find((invoice) => invoice.id === removeAllocation.invoiceId)?.invoice_number ?? ''}.
                            {' '}The invoice becomes pending again by that amount, and the receipt gets the amount back to adjust elsewhere. The removal is recorded with your reason.
                        </p>
                        <VoidReasonField value={removeReason} onChange={setRemoveReason} placeholder="For example: adjusted against the wrong invoice" />
                    </>
                ) : null}
                confirmLabel="Remove payment"
                danger
                onConfirm={() => void handleRemoveAllocation()}
                onCancel={() => { setRemoveAllocation(null); setRemoveReason(''); }}
            />
            <PageHeader
                title={selectedProjectId ? `Invoices & Payments — ${projects.find((project) => project.id === selectedProjectId)?.name ?? 'Project'}` : 'Invoices & Payments'}
                description="Track invoices, customer payments, and project-level payments received in one place."
                actions={
                    <div className="flex flex-wrap gap-2">
                        <AppButton variant="secondary" onClick={() => {
                            if (showCreateReceiptForm) {
                                setShowCreateReceiptForm(false);
                                resetReceiptForm();
                            } else {
                                openReceiptFormForCreate();
                            }
                        }}>
                            <Plus className="h-4 w-4" />
                            {showCreateReceiptForm ? 'Close payment' : 'Add payment'}
                        </AppButton>
                        <AppButton onClick={() => {
                            if (showCreateInvoiceForm) {
                                setShowCreateInvoiceForm(false);
                                resetInvoiceForm();
                            } else {
                                openInvoiceFormForCreate();
                            }
                        }}>
                            <Plus className="h-4 w-4" />
                            {showCreateInvoiceForm ? 'Close invoice' : 'Add invoice'}
                        </AppButton>
                    </div>
                }
            />

            <PremiumCard className="p-3.5 md:p-4">
                <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                    <div>
                        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--text-secondary)]">Project view</p>
                        <p className="mt-1 text-sm text-[var(--text)]">
                            {selectedProjectId ? 'Showing only this project’s financial records.' : 'Showing all company financial records.'}
                        </p>
                    </div>
                    <div className="flex items-center gap-2">
                        <select
                            value={selectedProjectId}
                            onChange={(event) => setProjectScope(event.target.value)}
                            className="input-shell w-full md:w-72"
                        >
                            <option value="">All projects</option>
                            {projects.map((project) => (
                                <option key={project.id} value={project.id}>{project.name}</option>
                            ))}
                        </select>
                        {selectedProjectId && (
                            <AppButton variant="secondary" onClick={() => setProjectScope('')}>
                                View all
                            </AppButton>
                        )}
                    </div>
                </div>
            </PremiumCard>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 min-[1680px]:grid-cols-6">
                <StatCard compact label="Invoices" value={totals.count} sub="Active records" className="min-h-[96px]" />
                <StatCard compact label="Total Invoiced" value={formatCurrency(totals.billed)} sub="Invoiced amount" className="min-h-[96px]" />
                <StatCard compact label="Pending from Customer" value={formatCurrency(totals.netOutstanding)} sub={totals.netOutstanding < totals.outstanding ? `After advances · before advances ${formatCurrency(totals.outstanding)}` : 'Pending from customers'} className="min-h-[96px]" />
                <StatCard compact label="Total Payments Received" value={formatCurrency(totals.cashReceived)} sub="Actual cash in" className="min-h-[96px]" />
                <StatCard compact label="Used for invoices" value={formatCurrency(totals.allocated)} sub="Payments that paid an invoice" className="min-h-[96px]" />
                <StatCard compact label="Advance" value={formatCurrency(totals.unallocated)} sub="Paid, but no invoice yet" className="min-h-[96px]" />
            </div>

            {showCreateInvoiceForm && (
                <Modal eyebrow="Invoice" title={editingInvoiceId ? 'Edit draft invoice' : 'Create draft invoice'} onClose={() => { setShowCreateInvoiceForm(false); resetInvoiceForm(); }} size="xl">
                    <div className="grid gap-4 md:grid-cols-2">
                        <label className="space-y-2 text-sm text-[var(--text)]">
                            <span>Customer <span className="text-[var(--danger)]" aria-hidden="true">*</span></span>
                            <select
                                value={invoiceForm.customerId}
                                onChange={(event) => {
                                    const customerId = event.target.value;
                                    setInvoiceForm((previous) => {
                                        const owner = projectCustomerOptionId(projectMap.get(previous.projectId), customerAlias);
                                        return { ...previous, customerId, projectId: owner && customerId && owner !== customerId ? '' : previous.projectId };
                                    });
                                }}
                                className="input-shell"
                            >
                                <option value="">Select customer</option>
                                {customerOptions
                                    .filter((customer) => !inactiveOptionIds.has(customer.id) || customer.id === (customerAlias.get(invoiceForm.customerId) ?? invoiceForm.customerId))
                                    .map((customer) => (
                                        <option key={customer.id} value={customer.id}>{customer.name}{inactiveOptionIds.has(customer.id) ? ' (inactive)' : ''}</option>
                                    ))}
                            </select>
                        </label>

                        <label className="space-y-2 text-sm text-[var(--text)]">
                            <span>Project</span>
                            <select
                                value={invoiceForm.projectId}
                                onChange={(event) => {
                                    const projectId = event.target.value;
                                    const owner = projectCustomerOptionId(projectMap.get(projectId), customerAlias);
                                    setInvoiceForm((previous) => ({ ...previous, projectId, customerId: owner ?? previous.customerId }));
                                }}
                                className="input-shell"
                            >
                                <option value="">Company-wide / general</option>
                                {projectsForCustomer(projects, invoiceForm.customerId, customerAlias, invoiceForm.projectId).map((project) => (
                                    <option key={project.id} value={project.id}>{project.name}</option>
                                ))}
                            </select>
                        </label>

                        <label className="space-y-2 text-sm text-[var(--text)]">
                            <span>Invoice number</span>
                            <input
                                value={editingInvoiceId ? invoiceForm.invoiceNumber : (nextInvoiceNumber ?? '')}
                                readOnly
                                aria-readonly="true"
                                className="input-shell cursor-not-allowed bg-[var(--surface-soft)] text-[var(--text-muted)]"
                                placeholder="Assigned automatically when saved"
                            />
                            <span className="block text-xs text-[var(--text-muted)]">
                                {editingInvoiceId
                                    ? 'Invoice numbers cannot be changed.'
                                    : 'Assigned automatically from your company series when you save. If someone else saves an invoice first, you get the next number.'}
                            </span>
                        </label>

                        <label className="space-y-2 text-sm text-[var(--text)]">
                            <span>Invoice date</span>
                            <input
                                type="date"
                                value={invoiceForm.invoiceDate}
                                onChange={(event) => setInvoiceForm((previous) => ({ ...previous, invoiceDate: event.target.value }))}
                                className="input-shell"
                            />
                        </label>

                        {editingInvoiceSnapshot?.is_gst_invoice && (
                            <label className="space-y-2 text-sm text-[var(--text)]">
                                <span>Place of supply (GST state code)</span>
                                <input
                                    value={placeOfSupply}
                                    onChange={(event) => setPlaceOfSupply(event.target.value.replace(/\D/g, '').slice(0, 2))}
                                    className="input-shell"
                                    inputMode="numeric"
                                    placeholder="27"
                                />
                                <span className="block text-xs text-[var(--text-muted)]">Required for GST invoices. Two digits, for example 27 for Maharashtra.</span>
                            </label>
                        )}

                        <label className="space-y-2 text-sm text-[var(--text)]">
                            <span>Due date</span>
                            <input
                                type="date"
                                value={invoiceForm.dueDate}
                                onChange={(event) => setInvoiceForm((previous) => ({ ...previous, dueDate: event.target.value }))}
                                className="input-shell"
                            />
                        </label>

                        <label className="space-y-2 text-sm text-[var(--text)]">
                            <span>Amount <span className="text-[var(--danger)]" aria-hidden="true">*</span></span>
                            <input
                                type="number"
                                step="0.01"
                                value={invoiceForm.amount}
                                onChange={(event) => setInvoiceForm((previous) => ({ ...previous, amount: event.target.value }))}
                                className="input-shell"
                                placeholder="250000"
                                disabled={invoiceAmountLocked}
                            />
                            {invoiceAmountLocked && (
                                <span className="block text-xs text-[var(--text-muted)]">This draft has multiple lines, tax or a discount. Its line items and total are kept as saved.</span>
                            )}
                        </label>

                        <label className="space-y-2 text-sm text-[var(--text)] md:col-span-2">
                            <span>Notes</span>
                            <textarea
                                value={invoiceForm.notes}
                                onChange={(event) => setInvoiceForm((previous) => ({ ...previous, notes: event.target.value }))}
                                className="input-shell min-h-[96px]"
                                placeholder="Invoice notes"
                            />
                        </label>
                    </div>

                    <div className="mt-5 flex justify-end gap-2">
                        <AppButton variant="secondary" onClick={() => { setShowCreateInvoiceForm(false); resetInvoiceForm(); }}>
                            Cancel
                        </AppButton>
                        <AppButton onClick={() => void handleCreateInvoice()} loading={savingInvoice} loadingText={editingInvoiceId ? 'Updating invoice' : 'Saving invoice'}>
                            {editingInvoiceId ? 'Update invoice' : 'Save draft'}
                        </AppButton>
                    </div>
                </Modal>
            )}

            {showCreateReceiptForm && (
                <Modal eyebrow="Payment" title={editingReceiptId ? 'Edit payment' : 'Payment received'} onClose={() => { setShowCreateReceiptForm(false); resetReceiptForm(); }} size="xl">
                    <div className="grid gap-4 md:grid-cols-2">
                        <label className="space-y-2 text-sm text-[var(--text)] md:col-span-2">
                            <span>Receipt number</span>
                            <input
                                value={editingReceiptId ? editingReceiptNumber : (nextReceiptNumber ?? '')}
                                readOnly
                                aria-readonly="true"
                                className="input-shell cursor-not-allowed bg-[var(--surface-soft)] text-[var(--text-muted)]"
                                placeholder="Assigned automatically when saved"
                            />
                            <span className="block text-xs text-[var(--text-muted)]">
                                {editingReceiptId
                                    ? 'Receipt numbers cannot be changed.'
                                    : 'Assigned automatically from your company series when you save. If someone else saves a receipt first, you get the next number.'}
                            </span>
                        </label>

                        <label className="space-y-2 text-sm text-[var(--text)]">
                            <span>Customer <span className="text-[var(--danger)]" aria-hidden="true">*</span></span>
                            <select
                                value={receiptForm.customerId}
                                onChange={(event) => {
                                    const customerId = event.target.value;
                                    setReceiptForm((previous) => {
                                        const owner = projectCustomerOptionId(projectMap.get(previous.projectId), customerAlias);
                                        return { ...previous, customerId, projectId: owner && customerId && owner !== customerId ? '' : previous.projectId };
                                    });
                                }}
                                className="input-shell"
                            >
                                <option value="">Select customer</option>
                                {customerOptions.map((customer) => (
                                    <option key={customer.id} value={customer.id}>{customer.name}</option>
                                ))}
                            </select>
                        </label>

                        <label className="space-y-2 text-sm text-[var(--text)]">
                            <span>Project</span>
                            <select
                                value={receiptForm.projectId}
                                onChange={(event) => {
                                    const projectId = event.target.value;
                                    const owner = projectCustomerOptionId(projectMap.get(projectId), customerAlias);
                                    setReceiptForm((previous) => ({ ...previous, projectId, customerId: owner ?? previous.customerId }));
                                }}
                                className="input-shell"
                            >
                                <option value="">General / company level</option>
                                {projectsForCustomer(projects, receiptForm.customerId, customerAlias, receiptForm.projectId).map((project) => (
                                    <option key={project.id} value={project.id}>{project.name}</option>
                                ))}
                            </select>
                        </label>

                        <label className="space-y-2 text-sm text-[var(--text)]">
                            <span>Amount <span className="text-[var(--danger)]" aria-hidden="true">*</span></span>
                            <input
                                type="number"
                                step="0.01"
                                value={receiptForm.amount}
                                onChange={(event) => setReceiptForm((previous) => ({ ...previous, amount: event.target.value }))}
                                className="input-shell"
                                placeholder="25000"
                            />
                        </label>

                        <label className="space-y-2 text-sm text-[var(--text)]">
                            <span>Received date</span>
                            <input
                                type="date"
                                value={receiptForm.receivedDate}
                                onChange={(event) => setReceiptForm((previous) => ({ ...previous, receivedDate: event.target.value }))}
                                className="input-shell"
                            />
                        </label>

                        <label className="space-y-2 text-sm text-[var(--text)]">
                            <span>Payment method</span>
                            <select
                                value={receiptForm.paymentMethod}
                                onChange={(event) => setReceiptForm((previous) => ({ ...previous, paymentMethod: event.target.value }))}
                                className="input-shell"
                            >
                                {RECEIPT_PAYMENT_METHODS.map((method) => (
                                    <option key={method.value} value={method.value}>{method.label}</option>
                                ))}
                            </select>
                        </label>

                        <label className="space-y-2 text-sm text-[var(--text)]">
                            <span>Reference number</span>
                            <input
                                value={receiptForm.referenceNumber}
                                onChange={(event) => setReceiptForm((previous) => ({ ...previous, referenceNumber: event.target.value }))}
                                className="input-shell"
                                placeholder="UTR / cheque / bank ref"
                            />
                        </label>

                        <label className="space-y-2 text-sm text-[var(--text)] md:col-span-2">
                            <span>Notes</span>
                            <textarea
                                value={receiptForm.notes}
                                onChange={(event) => setReceiptForm((previous) => ({ ...previous, notes: event.target.value }))}
                                className="input-shell min-h-[96px]"
                                placeholder="Payment notes"
                            />
                        </label>
                    </div>

                    <div className="mt-5 flex justify-end gap-2">
                        <AppButton variant="secondary" onClick={() => { setShowCreateReceiptForm(false); resetReceiptForm(); }}>
                            Cancel
                        </AppButton>
                        <AppButton onClick={() => void handleCreateReceipt()} loading={savingReceipt} loadingText={editingReceiptId ? 'Updating receipt' : 'Saving receipt'}>
                            {editingReceiptId ? 'Update payment' : 'Save payment'}
                        </AppButton>
                    </div>
                </Modal>
            )}

            {loading ? (
                <PremiumCard className="p-6 text-sm text-[var(--text-secondary)]">Loading finance records…</PremiumCard>
            ) : (
                <div className="grid gap-5 2xl:grid-cols-[2fr_1fr]">
                    <div className="min-w-0 space-y-5">
                        <PremiumCard className="p-4 md:p-5">
                            <div className="mb-3 flex items-center justify-between">
                                <h2 className="text-lg font-semibold text-[var(--text)]">Invoices</h2>
                            </div>
                            <DataTable
                                bare
                                caption="Invoices"
                                columns={invoiceColumns}
                                rows={invoices}
                                rowKey={(invoice) => String(invoice.id)}
                                empty={{ title: 'No invoices yet', description: 'Draft and issued invoices will appear here.' }}
                            />
                        </PremiumCard>

                        <PremiumCard className="p-4 md:p-5">
                            <div className="mb-3 flex items-center justify-between">
                                <h2 className="text-lg font-semibold text-[var(--text)]">Payments received</h2>
                            </div>
                            <DataTable
                                bare
                                caption="Receipts"
                                columns={receiptColumns}
                                rows={receipts}
                                rowKey={(receipt) => String(receipt.id)}
                                empty={{ title: 'No receipts yet', description: 'Customer receipts you record will appear here.' }}
                            />
                        </PremiumCard>
                    </div>

                    <div className="min-w-0 space-y-5">
                        <PremiumCard className="p-4">
                            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--text-secondary)]">Quick guide</p>
                            <div className="mt-4 space-y-4 text-sm text-[var(--text)]">
                                <div>
                                    <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-secondary)]">Current scope</p>
                                    <p className="mt-1 font-medium">{selectedProjectId ? projects.find((project) => project.id === selectedProjectId)?.name ?? 'Selected project' : 'All company projects'}</p>
                                </div>
                                <div>
                                    <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-secondary)]">Payments and invoices</p>
                                    <p className="mt-1">A payment pays the customer's oldest invoice by itself. Extra money stays as an advance and is used for the next invoice.</p>
                                </div>
                                <div>
                                    <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--text-secondary)]">Flat bookings</p>
                                    <p className="mt-1">Booking and flat-sale records stay separate and are not counted as cash in this ledger.</p>
                                </div>
                            </div>
                        </PremiumCard>

                        {appliedTarget && (
                            <PremiumCard className="p-4 md:p-5">
                                <div className="mb-3 flex items-center justify-between gap-2">
                                    <h2 className="text-lg font-semibold text-[var(--text)]">Payments adjusted from {appliedTarget.receiptNumber}</h2>
                                    <AppButton variant="secondary" onClick={() => setAppliedTarget(null)}>Close</AppButton>
                                </div>
                                {appliedLoading ? (
                                    <p className="text-sm text-[var(--text-muted)]">Loading adjustments…</p>
                                ) : appliedRows.length === 0 ? (
                                    <p className="text-sm text-[var(--text-muted)]">This receipt is not adjusted against any invoice.</p>
                                ) : (
                                    <ul className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">
                                        {appliedRows.map((row) => {
                                            const invoice = invoices.find((item) => item.id === row.invoiceId);
                                            return (
                                                <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                                                    <div>
                                                        <p className="font-medium text-[var(--text)]">{invoice?.invoice_number ?? 'Invoice'}</p>
                                                        <p className="text-xs text-[var(--text-muted)]">Adjusted {formatDate(row.createdAt ?? '')}</p>
                                                    </div>
                                                    <div className="flex items-center gap-3">
                                                        <span className="font-medium tabular-nums text-[var(--text)]">{formatCurrency(row.allocatedAmount)}</span>
                                                        {canManageFinance && (
                                                            <AppButton
                                                                variant="outline"
                                                                className="!min-h-[32px] !px-2.5 !py-1 text-xs"
                                                                onClick={() => setRemoveAllocation({ id: row.id, invoiceId: row.invoiceId, allocatedAmount: row.allocatedAmount })}
                                                            >
                                                                Remove
                                                            </AppButton>
                                                        )}
                                                    </div>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                )}
                                {!canManageFinance && appliedRows.length > 0 && (
                                    <p className="mt-3 text-xs text-[var(--text-muted)]">Only an owner or admin can remove an adjustment.</p>
                                )}
                            </PremiumCard>
                        )}

                        {allocationTarget && (
                            <PremiumCard className="p-4 md:p-5">
                                <h2 className="mb-4 text-lg font-semibold text-[var(--text)]">Adjust payment against invoice: {allocationTarget.receiptNumber}</h2>
                                <div className="grid gap-4 md:grid-cols-2">
                                    <label className="space-y-2 text-sm text-[var(--text)]">
                                        <span>Invoice</span>
                                        <select
                                            value={allocationInvoiceId}
                                            onChange={(event) => setAllocationInvoiceId(event.target.value)}
                                            className="input-shell"
                                        >
                                            <option value="">Select invoice</option>
                                            {allocatableInvoices.map((invoice) => (
                                                <option key={invoice.id} value={invoice.id}>
                                                    {invoice.invoice_number ?? invoice.id} · {formatCurrency(invoice.outstanding_amount ?? invoice.grand_total)} outstanding
                                                </option>
                                            ))}
                                        </select>
                                        {allocatableInvoices.length === 0 && (
                                            <span className="block text-xs text-[var(--text-muted)]">{allocationTarget.customerId
                                                ? `No issued invoice with a pending amount for this receipt's customer${allocationTarget.projectId ? ' and project' : ''}.`
                                                : 'This receipt has no customer. Edit the receipt and add its customer before adjusting it against an invoice.'}</span>
                                        )}
                                    </label>
                                    <label className="space-y-2 text-sm text-[var(--text)]">
                                        <span>Amount</span>
                                        <input
                                            type="number"
                                            step="0.01"
                                            value={allocationAmount}
                                            onChange={(event) => setAllocationAmount(event.target.value)}
                                            className="input-shell"
                                            placeholder="5000"
                                        />
                                    </label>
                                </div>
                                <div className="mt-5 flex justify-end gap-2">
                                    <AppButton variant="secondary" onClick={() => setAllocationTarget(null)}>
                                        Cancel
                                    </AppButton>
                                    <AppButton onClick={() => void handleAllocate()}>
                                        Adjust against invoice
                                    </AppButton>
                                </div>
                            </PremiumCard>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
