

export type ProjectStatus = 'planned' | 'in_progress' | 'on_hold' | 'completed' | 'cancelled';
export type ProjectExpenseStatus = 'unpaid' | 'partially_paid' | 'paid' | 'void';
export type ProjectExpenseType = 'direct' | 'supplier_bill';
export type ProjectExpenseVisibility = 'internal' | 'published';
export type ProjectReceiptPaymentMethod = 'cash' | 'upi' | 'bank_transfer' | 'cheque' | 'other';
export type ProjectReceiptVisibility = 'internal' | 'published';
export type ProjectStageStatus = 'pending' | 'in_progress' | 'completed' | 'on_hold' | 'skipped';
export type ProjectProgressVisibility = 'draft' | 'published';
export type ProjectAttachmentVisibility = 'internal' | 'published';
export type ProjectClientAccessStatus = 'pending' | 'accepted' | 'revoked' | 'expired';
export const PROJECT_STATUS_VALUES: ProjectStatus[] = ['planned', 'in_progress', 'on_hold', 'completed', 'cancelled'];
export const PROJECT_EXPENSE_STATUS_VALUES: ProjectExpenseStatus[] = ['unpaid', 'partially_paid', 'paid', 'void'];
export const PROJECT_EXPENSE_TYPE_VALUES: ProjectExpenseType[] = ['direct', 'supplier_bill'];
export const PROJECT_EXPENSE_VISIBILITY_VALUES: ProjectExpenseVisibility[] = ['internal', 'published'];
export const PROJECT_RECEIPT_PAYMENT_METHODS: ProjectReceiptPaymentMethod[] = ['cash', 'upi', 'bank_transfer', 'cheque', 'other'];
export const PROJECT_RECEIPT_VISIBILITY_VALUES: ProjectReceiptVisibility[] = ['internal', 'published'];
export const PROJECT_STAGE_STATUS_VALUES: ProjectStageStatus[] = ['pending', 'in_progress', 'completed', 'on_hold', 'skipped'];
export const PROJECT_PROGRESS_VISIBILITY_VALUES: ProjectProgressVisibility[] = ['draft', 'published'];
export const PROJECT_ATTACHMENT_VISIBILITY_VALUES: ProjectAttachmentVisibility[] = ['internal', 'published'];
export const PROJECT_CLIENT_ACCESS_STATUS_VALUES: ProjectClientAccessStatus[] = ['pending', 'accepted', 'revoked', 'expired'];
export type ProjectUnitShareType = 'builder' | 'landowner';
export type ProjectUnitStatus = 'available' | 'allocated' | 'booked';
