export type ProjectExpenseStatus = 'unpaid' | 'partially_paid' | 'paid' | 'void';
export type ProjectExpenseType = 'direct' | 'supplier_bill';
export type ProjectExpenseVisibility = 'internal' | 'published';
export type ProjectReceiptPaymentMethod = 'cash' | 'upi' | 'bank_transfer' | 'cheque' | 'other';
export type ProjectReceiptVisibility = 'internal' | 'published';
export type ProjectStageStatus = 'pending' | 'in_progress' | 'completed' | 'on_hold' | 'skipped';
export type ProjectProgressVisibility = 'draft' | 'published';
export interface ProjectExpenseRecord {
    id: string;
    projectId: string;
    projectName?: string;
    projectNumber?: string;
    categoryId?: string | null;
    category: string;
    description: string;
    supplierPartyId?: string | null;
    purchaseOrderId?: string | null;
    supplierName?: string | null;
    supplierBillNumber?: string | null;
    billDate?: string | null;
    dueDate?: string | null;
    /** The whole bill, with its GST. */
    billAmount: number;
    gstAmount?: number;
    gstClaim?: boolean;
    expenseType: ProjectExpenseType;
    status: ProjectExpenseStatus;
    visibilityStatus: ProjectExpenseVisibility;
    createdAt?: string;
    updatedAt?: string;
    voidedAt?: string | null;
    /** Computed by the server from the shared expense math; present on list responses. */
    paidAmount?: number;
    outstandingAmount?: number;
}
export interface ProjectReceiptRecord {
    id: string;
    projectId: string;
    receiptNumber: string;
    amount: number;
    receivedDate?: string | null;
    paymentMethodId?: string | null;
    paymentMethod: ProjectReceiptPaymentMethod;
    referenceNumber?: string | null;
    notes?: string | null;
    visibilityStatus: ProjectReceiptVisibility;
    createdAt?: string;
    updatedAt?: string;
    voidedAt?: string | null;
}
export type PurchaseOrderStatus = 'draft' | 'approved' | 'cancelled' | 'closed';
export interface PurchaseOrderLineRecord {
    id: string;
    purchaseOrderId: string;
    description: string;
    quantity: number;
    unit: string | null;
    rate: number;
    lineAmount: number;
    createdAt?: string;
    updatedAt?: string;
}
export interface PurchaseOrderRecord {
    id: string;
    companyId: string;
    projectId: string;
    supplierPartyId: string;
    supplierName?: string | null;
    poNumber: string;
    orderDate?: string;
    expectedDeliveryDate?: string | null;
    status: PurchaseOrderStatus;
    subtotal: number;
    taxAmount: number;
    totalAmount: number;
    notes?: string | null;
    createdAt?: string;
    updatedAt?: string;
    lineItems: PurchaseOrderLineRecord[];
}
export type MaterialReceiptStatus = 'draft' | 'accepted' | 'rejected';
export interface MaterialReceiptLineRecord {
    id: string;
    materialReceiptId: string;
    purchaseOrderLineId: string;
    purchaseOrderLineDescription: string;
    orderedQuantity: number;
    previouslyReceivedQuantity: number;
    quantityReceived: number;
    acceptedQuantity: number;
    rejectedQuantity: number;
    remainingQuantity: number;
    notes?: string | null;
    createdAt?: string;
    updatedAt?: string;
}
export interface MaterialReceiptRecord {
    id: string;
    companyId: string;
    projectId: string;
    purchaseOrderId: string;
    supplierPartyId: string;
    receiptNumber: string;
    receiptDate?: string | null;
    deliveryReferenceNumber?: string | null;
    notes?: string | null;
    status: MaterialReceiptStatus;
    createdAt?: string;
    updatedAt?: string;
    lineItems: MaterialReceiptLineRecord[];
}
export interface ProjectStageRecord {
    id: string;
    projectId: string;
    name: string;
    sequenceNumber: number;
    plannedStartDate?: string | null;
    plannedEndDate?: string | null;
    actualStartDate?: string | null;
    actualEndDate?: string | null;
    completionPercentage: number;
    status: ProjectStageStatus;
    createdAt?: string;
    updatedAt?: string;
    projectStatusSuggestion?: 'completed' | null;
}
export interface ProjectProgressUpdateRecord {
    id: string;
    projectId: string;
    stageId?: string | null;
    stageName?: string | null;
    title: string;
    description?: string | null;
    progressPercentage?: number | null;
    updateDate?: string | null;
    visibilityStatus: ProjectProgressVisibility;
    createdAt?: string;
    updatedAt?: string;
}
export interface ProjectExpensePaymentRecord {
    id: string;
    projectExpenseId: string;
    amount: number;
    paymentDate?: string | null;
    paymentMethodId?: string | null;
    paymentMethod: ProjectReceiptPaymentMethod;
    referenceNumber?: string | null;
    notes?: string | null;
    voidedAt?: string | null;
    voidReason?: string | null;
    createdAt?: string;
    updatedAt?: string;
}
export interface ProjectInvestorRecord {
    id: string;
    projectId: string;
    companyId: string;
    userId?: string | null;
    partyId?: string | null;
    name: string;
    email?: string | null;
    phone?: string | null;
    investmentPercentage?: number | null;
    canViewFinancials: boolean;
    canApprovePayments: boolean;
    canViewClientReceipts: boolean;
    isActive: boolean;
    invitationStatus?: 'none' | 'pending' | 'accepted' | 'revoked';
    invitationExpiresAt?: string | null;
    createdAt?: string;
    updatedAt?: string;
}
export interface InvestorContributionRecord {
    id: string;
    investorId: string;
    projectId: string;
    companyId: string;
    amount: number;
    contributionDate?: string | null;
    referenceNumber?: string | null;
    notes?: string | null;
    createdAt?: string;
    updatedAt?: string;
    voidedAt?: string | null;
    voidReason?: string | null;
}
export interface ProjectAttachmentRecord {
    id: string;
    projectId: string;
    progressUpdateId?: string | null;
    expenseId?: string | null;
    storagePath: string;
    originalFilename: string;
    mimeType?: string | null;
    fileSizeBytes?: number | null;
    visibilityStatus: 'internal' | 'published';
    /** Where to open it. A stored file gets a new link each time the list is loaded. */
    openUrl: string | null;
    createdAt?: string;
}
export interface ProjectClientAccessRecord {
    id: string;
    projectId: string;
    email: string;
    invitationStatus: 'pending' | 'accepted' | 'revoked' | 'expired';
    invitedAt?: string;
    invitationExpiresAt?: string | null;
    revokedAt?: string | null;
}

export interface ContributionHistoryEvent {
    type: 'created' | 'edited' | 'voided';
    at: string | null;
    by: string | null;
    changes?: Array<{ field: 'amount' | 'contributionDate' | 'referenceNumber' | 'notes'; from: string | number | null; to: string | number | null }>;
    reason?: string | null;
}
