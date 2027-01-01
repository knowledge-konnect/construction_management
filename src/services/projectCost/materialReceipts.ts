import { apiDelete, apiGet, apiPost } from '@/services/apiClient';
import { toServiceResult, type ServiceResult } from '@/services/serviceResult';
import { MaterialReceiptRecord, MaterialReceiptStatus } from './types';

/** The API answers in camelCase; snake_case is read too, so an older server also works. */
function mapMaterialReceiptRow(row: any): MaterialReceiptRecord {
    return {
        id: row.id,
        companyId: row.companyId ?? row.company_id,
        projectId: row.projectId ?? row.project_id,
        purchaseOrderId: row.purchaseOrderId ?? row.purchase_order_id,
        supplierPartyId: row.supplierPartyId ?? row.supplier_party_id,
        receiptNumber: row.receiptNumber ?? row.receipt_number ?? '',
        receiptDate: row.receiptDate ?? row.receipt_date ?? null,
        deliveryReferenceNumber: row.deliveryReferenceNumber ?? row.delivery_reference_number ?? null,
        notes: row.notes ?? null,
        status: row.status ?? 'draft',
        createdAt: row.createdAt ?? row.created_at ?? undefined,
        updatedAt: row.updatedAt ?? row.updated_at ?? undefined,
        lineItems: (row.lineItems ?? row.line_items ?? []).map((line: any) => ({
            id: line.id,
            materialReceiptId: line.materialReceiptId ?? line.material_receipt_id ?? row.id,
            purchaseOrderLineId: line.purchaseOrderLineId ?? line.purchase_order_line_id,
            purchaseOrderLineDescription: line.purchaseOrderLineDescription ?? line.purchase_order_line_description ?? '',
            orderedQuantity: Number(line.orderedQuantity ?? line.ordered_quantity ?? 0),
            previouslyReceivedQuantity: Number(line.previouslyReceivedQuantity ?? line.previously_received_quantity ?? 0),
            quantityReceived: Number(line.quantityReceived ?? line.quantity_received ?? 0),
            acceptedQuantity: Number(line.acceptedQuantity ?? line.accepted_quantity ?? 0),
            rejectedQuantity: Number(line.rejectedQuantity ?? line.rejected_quantity ?? 0),
            remainingQuantity: Number(line.remainingQuantity ?? line.remaining_quantity ?? 0),
            notes: line.notes ?? null,
            createdAt: line.createdAt ?? line.created_at ?? undefined,
            updatedAt: line.updatedAt ?? line.updated_at ?? undefined,
        })),
    };
}

export async function listMaterialReceipts(projectId: string): Promise<MaterialReceiptRecord[]> {
    const { data, error } = await apiGet<{ materialReceipts?: any[] }>(`/api/project-material-receipts?projectId=${encodeURIComponent(projectId)}`);
    if (error || !data?.materialReceipts) {
        console.warn('Failed to load material receipts', error);
        return [];
    }

    return data.materialReceipts.map(mapMaterialReceiptRow);
}
export async function createMaterialReceiptResult(input: {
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
}): Promise<ServiceResult<MaterialReceiptRecord>> {
    const result = toServiceResult(await apiPost<{ materialReceipt?: any }>('/api/project-material-receipts', {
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
    }));
    if (!result.ok) return result;
    return { ok: true, data: mapMaterialReceiptRow(result.data.materialReceipt), status: result.status };
}
export async function createMaterialReceipt(input: Parameters<typeof createMaterialReceiptResult>[0]): Promise<MaterialReceiptRecord | null> {
    const result = await createMaterialReceiptResult(input);
    return result.ok ? result.data : null;
}
export async function deleteMaterialReceipt(id: string): Promise<boolean> {
    const { error } = await apiDelete<{ ok: boolean }>(`/api/project-material-receipts/${id}`);
    if (error) {
        console.warn('Failed to delete material receipt', error);
        return false;
    }
    return true;
}
