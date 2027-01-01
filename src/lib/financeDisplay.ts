export type InvoicePaymentStatus = 'Paid' | 'Partially Paid' | 'Overdue' | 'Unpaid';

function money(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) / 100 : 0;
}

// Payment position of an issued invoice, from the paid/outstanding amounts the server returns.
// Drafts and cancelled invoices have no payment position, so this returns null for them.
// Overdue wins over Partially Paid: money still owed after the due date is what a builder chases.
export function invoicePaymentStatus(invoice: any, today: string): InvoicePaymentStatus | null {
  if (String(invoice?.status ?? '').trim() !== 'Issued') return null;

  const grandTotal = money(invoice?.grand_total);
  const paid = money(invoice?.paid_amount ?? invoice?.paidAmount);
  const outstanding = money(invoice?.outstanding_amount ?? invoice?.outstandingAmount ?? Math.max(0, grandTotal - paid));

  if (outstanding <= 0) return 'Paid';
  const dueDate = String(invoice?.due_date ?? invoice?.dueDate ?? '').slice(0, 10);
  if (dueDate && dueDate < today) return 'Overdue';
  if (paid > 0) return 'Partially Paid';
  return 'Unpaid';
}

export function invoicePaymentStatusTone(status: InvoicePaymentStatus): 'success' | 'warning' | 'danger' | 'info' {
  if (status === 'Paid') return 'success';
  if (status === 'Overdue') return 'danger';
  if (status === 'Partially Paid') return 'warning';
  return 'info';
}

// Invoices a receipt may be applied to, matching the server rule in apply_receipt_allocation:
// issued, still owing, same customer, and same project unless either side has no project.
export function invoicesForReceiptAllocation(
  invoices: any[],
  receipt: { customerId?: string | null; projectId?: string | null },
): any[] {
  return (invoices ?? []).filter((invoice) => {
    if (String(invoice?.status ?? '').trim() !== 'Issued') return false;
    const outstanding = money(invoice?.outstanding_amount ?? invoice?.outstandingAmount ?? invoice?.grand_total);
    if (outstanding <= 0) return false;
    if (!receipt.customerId || invoice?.customer_id !== receipt.customerId) return false;
    if (receipt.projectId && invoice?.project_id && invoice.project_id !== receipt.projectId) return false;
    return true;
  });
}

// The customer a project belongs to, as the id used in the customer dropdown (merged duplicates map to one id).
// Apartment (property development) projects have many buyers, so they have no single customer here.
export function projectCustomerOptionId(project: any, customerAlias: Map<string, string>): string | null {
  if ((project?.businessModel ?? project?.business_model) === 'property_development') return null;
  const customerId = project?.customerId ?? project?.customer_id ?? null;
  if (!customerId) return null;
  return customerAlias.get(customerId) ?? customerId;
}

// Projects a customer may be billed on: their own projects and projects with no customer set.
// keepProjectId keeps the current selection visible while an older record is being edited.
export function projectsForCustomer(
  projects: any[],
  customerId: string,
  customerAlias: Map<string, string>,
  keepProjectId?: string,
): any[] {
  if (!customerId) return projects ?? [];
  return (projects ?? []).filter((project) => {
    if (keepProjectId && project?.id === keepProjectId) return true;
    const owner = projectCustomerOptionId(project, customerAlias);
    return !owner || owner === customerId;
  });
}

// Total of receipts that still count as money received: voided receipts are listed but never totalled.
export function activeReceiptTotal(receipts: Array<{ amount?: unknown; voidedAt?: string | null; voided_at?: string | null }>): number {
  return (receipts ?? [])
    .filter((receipt) => !(receipt?.voidedAt ?? receipt?.voided_at))
    .reduce((sum, receipt) => sum + money(receipt?.amount), 0);
}

// Customer balance net of advances, on the same rules as Reports: each customer's issued-invoice outstanding
// less that customer's unapplied (non-voided) receipt balance, never below zero. Advances with no customer offset nothing.
export function netCustomerOutstanding(issuedInvoices: any[], receipts: any[]): number {
  const due = new Map<string, number>();
  for (const invoice of issuedInvoices ?? []) {
    const total = money(invoice?.grand_total);
    const paid = money(invoice?.paid_amount ?? invoice?.paidAmount);
    const left = money(invoice?.outstanding_amount ?? invoice?.outstandingAmount ?? Math.max(0, total - paid));
    if (left <= 0) continue;
    const key = String(invoice?.customer_id ?? '');
    due.set(key, (due.get(key) ?? 0) + left);
  }
  const advance = new Map<string, number>();
  for (const receipt of receipts ?? []) {
    if (receipt?.voidedAt || receipt?.voided_at) continue;
    const customerId = receipt?.customerId ?? receipt?.customer_id;
    const left = money(receipt?.unallocatedAmount ?? receipt?.unallocated_amount);
    if (!customerId || left <= 0) continue;
    advance.set(String(customerId), (advance.get(String(customerId)) ?? 0) + left);
  }
  let net = 0;
  for (const [customerId, amount] of due) net += Math.max(0, amount - (customerId ? advance.get(customerId) ?? 0 : 0));
  return Math.round(net * 100) / 100;
}

/** The four numbers a builder asks for. The Money tab shows the same ones, with the details under them. */
export const fourNumbers = (money: { customerCollections: number; actualCost: number; netOutstanding: number; bookingReceiptOutstanding: number; totalProjectExpenseOutstanding?: number }) => [
    { label: 'Received', value: money.customerCollections, helper: 'From customers' },
    { label: 'Spent', value: money.actualCost, helper: 'All bills and expenses' },
    { label: 'To collect', value: money.netOutstanding + money.bookingReceiptOutstanding, helper: 'Asked and not paid yet' },
    { label: 'To pay', value: money.totalProjectExpenseOutstanding ?? 0, helper: 'Bills not paid yet' },
];
