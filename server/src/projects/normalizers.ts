import { PROJECT_ATTACHMENT_VISIBILITY_VALUES, PROJECT_CLIENT_ACCESS_STATUS_VALUES, PROJECT_EXPENSE_STATUS_VALUES, PROJECT_EXPENSE_TYPE_VALUES, PROJECT_EXPENSE_VISIBILITY_VALUES, PROJECT_PROGRESS_VISIBILITY_VALUES, PROJECT_RECEIPT_PAYMENT_METHODS, PROJECT_RECEIPT_VISIBILITY_VALUES, PROJECT_STAGE_STATUS_VALUES, PROJECT_STATUS_VALUES, ProjectAttachmentVisibility, ProjectClientAccessStatus, ProjectExpenseStatus, ProjectExpenseType, ProjectExpenseVisibility, ProjectProgressVisibility, ProjectReceiptPaymentMethod, ProjectReceiptVisibility, ProjectStageStatus, ProjectStatus } from './types.js';

export function normalizeProjectStatus(value: unknown): ProjectStatus {
    return PROJECT_STATUS_VALUES.includes(value as ProjectStatus) ? (value as ProjectStatus) : 'planned';
}
export function normalizeProjectExpenseStatus(value: unknown): ProjectExpenseStatus {
    return PROJECT_EXPENSE_STATUS_VALUES.includes(value as ProjectExpenseStatus)
        ? (value as ProjectExpenseStatus)
        : 'unpaid';
}
export function normalizeProjectExpenseType(value: unknown): ProjectExpenseType {
    return PROJECT_EXPENSE_TYPE_VALUES.includes(value as ProjectExpenseType)
        ? (value as ProjectExpenseType)
        : 'direct';
}
export function normalizeProjectExpenseVisibility(value: unknown): ProjectExpenseVisibility {
    return PROJECT_EXPENSE_VISIBILITY_VALUES.includes(value as ProjectExpenseVisibility)
        ? (value as ProjectExpenseVisibility)
        : 'internal';
}
export function normalizeProjectReceiptPaymentMethod(value: unknown): ProjectReceiptPaymentMethod {
    return PROJECT_RECEIPT_PAYMENT_METHODS.includes(value as ProjectReceiptPaymentMethod)
        ? (value as ProjectReceiptPaymentMethod)
        : 'cash';
}
export function normalizeProjectReceiptVisibility(value: unknown): ProjectReceiptVisibility {
    return PROJECT_RECEIPT_VISIBILITY_VALUES.includes(value as ProjectReceiptVisibility)
        ? (value as ProjectReceiptVisibility)
        : 'internal';
}
export function normalizeProjectStageStatus(value: unknown): ProjectStageStatus {
    return PROJECT_STAGE_STATUS_VALUES.includes(value as ProjectStageStatus)
        ? (value as ProjectStageStatus)
        : 'pending';
}
export function normalizeProjectProgressVisibility(value: unknown): ProjectProgressVisibility {
    return PROJECT_PROGRESS_VISIBILITY_VALUES.includes(value as ProjectProgressVisibility)
        ? (value as ProjectProgressVisibility)
        : 'draft';
}
export function normalizeProjectAttachmentVisibility(value: unknown): ProjectAttachmentVisibility {
    return PROJECT_ATTACHMENT_VISIBILITY_VALUES.includes(value as ProjectAttachmentVisibility)
        ? (value as ProjectAttachmentVisibility)
        : 'internal';
}
export function normalizeProjectClientAccessStatus(value: unknown): ProjectClientAccessStatus {
    return PROJECT_CLIENT_ACCESS_STATUS_VALUES.includes(value as ProjectClientAccessStatus)
        ? (value as ProjectClientAccessStatus)
        : 'pending';
}
