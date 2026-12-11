import { ProjectReceiptPaymentMethod } from './types';

export function normalizeReceiptPaymentMethod(value: unknown): ProjectReceiptPaymentMethod {
    return value === 'cash' || value === 'upi' || value === 'bank_transfer' || value === 'cheque' || value === 'other'
        ? (value as ProjectReceiptPaymentMethod)
        : 'cash';
}
