export const RECEIPT_PAYMENT_METHODS = [
    { value: 'cash', label: 'Cash' },
    { value: 'upi', label: 'UPI' },
    { value: 'bank_transfer', label: 'Bank transfer' },
    { value: 'cheque', label: 'Cheque' },
    { value: 'other', label: 'Other' },
];

export function paymentMethodLabel(value: unknown) {
    const found = RECEIPT_PAYMENT_METHODS.find((method) => method.value === value);
    return found?.label ?? String(value ?? 'Cash');
}
