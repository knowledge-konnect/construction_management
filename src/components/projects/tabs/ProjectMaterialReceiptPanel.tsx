import ConfirmDialog from '@/components/ConfirmDialog';
import { AppButton, Modal, StatusPill } from '@/components/ui/DesignSystem';
import { useToast } from '@/context/ToastContext';
import { formatDate, formatINR } from '@/lib/utils';
import { listParties, type PartyRecord } from '@/services/party.service';
import { cancelPurchaseOrder, createMaterialReceipt, createPurchaseOrder, deleteMaterialReceipt, listMaterialReceipts, listPurchaseOrdersForProject, updatePurchaseOrderStatus, type MaterialReceiptRecord, type PurchaseOrderRecord } from '@/services/projectCost.service';
import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Field, asInputDate, inputClass, labelClass, tableDeleteButtonClass } from './shared';

export function ProjectMaterialReceiptPanel({ projectId }: { projectId: string }) {
    const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrderRecord[]>([]);
    const [materialReceipts, setMaterialReceipts] = useState<MaterialReceiptRecord[]>([]);
    const [supplierContacts, setSupplierContacts] = useState<PartyRecord[]>([]);
    const [selectedPoId, setSelectedPoId] = useState<string>('');
    const [saving, setSaving] = useState(false);
    const [poSaving, setPoSaving] = useState(false);
    const [loading, setLoading] = useState(true);
    const [poModalOpen, setPoModalOpen] = useState(false);
    const [deleteReceiptId, setDeleteReceiptId] = useState<string | null>(null);
    const [lineInputs, setLineInputs] = useState<Record<string, { acceptedQuantity: string; rejectedQuantity: string; notes: string }>>({});
    const [poForm, setPoForm] = useState({
        supplierPartyId: '',
        poNumber: `PO-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`,
        orderDate: new Date().toISOString().slice(0, 10),
        expectedDeliveryDate: '',
        taxAmount: '0',
        notes: '',
        lineDescription: '',
        lineQuantity: '1',
        lineUnit: '',
        lineRate: '0',
    });
    const [form, setForm] = useState({
        receiptNumber: `MR-${Date.now()}`,
        receiptDate: '',
        deliveryReferenceNumber: '',
        notes: '',
    });
    const { push } = useToast();

    const loadData = async () => {
        setLoading(true);
        const [allPurchaseOrders, allReceipts] = await Promise.all([
            listPurchaseOrdersForProject(projectId),
            listMaterialReceipts(projectId),
        ]);

        setPurchaseOrders(allPurchaseOrders);
        setMaterialReceipts(allReceipts);
        const hasSelectedPo = allPurchaseOrders.some((po) => po.id === selectedPoId);
        if (!allPurchaseOrders.length) {
            setSelectedPoId('');
        } else if (!selectedPoId || !hasSelectedPo) {
            setSelectedPoId(allPurchaseOrders[0].id);
        }
        setLoading(false);
    };

    useEffect(() => {
        void loadData();
    }, [projectId]);

    useEffect(() => {
        if (!poModalOpen) return;

        let active = true;
        const loadSupplierContacts = async () => {
            const contacts = await listParties(undefined, 'supplier', '', { activeOnly: true });
            if (!active) return;
            setSupplierContacts(contacts.filter((party) => party.isSupplier && party.isActive));
        };

        void loadSupplierContacts();
        return () => {
            active = false;
        };
    }, [poModalOpen]);

    const selectedPo = useMemo(
        () => purchaseOrders.find((po) => po.id === selectedPoId) ?? purchaseOrders[0] ?? null,
        [purchaseOrders, selectedPoId],
    );
    const selectedPoReceipts = useMemo(
        () => materialReceipts.filter((receipt) => (selectedPo ? receipt.purchaseOrderId === selectedPo.id : false)),
        [materialReceipts, selectedPo],
    );

    useEffect(() => {
        if (!selectedPo) {
            setLineInputs({});
            return;
        }

        const nextMap: Record<string, { acceptedQuantity: string; rejectedQuantity: string; notes: string }> = {};
        for (const line of selectedPo.lineItems) {
            const previous = selectedPoReceipts.reduce((sum, receipt) => {
                const matching = receipt.lineItems.find((item) => item.purchaseOrderLineId === line.id);
                return sum + Number(matching?.acceptedQuantity ?? 0);
            }, 0);
            nextMap[line.id] = {
                acceptedQuantity: String(Math.max(0, Number(line.quantity ?? 0) - previous)),
                rejectedQuantity: '0',
                notes: '',
            };
        }
        setLineInputs(nextMap);
    }, [selectedPo, selectedPoReceipts]);

    const updateLineInput = (lineId: string, field: 'acceptedQuantity' | 'rejectedQuantity' | 'notes', value: string) => {
        setLineInputs((prev) => ({
            ...prev,
            [lineId]: {
                ...(prev[lineId] ?? { acceptedQuantity: '0', rejectedQuantity: '0', notes: '' }),
                [field]: value,
            },
        }));
    };

    const currentLineInputs = lineInputs;

    const handleCreatePurchaseOrder = async (event: React.FormEvent) => {
        event.preventDefault();

        if (!poForm.supplierPartyId) {
            push('error', 'Select an active supplier before creating a purchase order.');
            return;
        }

        const quantity = Number(poForm.lineQuantity);
        const rate = Number(poForm.lineRate);
        const taxAmount = Number(poForm.taxAmount || 0);
        if (!poForm.lineDescription.trim()) {
            push('error', 'At least one line description is required.');
            return;
        }
        if (!Number.isFinite(quantity) || quantity <= 0) {
            push('error', 'Line quantity must be greater than zero.');
            return;
        }
        if (!Number.isFinite(rate) || rate < 0) {
            push('error', 'Line rate must be zero or greater.');
            return;
        }
        if (!Number.isFinite(taxAmount) || taxAmount < 0) {
            push('error', 'Tax amount must be zero or greater.');
            return;
        }

        setPoSaving(true);
        const created = await createPurchaseOrder({
            projectId,
            supplierPartyId: poForm.supplierPartyId,
            poNumber: poForm.poNumber.trim() || undefined,
            orderDate: poForm.orderDate || undefined,
            expectedDeliveryDate: poForm.expectedDeliveryDate || null,
            taxAmount,
            notes: poForm.notes.trim() || null,
            lines: [
                {
                    description: poForm.lineDescription.trim(),
                    quantity,
                    unit: poForm.lineUnit.trim() || null,
                    rate,
                },
            ],
        });
        setPoSaving(false);

        if (!created) {
            push('error', 'Could not create purchase order right now. Please try again.');
            return;
        }

        push('success', 'Purchase order created successfully.');
        setPoModalOpen(false);
        setPoForm({
            supplierPartyId: '',
            poNumber: `PO-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`,
            orderDate: new Date().toISOString().slice(0, 10),
            expectedDeliveryDate: '',
            taxAmount: '0',
            notes: '',
            lineDescription: '',
            lineQuantity: '1',
            lineUnit: '',
            lineRate: '0',
        });
        await loadData();
        setSelectedPoId(created.id);
    };

    const handlePoStatusChange = async (status: 'approved' | 'closed') => {
        if (!selectedPo) return;
        setPoSaving(true);
        const updated = await updatePurchaseOrderStatus(selectedPo.id, status);
        setPoSaving(false);
        if (!updated) {
            push('error', 'Could not update purchase order status right now. Please try again.');
            return;
        }
        push('success', `Purchase order marked as ${status}.`);
        await loadData();
    };

    const handleCancelPo = async () => {
        if (!selectedPo) return;
        setPoSaving(true);
        const updated = await cancelPurchaseOrder(selectedPo.id);
        setPoSaving(false);
        if (!updated) {
            push('error', 'Could not cancel this purchase order right now. Please try again.');
            return;
        }
        push('success', 'Purchase order cancelled successfully.');
        await loadData();
    };

    const handleCreateReceipt = async (event: React.FormEvent) => {
        event.preventDefault();
        if (!selectedPo) {
            push('error', 'Select a purchase order before creating a material receipt.');
            return;
        }
        if (selectedPo.status === 'cancelled') {
            push('error', 'Cannot create a material receipt for a cancelled purchase order.');
            return;
        }

        const lines = selectedPo.lineItems.map((line) => {
            const input = currentLineInputs[line.id] ?? { acceptedQuantity: '0', rejectedQuantity: '0', notes: '' };
            const acceptedQuantity = Number(input.acceptedQuantity ?? 0);
            const rejectedQuantity = Number(input.rejectedQuantity ?? 0);
            return {
                purchaseOrderLineId: line.id,
                acceptedQuantity,
                rejectedQuantity,
                notes: input.notes?.trim() || null,
            };
        }).filter((line) => Number(line.acceptedQuantity ?? 0) > 0 || Number(line.rejectedQuantity ?? 0) > 0);

        if (lines.length === 0) {
            push('error', 'At least one line must include a positive accepted or rejected quantity.');
            return;
        }

        setSaving(true);
        const result = await createMaterialReceipt({
            projectId,
            purchaseOrderId: selectedPo.id,
            receiptNumber: form.receiptNumber.trim() || `MR-${Date.now()}`,
            receiptDate: form.receiptDate || new Date().toISOString().slice(0, 10),
            deliveryReferenceNumber: form.deliveryReferenceNumber.trim() || null,
            notes: form.notes.trim() || null,
            status: 'accepted',
            lines,
        });
        setSaving(false);

        if (!result) {
            push('error', 'Could not create the material receipt right now. Please try again.');
            return;
        }

        push('success', 'Material receipt created successfully.');
        setForm({ receiptNumber: `MR-${Date.now()}`, receiptDate: '', deliveryReferenceNumber: '', notes: '' });
        await loadData();
    };

    const handleDeleteReceipt = async () => {
        if (!deleteReceiptId) return;

        const ok = await deleteMaterialReceipt(deleteReceiptId);
        setDeleteReceiptId(null);
        if (!ok) {
            push('error', 'Could not delete this material receipt right now. Please try again.');
            return;
        }

        push('success', 'Material receipt deleted successfully.');
        await loadData();
    };

    if (loading) return <div className="rounded-2xl border border-[var(--border)] bg-white p-6 text-sm text-[var(--text-muted)]">Loading purchase orders and deliveries...</div>;

    return (
        <div className="space-y-4">
            <div className="flex flex-col gap-3 md:flex-row md:items-end">
                <label className="block flex-1">
                    <span className={labelClass}>Purchase order</span>
                    <select className={inputClass} value={selectedPoId} onChange={(event) => setSelectedPoId(event.target.value)} disabled={purchaseOrders.length === 0}>
                        {purchaseOrders.length === 0 ? <option value="">No purchase orders yet</option> : null}
                        {purchaseOrders.map((po) => (
                            <option key={po.id} value={po.id}>{po.poNumber} • {po.supplierName || 'Supplier'}</option>
                        ))}
                    </select>
                </label>
                <div className="flex gap-2">
                    <AppButton variant="secondary" onClick={() => setPoModalOpen(true)}>
                        <Plus className="h-4 w-4" />
                        Add PO
                    </AppButton>
                </div>
            </div>

            {purchaseOrders.length === 0 ? (
                <div className="rounded-2xl border border-[var(--border)] bg-white p-6 text-sm text-[var(--text-muted)]">
                    No purchase orders are available for this project yet. Create your first purchase order to start delivery tracking.
                </div>
            ) : null}

            {selectedPo && (
                <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] p-4">
                    <div className="flex items-center justify-between gap-3">
                        <div>
                            <p className="text-sm font-semibold text-[var(--text)]">{selectedPo.poNumber}</p>
                            <p className="text-xs text-[var(--text-muted)]">{selectedPo.supplierName || 'Supplier'} • {selectedPo.status}</p>
                        </div>
                        <StatusPill label={selectedPo.status} tone={selectedPo.status === 'closed' ? 'success' : selectedPo.status === 'cancelled' ? 'warning' : 'info'} />
                    </div>
                    <div className="mt-3 grid gap-3 md:grid-cols-3">
                        <div className="rounded-lg border border-[var(--border)] bg-white p-3">
                            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">Ordered</p>
                            <p className="mt-2 text-base font-semibold text-[var(--text)]">{formatINR(selectedPo.totalAmount)}</p>
                        </div>
                        <div className="rounded-lg border border-[var(--border)] bg-white p-3">
                            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">Lines</p>
                            <p className="mt-2 text-base font-semibold text-[var(--text)]">{selectedPo.lineItems.length}</p>
                        </div>
                        <div className="rounded-lg border border-[var(--border)] bg-white p-3">
                            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">Receipts</p>
                            <p className="mt-2 text-base font-semibold text-[var(--text)]">{selectedPoReceipts.length}</p>
                        </div>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                        {selectedPo.status === 'draft' ? (
                            <AppButton variant="secondary" disabled={poSaving} onClick={() => void handlePoStatusChange('approved')}>
                                {poSaving ? 'Saving...' : 'Approve PO'}
                            </AppButton>
                        ) : null}
                        {selectedPo.status === 'approved' ? (
                            <AppButton variant="secondary" disabled={poSaving} onClick={() => void handlePoStatusChange('closed')}>
                                {poSaving ? 'Saving...' : 'Mark Closed'}
                            </AppButton>
                        ) : null}
                        {selectedPo.status !== 'cancelled' && selectedPo.status !== 'closed' ? (
                            <AppButton variant="danger" disabled={poSaving} onClick={() => void handleCancelPo()}>
                                {poSaving ? 'Saving...' : 'Cancel PO'}
                            </AppButton>
                        ) : null}
                    </div>
                </div>
            )}

            {selectedPo && (
                <form onSubmit={handleCreateReceipt} className="space-y-4 rounded-xl border border-[var(--border)] bg-white p-4">
                    <div className="grid gap-3 md:grid-cols-3">
                        <Field label="Receipt number" required>
                            <input className={inputClass} value={form.receiptNumber} onChange={(event) => setForm((prev) => ({ ...prev, receiptNumber: event.target.value }))} />
                        </Field>
                        <Field label="Receipt date" required>
                            <input type="date" className={inputClass} value={form.receiptDate || asInputDate(new Date().toISOString())} onChange={(event) => setForm((prev) => ({ ...prev, receiptDate: event.target.value }))} />
                        </Field>
                        <Field label="Delivery reference">
                            <input className={inputClass} value={form.deliveryReferenceNumber} onChange={(event) => setForm((prev) => ({ ...prev, deliveryReferenceNumber: event.target.value }))} />
                        </Field>
                    </div>

                    <Field label="Notes">
                        <textarea className={`${inputClass} min-h-[90px]`} value={form.notes} onChange={(event) => setForm((prev) => ({ ...prev, notes: event.target.value }))} />
                    </Field>

                    {selectedPo && (
                        <div className="space-y-3">
                            <p className="text-sm font-semibold text-[var(--text)]">Line acceptance</p>
                            {selectedPo.lineItems.map((line) => {
                                const previousAccepted = selectedPoReceipts.reduce((sum, receipt) => {
                                    const matching = receipt.lineItems.find((item) => item.purchaseOrderLineId === line.id);
                                    return sum + Number(matching?.acceptedQuantity ?? 0);
                                }, 0);
                                const remaining = Math.max(0, Number(line.quantity ?? 0) - previousAccepted);
                                const currentInput = currentLineInputs[line.id] ?? { acceptedQuantity: String(remaining), rejectedQuantity: '0', notes: '' };

                                return (
                                    <div key={line.id} className="rounded-xl border border-[var(--border)] p-3">
                                        <div className="mb-2 flex items-center justify-between gap-3">
                                            <div>
                                                <p className="font-medium text-[var(--text)]">{line.description}</p>
                                                <p className="text-xs text-[var(--text-muted)]">Ordered: {line.quantity} • Previously received: {previousAccepted} • Remaining: {remaining}</p>
                                            </div>
                                        </div>
                                        <div className="grid gap-3 md:grid-cols-3">
                                            <Field label="Accepted qty">
                                                <input type="number" min="0" step="0.01" className={inputClass} value={currentInput.acceptedQuantity ?? '0'} onChange={(event) => updateLineInput(line.id, 'acceptedQuantity', event.target.value)} />
                                            </Field>
                                            <Field label="Rejected qty">
                                                <input type="number" min="0" step="0.01" className={inputClass} value={currentInput.rejectedQuantity ?? '0'} onChange={(event) => updateLineInput(line.id, 'rejectedQuantity', event.target.value)} />
                                            </Field>
                                            <Field label="Line note">
                                                <input className={inputClass} value={currentInput.notes ?? ''} onChange={(event) => updateLineInput(line.id, 'notes', event.target.value)} />
                                            </Field>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}

                    <div className="flex justify-end gap-2 pt-1">
                        <AppButton type="submit" disabled={saving || selectedPo?.status === 'cancelled'}>
                            {saving ? 'Saving...' : selectedPo?.status === 'cancelled' ? 'PO Cancelled' : 'Create receipt'}
                        </AppButton>
                    </div>
                </form>
            )}

            {selectedPo && materialReceipts.length > 0 && (
                <div className="space-y-3 rounded-xl border border-[var(--border)] bg-white p-4">
                    <p className="text-sm font-semibold text-[var(--text)]">Receipt history</p>
                    {materialReceipts.filter((receipt) => receipt.purchaseOrderId === (selectedPo?.id ?? '')).map((receipt) => (
                        <div key={receipt.id} className="rounded-xl border border-[var(--border)] p-3">
                            <div className="flex items-center justify-between gap-3">
                                <p className="font-medium text-[var(--text)]">{receipt.receiptNumber}</p>
                                <div className="flex items-center gap-2">
                                    <StatusPill label={receipt.status} tone={receipt.status === 'accepted' ? 'success' : 'warning'} />
                                    <AppButton variant="danger" className={tableDeleteButtonClass} onClick={() => setDeleteReceiptId(receipt.id)}>
                                        <Trash2 className="h-4 w-4" />
                                    </AppButton>
                                </div>
                            </div>
                            <p className="mt-1 text-xs text-[var(--text-muted)]">{receipt.receiptDate ? formatDate(receipt.receiptDate) : 'No date'} • {receipt.deliveryReferenceNumber || 'No delivery reference'}</p>
                            <div className="mt-2 space-y-2">
                                {receipt.lineItems.map((line) => (
                                    <div key={line.id} className="flex items-center justify-between gap-3 rounded-lg bg-[var(--surface-soft)] px-2.5 py-2 text-xs text-[var(--text-secondary)]">
                                        <span>{line.purchaseOrderLineDescription}</span>
                                        <span>Accepted {line.acceptedQuantity} / Rejected {line.rejectedQuantity}</span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {poModalOpen && (
                <Modal eyebrow="Purchase order" title="Create purchase order" onClose={() => setPoModalOpen(false)} size="lg">
                    <form onSubmit={handleCreatePurchaseOrder} className="space-y-4">
                        <div className="grid gap-3 md:grid-cols-2">
                            <Field label="Supplier" required>
                                <select
                                    className={inputClass}
                                    value={poForm.supplierPartyId}
                                    onChange={(event) => setPoForm((prev) => ({ ...prev, supplierPartyId: event.target.value }))}
                                >
                                    <option value="">Select active supplier</option>
                                    {supplierContacts.map((party) => (
                                        <option key={party.id} value={party.id}>{party.name}</option>
                                    ))}
                                </select>
                            </Field>
                            <Field label="PO number">
                                <input className={inputClass} value={poForm.poNumber} onChange={(event) => setPoForm((prev) => ({ ...prev, poNumber: event.target.value }))} />
                            </Field>
                            <Field label="Order date">
                                <input type="date" className={inputClass} value={poForm.orderDate} onChange={(event) => setPoForm((prev) => ({ ...prev, orderDate: event.target.value }))} />
                            </Field>
                            <Field label="Expected delivery">
                                <input type="date" className={inputClass} value={poForm.expectedDeliveryDate} onChange={(event) => setPoForm((prev) => ({ ...prev, expectedDeliveryDate: event.target.value }))} />
                            </Field>
                            <Field label="Tax amount">
                                <input type="number" min="0" step="0.01" className={inputClass} value={poForm.taxAmount} onChange={(event) => setPoForm((prev) => ({ ...prev, taxAmount: event.target.value }))} />
                            </Field>
                            <Field label="Notes">
                                <input className={inputClass} value={poForm.notes} onChange={(event) => setPoForm((prev) => ({ ...prev, notes: event.target.value }))} />
                            </Field>
                        </div>

                        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-soft)] p-3">
                            <p className="mb-3 text-sm font-semibold text-[var(--text)]">Line item</p>
                            <div className="grid gap-3 md:grid-cols-4">
                                <Field label="Description" required>
                                    <input className={inputClass} value={poForm.lineDescription} onChange={(event) => setPoForm((prev) => ({ ...prev, lineDescription: event.target.value }))} />
                                </Field>
                                <Field label="Quantity" required>
                                    <input type="number" min="0.01" step="0.01" className={inputClass} value={poForm.lineQuantity} onChange={(event) => setPoForm((prev) => ({ ...prev, lineQuantity: event.target.value }))} />
                                </Field>
                                <Field label="Unit">
                                    <input className={inputClass} value={poForm.lineUnit} onChange={(event) => setPoForm((prev) => ({ ...prev, lineUnit: event.target.value }))} />
                                </Field>
                                <Field label="Rate" required>
                                    <input type="number" min="0" step="0.01" className={inputClass} value={poForm.lineRate} onChange={(event) => setPoForm((prev) => ({ ...prev, lineRate: event.target.value }))} />
                                </Field>
                            </div>
                        </div>

                        <div className="flex justify-end gap-2 pt-1">
                            <AppButton variant="secondary" onClick={() => setPoModalOpen(false)}>Cancel</AppButton>
                            <AppButton type="submit" disabled={poSaving}>{poSaving ? 'Saving...' : 'Create PO'}</AppButton>
                        </div>
                    </form>
                </Modal>
            )}

            <ConfirmDialog
                open={!!deleteReceiptId}
                title="Delete material receipt?"
                message="This will remove the selected receipt from delivery records and recalculate purchase order completion status."
                danger
                confirmLabel="Delete receipt"
                onConfirm={handleDeleteReceipt}
                onCancel={() => setDeleteReceiptId(null)}
            />
        </div>
    );
}
