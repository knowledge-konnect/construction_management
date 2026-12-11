import { apiDelete, apiGet, apiPost } from '@/services/apiClient';
import { MaterialReceiptRecord, MaterialReceiptStatus } from './types';

export async function listMaterialReceipts(projectId: string): Promise<MaterialReceiptRecord[]> {
    const { data, error } = await apiGet<{ materialReceipts?: any[] }>(`/api/project-material-receipts?projectId=${encodeURIComponent(projectId)}`);
    if (error || !data?.materialReceipts) {
        console.warn('Failed to load material receipts', error);
        return [];
    }

    return (data.materialReceipts ?? []).map((row: any) => ({
        id: row.id,
        companyId: row.company_id,
        projectId: row.project_id,
        purchaseOrderId: row.purchase_order_id,
        supplierPartyId: row.supplier_party_id,
        receiptNumber: row.receipt_number ?? '',
        receiptDate: row.receipt_date ?? null,
        deliveryReferenceNumber: row.delivery_reference_number ?? null,
        notes: row.notes ?? null,
        status: row.status ?? 'draft',
        createdAt: row.created_at ?? undefined,
        updatedAt: row.updated_at ?? undefined,
        lineItems: Array.isArray(row.line_items ?? row.lineItems) ? (row.line_items ?? row.lineItems).map((line: any) => ({
            id: line.id,
            materialReceiptId: line.material_receipt_id ?? row.id,
            purchaseOrderLineId: line.purchase_order_line_id,
            purchaseOrderLineDescription: line.purchase_order_line_description ?? line.description ?? '',
            orderedQuantity: Number(line.ordered_quantity ?? 0),
            previouslyReceivedQuantity: Number(line.previously_received_quantity ?? 0),
            quantityReceived: Number(line.quantity_received ?? 0),
            acceptedQuantity: Number(line.accepted_quantity ?? 0),
            rejectedQuantity: Number(line.rejected_quantity ?? 0),
            remainingQuantity: Number(line.remaining_quantity ?? 0),
            notes: line.notes ?? null,
            createdAt: line.created_at ?? undefined,
            updatedAt: line.updated_at ?? undefined,
        })) : [],
    }));
}
export async function createMaterialReceipt(input: {
    projectId: string;
    purchaseOrderId: string;
    receiptNumber?: string;
    receiptDate?: string | null;
    deliveryReferenceNumber?: string | null;
    notes?: string | null;
    status?: MaterialReceiptStatus;
    lines: Array<{
        purchaseOrderLineId: string;
        acceptedQuantity: number;
        rejectedQuantity?: number;
        notes?: string | null;
    }>;
}): Promise<MaterialReceiptRecord | null> {
    const { data, error } = await apiPost<{ materialReceipt?: any }>('/api/project-material-receipts', {
        materialReceipt: {
            projectId: input.projectId,
            purchaseOrderId: input.purchaseOrderId,
            receiptNumber: input.receiptNumber,
            receiptDate: input.receiptDate ?? null,
            deliveryReferenceNumber: input.deliveryReferenceNumber ?? null,
            notes: input.notes ?? null,
            status: input.status ?? 'accepted',
            lines: input.lines.map((line) => ({
                purchaseOrderLineId: line.purchaseOrderLineId,
                acceptedQuantity: Number(line.acceptedQuantity ?? 0),
                rejectedQuantity: Number(line.rejectedQuantity ?? 0),
                notes: line.notes ?? null,
            })),
        },
    });

    if (error || !data?.materialReceipt) {
        console.warn('Failed to create material receipt', error);
        return null;
    }

    const row = data.materialReceipt;
    return {
        id: row.id,
        companyId: row.company_id,
        projectId: row.project_id,
        purchaseOrderId: row.purchase_order_id,
        supplierPartyId: row.supplier_party_id,
        receiptNumber: row.receipt_number ?? '',
        receiptDate: row.receipt_date ?? null,
        deliveryReferenceNumber: row.delivery_reference_number ?? null,
        notes: row.notes ?? null,
        status: row.status ?? 'draft',
        createdAt: row.created_at ?? undefined,
        updatedAt: row.updated_at ?? undefined,
        lineItems: Array.isArray(row.line_items ?? row.lineItems) ? (row.line_items ?? row.lineItems).map((line: any) => ({
            id: line.id,
            materialReceiptId: line.material_receipt_id ?? row.id,
            purchaseOrderLineId: line.purchase_order_line_id,
            purchaseOrderLineDescription: line.purchase_order_line_description ?? line.description ?? '',
            orderedQuantity: Number(line.ordered_quantity ?? 0),
            previouslyReceivedQuantity: Number(line.previously_received_quantity ?? 0),
            quantityReceived: Number(line.quantity_received ?? 0),
            acceptedQuantity: Number(line.accepted_quantity ?? 0),
            rejectedQuantity: Number(line.rejected_quantity ?? 0),
            remainingQuantity: Number(line.remaining_quantity ?? 0),
            notes: line.notes ?? null,
            createdAt: line.created_at ?? undefined,
            updatedAt: line.updated_at ?? undefined,
        })) : [],
    };
}
export async function deleteMaterialReceipt(id: string): Promise<boolean> {
    const { error } = await apiDelete<{ ok: boolean }>(`/api/project-material-receipts/${id}`);
    if (error) {
        console.warn('Failed to delete material receipt', error);
        return false;
    }
    return true;
}
