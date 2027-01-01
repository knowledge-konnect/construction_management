import { apiGet, apiPost, apiPut, apiRequest } from '@/services/apiClient';
import { toServiceResult, type ServiceResult } from '@/services/serviceResult';
import { PurchaseOrderRecord, PurchaseOrderStatus } from './types';

/** The API answers in camelCase; snake_case is read too, so an older server also works. */
function mapPurchaseOrderRow(row: any): PurchaseOrderRecord {
    return {
        id: row.id,
        companyId: row.companyId ?? row.company_id,
        projectId: row.projectId ?? row.project_id,
        supplierPartyId: row.supplierPartyId ?? row.supplier_party_id,
        supplierName: row.supplierName ?? row.supplier_name ?? null,
        poNumber: row.poNumber ?? row.po_number ?? '',
        orderDate: row.orderDate ?? row.order_date ?? undefined,
        expectedDeliveryDate: row.expectedDeliveryDate ?? row.expected_delivery_date ?? null,
        status: row.status ?? 'draft',
        subtotal: Number(row.subtotal ?? 0),
        taxAmount: Number(row.taxAmount ?? row.tax_amount ?? 0),
        totalAmount: Number(row.totalAmount ?? row.total_amount ?? 0),
        notes: row.notes ?? null,
        createdAt: row.createdAt ?? row.created_at ?? undefined,
        updatedAt: row.updatedAt ?? row.updated_at ?? undefined,
        lineItems: (row.lineItems ?? row.line_items ?? []).map((line: any) => ({
            id: line.id,
            purchaseOrderId: line.purchaseOrderId ?? line.purchase_order_id ?? row.id,
            description: line.description ?? '',
            quantity: Number(line.quantity ?? 0),
            unit: line.unit ?? null,
            rate: Number(line.rate ?? 0),
            lineAmount: Number(line.lineAmount ?? line.line_amount ?? 0),
            createdAt: line.createdAt ?? line.created_at ?? undefined,
            updatedAt: line.updatedAt ?? line.updated_at ?? undefined,
        })),
    };
}

export async function listPurchaseOrdersForProject(projectId: string): Promise<PurchaseOrderRecord[]> {
    const { data, error } = await apiGet<{ purchaseOrders?: any[] }>(`/api/project-purchase-orders?projectId=${encodeURIComponent(projectId)}`);
    if (error || !data?.purchaseOrders) {
        console.warn('Failed to load purchase orders', error);
        return [];
    }

    return (data.purchaseOrders ?? []).map(mapPurchaseOrderRow);
}
export async function getPurchaseOrder(id: string): Promise<PurchaseOrderRecord | null> {
    const { data, error } = await apiGet<{ purchaseOrder?: any }>(`/api/project-purchase-orders/${id}`);
    if (error || !data?.purchaseOrder) {
        console.warn('Failed to load purchase order', error);
        return null;
    }

    return mapPurchaseOrderRow(data.purchaseOrder);
}
export async function createPurchaseOrderResult(input: {
    projectId: string;
    supplierPartyId: string;
    poNumber?: string;
    orderDate?: string;
    expectedDeliveryDate?: string | null;
    status?: PurchaseOrderStatus;
    taxAmount?: number;
    notes?: string | null;
    lines: Array<{
        description: string;
        quantity: number;
        unit?: string | null;
        rate: number;
    }>;
}): Promise<ServiceResult<PurchaseOrderRecord>> {
    const result = toServiceResult(await apiPost<{ purchaseOrder?: any }>('/api/project-purchase-orders', {
        purchaseOrder: {
            projectId: input.projectId,
            supplierPartyId: input.supplierPartyId,
            poNumber: input.poNumber,
            orderDate: input.orderDate,
            expectedDeliveryDate: input.expectedDeliveryDate ?? null,
            status: input.status ?? 'draft',
            taxAmount: Number(input.taxAmount ?? 0),
            notes: input.notes ?? null,
            lines: input.lines.map((line) => ({
                description: line.description,
                quantity: Number(line.quantity ?? 0),
                unit: line.unit ?? null,
                rate: Number(line.rate ?? 0),
            })),
        },
    }));
    if (!result.ok) return result;
    return { ok: true, data: mapPurchaseOrderRow(result.data.purchaseOrder), status: result.status };
}
export async function createPurchaseOrder(input: Parameters<typeof createPurchaseOrderResult>[0]): Promise<PurchaseOrderRecord | null> {
    const result = await createPurchaseOrderResult(input);
    return result.ok ? result.data : null;
}
export async function updatePurchaseOrder(id: string, updates: {
    supplierPartyId?: string;
    poNumber?: string;
    orderDate?: string;
    expectedDeliveryDate?: string | null;
    status?: PurchaseOrderStatus;
    taxAmount?: number;
    notes?: string | null;
    lines?: Array<{
        description: string;
        quantity: number;
        unit?: string | null;
        rate: number;
    }>;
}): Promise<PurchaseOrderRecord | null> {
    const { data, error } = await apiPut<{ purchaseOrder?: any }>(`/api/project-purchase-orders/${id}`, {
        purchaseOrder: {
            supplierPartyId: updates.supplierPartyId,
            poNumber: updates.poNumber,
            orderDate: updates.orderDate,
            expectedDeliveryDate: updates.expectedDeliveryDate,
            status: updates.status,
            taxAmount: updates.taxAmount,
            notes: updates.notes,
            lines: updates.lines?.map((line) => ({
                description: line.description,
                quantity: Number(line.quantity ?? 0),
                unit: line.unit ?? null,
                rate: Number(line.rate ?? 0),
            })),
        },
    });

    if (error || !data?.purchaseOrder) {
        console.warn('Failed to update purchase order', error);
        return null;
    }

    return mapPurchaseOrderRow(data.purchaseOrder);
}
export async function updatePurchaseOrderStatus(id: string, status: PurchaseOrderStatus): Promise<PurchaseOrderRecord | null> {
    const { data, error } = await apiRequest<{ purchaseOrder?: any }>(`/api/project-purchase-orders/${id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
    });

    if (error || !data?.purchaseOrder) {
        console.warn('Failed to update purchase order status', error);
        return null;
    }

    return mapPurchaseOrderRow(data.purchaseOrder);
}
export async function cancelPurchaseOrderResult(id: string): Promise<ServiceResult<PurchaseOrderRecord>> {
    const result = toServiceResult(await apiPost<{ purchaseOrder?: any }>(`/api/project-purchase-orders/${id}/cancel`, {}));
    return result.ok ? { ok: true, data: mapPurchaseOrderRow(result.data.purchaseOrder), status: result.status } : result;
}
export async function cancelPurchaseOrder(id: string): Promise<PurchaseOrderRecord | null> {
    const result = await cancelPurchaseOrderResult(id);
    return result.ok ? result.data : null;
}
