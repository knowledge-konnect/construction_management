import { apiGet, apiPost, apiPut, apiRequest } from '@/services/apiClient';
import { PurchaseOrderRecord, PurchaseOrderStatus } from './types';

export async function listPurchaseOrdersForProject(projectId: string): Promise<PurchaseOrderRecord[]> {
    const { data, error } = await apiGet<{ purchaseOrders?: any[] }>(`/api/project-purchase-orders?projectId=${encodeURIComponent(projectId)}`);
    if (error || !data?.purchaseOrders) {
        console.warn('Failed to load purchase orders', error);
        return [];
    }

    const mapPurchaseOrderRow = (row: any): PurchaseOrderRecord => ({
        id: row.id,
        companyId: row.company_id,
        projectId: row.project_id,
        supplierPartyId: row.supplier_party_id,
        supplierName: row.supplier_name ?? null,
        poNumber: row.po_number ?? '',
        orderDate: row.order_date ?? undefined,
        expectedDeliveryDate: row.expected_delivery_date ?? null,
        status: row.status ?? 'draft',
        subtotal: Number(row.subtotal ?? 0),
        taxAmount: Number(row.tax_amount ?? 0),
        totalAmount: Number(row.total_amount ?? 0),
        notes: row.notes ?? null,
        createdAt: row.created_at ?? undefined,
        updatedAt: row.updated_at ?? undefined,
        lineItems: Array.isArray(row.line_items ?? row.lineItems) ? (row.line_items ?? row.lineItems).map((line: any) => ({
            id: line.id,
            purchaseOrderId: line.purchase_order_id ?? row.id,
            description: line.description ?? '',
            quantity: Number(line.quantity ?? 0),
            unit: line.unit ?? null,
            rate: Number(line.rate ?? 0),
            lineAmount: Number(line.line_amount ?? line.lineAmount ?? 0),
            createdAt: line.created_at ?? undefined,
            updatedAt: line.updated_at ?? undefined,
        })) : [],
    });

    return (data.purchaseOrders ?? []).map(mapPurchaseOrderRow);
}
export async function getPurchaseOrder(id: string): Promise<PurchaseOrderRecord | null> {
    const { data, error } = await apiGet<{ purchaseOrder?: any }>(`/api/project-purchase-orders/${id}`);
    if (error || !data?.purchaseOrder) {
        console.warn('Failed to load purchase order', error);
        return null;
    }

    const row = data.purchaseOrder;
    return {
        id: row.id,
        companyId: row.company_id,
        projectId: row.project_id,
        supplierPartyId: row.supplier_party_id,
        supplierName: row.supplier_name ?? null,
        poNumber: row.po_number ?? '',
        orderDate: row.order_date ?? undefined,
        expectedDeliveryDate: row.expected_delivery_date ?? null,
        status: row.status ?? 'draft',
        subtotal: Number(row.subtotal ?? 0),
        taxAmount: Number(row.tax_amount ?? 0),
        totalAmount: Number(row.total_amount ?? 0),
        notes: row.notes ?? null,
        createdAt: row.created_at ?? undefined,
        updatedAt: row.updated_at ?? undefined,
        lineItems: Array.isArray(row.line_items ?? row.lineItems) ? (row.line_items ?? row.lineItems).map((line: any) => ({
            id: line.id,
            purchaseOrderId: line.purchase_order_id ?? row.id,
            description: line.description ?? '',
            quantity: Number(line.quantity ?? 0),
            unit: line.unit ?? null,
            rate: Number(line.rate ?? 0),
            lineAmount: Number(line.line_amount ?? line.lineAmount ?? 0),
            createdAt: line.created_at ?? undefined,
            updatedAt: line.updated_at ?? undefined,
        })) : [],
    };
}
export async function createPurchaseOrder(input: {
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
}): Promise<PurchaseOrderRecord | null> {
    const { data, error } = await apiPost<{ purchaseOrder?: any }>('/api/project-purchase-orders', {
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
    });

    if (error || !data?.purchaseOrder) {
        console.warn('Failed to create purchase order', error);
        return null;
    }

    const row = data.purchaseOrder;
    return {
        id: row.id,
        companyId: row.company_id,
        projectId: row.project_id,
        supplierPartyId: row.supplier_party_id,
        supplierName: row.supplier_name ?? null,
        poNumber: row.po_number ?? '',
        orderDate: row.order_date ?? undefined,
        expectedDeliveryDate: row.expected_delivery_date ?? null,
        status: row.status ?? 'draft',
        subtotal: Number(row.subtotal ?? 0),
        taxAmount: Number(row.tax_amount ?? 0),
        totalAmount: Number(row.total_amount ?? 0),
        notes: row.notes ?? null,
        createdAt: row.created_at ?? undefined,
        updatedAt: row.updated_at ?? undefined,
        lineItems: Array.isArray(row.line_items ?? row.lineItems) ? (row.line_items ?? row.lineItems).map((line: any) => ({
            id: line.id,
            purchaseOrderId: line.purchase_order_id ?? row.id,
            description: line.description ?? '',
            quantity: Number(line.quantity ?? 0),
            unit: line.unit ?? null,
            rate: Number(line.rate ?? 0),
            lineAmount: Number(line.line_amount ?? line.lineAmount ?? 0),
            createdAt: line.created_at ?? undefined,
            updatedAt: line.updated_at ?? undefined,
        })) : [],
    };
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

    const row = data.purchaseOrder;
    return {
        id: row.id,
        companyId: row.company_id,
        projectId: row.project_id,
        supplierPartyId: row.supplier_party_id,
        supplierName: row.supplier_name ?? null,
        poNumber: row.po_number ?? '',
        orderDate: row.order_date ?? undefined,
        expectedDeliveryDate: row.expected_delivery_date ?? null,
        status: row.status ?? 'draft',
        subtotal: Number(row.subtotal ?? 0),
        taxAmount: Number(row.tax_amount ?? 0),
        totalAmount: Number(row.total_amount ?? 0),
        notes: row.notes ?? null,
        createdAt: row.created_at ?? undefined,
        updatedAt: row.updated_at ?? undefined,
        lineItems: Array.isArray(row.line_items ?? row.lineItems) ? (row.line_items ?? row.lineItems).map((line: any) => ({
            id: line.id,
            purchaseOrderId: line.purchase_order_id ?? row.id,
            description: line.description ?? '',
            quantity: Number(line.quantity ?? 0),
            unit: line.unit ?? null,
            rate: Number(line.rate ?? 0),
            lineAmount: Number(line.line_amount ?? line.lineAmount ?? 0),
            createdAt: line.created_at ?? undefined,
            updatedAt: line.updated_at ?? undefined,
        })) : [],
    };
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

    const row = data.purchaseOrder;
    return {
        id: row.id,
        companyId: row.company_id,
        projectId: row.project_id,
        supplierPartyId: row.supplier_party_id,
        supplierName: row.supplier_name ?? null,
        poNumber: row.po_number ?? '',
        orderDate: row.order_date ?? undefined,
        expectedDeliveryDate: row.expected_delivery_date ?? null,
        status: row.status ?? 'draft',
        subtotal: Number(row.subtotal ?? 0),
        taxAmount: Number(row.tax_amount ?? 0),
        totalAmount: Number(row.total_amount ?? 0),
        notes: row.notes ?? null,
        createdAt: row.created_at ?? undefined,
        updatedAt: row.updated_at ?? undefined,
        lineItems: Array.isArray(row.line_items ?? row.lineItems) ? (row.line_items ?? row.lineItems).map((line: any) => ({
            id: line.id,
            purchaseOrderId: line.purchase_order_id ?? row.id,
            description: line.description ?? '',
            quantity: Number(line.quantity ?? 0),
            unit: line.unit ?? null,
            rate: Number(line.rate ?? 0),
            lineAmount: Number(line.line_amount ?? line.lineAmount ?? 0),
            createdAt: line.created_at ?? undefined,
            updatedAt: line.updated_at ?? undefined,
        })) : [],
    };
}
export async function cancelPurchaseOrder(id: string): Promise<PurchaseOrderRecord | null> {
    const { data, error } = await apiPost<{ purchaseOrder?: any }>(`/api/project-purchase-orders/${id}/cancel`, {});
    if (error || !data?.purchaseOrder) {
        console.warn('Failed to cancel purchase order', error);
        return null;
    }

    const row = data.purchaseOrder;
    return {
        id: row.id,
        companyId: row.company_id,
        projectId: row.project_id,
        supplierPartyId: row.supplier_party_id,
        supplierName: row.supplier_name ?? null,
        poNumber: row.po_number ?? '',
        orderDate: row.order_date ?? undefined,
        expectedDeliveryDate: row.expected_delivery_date ?? null,
        status: row.status ?? 'cancelled',
        subtotal: Number(row.subtotal ?? 0),
        taxAmount: Number(row.tax_amount ?? 0),
        totalAmount: Number(row.total_amount ?? 0),
        notes: row.notes ?? null,
        createdAt: row.created_at ?? undefined,
        updatedAt: row.updated_at ?? undefined,
        lineItems: Array.isArray(row.line_items ?? row.lineItems) ? (row.line_items ?? row.lineItems).map((line: any) => ({
            id: line.id,
            purchaseOrderId: line.purchase_order_id ?? row.id,
            description: line.description ?? '',
            quantity: Number(line.quantity ?? 0),
            unit: line.unit ?? null,
            rate: Number(line.rate ?? 0),
            lineAmount: Number(line.line_amount ?? line.lineAmount ?? 0),
            createdAt: line.created_at ?? undefined,
            updatedAt: line.updated_at ?? undefined,
        })) : [],
    };
}
