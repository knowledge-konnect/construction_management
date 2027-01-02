// A flat booking, as the website's form and the PDF use it.

export interface FlatPaymentRow {
  id: string;
  stage: string;
  amount: number;
  dueDate: string;
  status: string;
}

export interface FlatBilling {
  id: string;
  receiptNumber: string;
  bookingId: string;
  date: string;
  projectId?: string;
  projectUnitId?: string;
  projectName?: string;
  bookingStatus?: 'Draft' | 'Confirmed' | 'Cancelled' | 'Completed';

  // Buyer
  buyerName: string;
  buyerAddress: string;
  buyerPhone: string;
  buyerPanAadhar: string;

  // Flat details
  flatNo: string;
  floor: string;
  blockTower: string;
  areaSqft: string;
  ratePerSqft: string;
  agreementValue: string;
  balanceDue: string;
  paymentMode: string;
  dueDate: string;

  // Payment schedule
  payments: FlatPaymentRow[];

  // Terms
  terms: string[];

  createdAt: string;
  updatedAt: string;
}

export function calcFlatTotal(b: Pick<FlatBilling, 'areaSqft' | 'ratePerSqft'>): number {
  const area = parseFloat(b.areaSqft) || 0;
  const rate = parseFloat(b.ratePerSqft) || 0;
  return Math.round(area * rate * 100) / 100;
}

/** What the buyer pays: the agreed price when there is one, or else area × rate. The same rule as saveFlatBillingToDatabase. */
export function bookingPrice(b: Pick<FlatBilling, 'areaSqft' | 'ratePerSqft' | 'agreementValue'>): number {
  return parseFloat(b.agreementValue) || calcFlatTotal(b);
}

/** What came in, by the stages marked Paid. A stage marked Partially Paid does not say how much, so it is not counted. */
export function bookingReceived(b: Pick<FlatBilling, 'payments'>): number {
  return Math.round(b.payments.reduce((sum, p) => sum + (p.status === 'Paid' ? p.amount || 0 : 0), 0) * 100) / 100;
}

function pickSingle<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return (value as T) ?? null;
}

/** A booking as the API gives it. */
export function parseFlatBillingRow(row: any): FlatBilling {
  const customer = pickSingle<any>(row.customers);
  const details = pickSingle<any>(row.booking_receipt_details);

  const payments: FlatPaymentRow[] = (row.payment_schedules ?? [])
    .slice()
    .sort((a: any, b: any) => (a.display_order ?? 0) - (b.display_order ?? 0))
    .map((p: any) => ({
      id: p.id,
      stage: p.stage_name ?? '',
      amount: Number(p.amount ?? 0),
      dueDate: p.due_date ?? '',
      status: p.status ?? 'Pending',
    }));

  const terms: string[] = (row.document_terms ?? [])
    .slice()
    .sort((a: any, b: any) => (a.display_order ?? 0) - (b.display_order ?? 0))
    .map((t: any) => t.description ?? '');

  return {
    id: row.id,
    receiptNumber: row.document_number ?? '',
    bookingId: details?.booking_id ?? '',
    date: row.quotation_date ?? '',
    projectId: row.project_id ?? row.projectId ?? '',
    projectUnitId: details?.project_unit_id ?? '',
    projectName: row.project_name ?? row.projectName ?? row.projects?.name ?? '',
    buyerName: customer?.name ?? '',
    buyerAddress: customer?.address ?? '',
    buyerPhone: customer?.mobile ?? '',
    buyerPanAadhar: details?.buyer_pan_aadhar ?? '',
    flatNo: details?.flat_no ?? '',
    floor: details?.floor ?? '',
    blockTower: details?.block_tower ?? '',
    areaSqft: row.builtup_area !== null && row.builtup_area !== undefined ? String(row.builtup_area) : '',
    ratePerSqft: details?.rate_per_sqft !== null && details?.rate_per_sqft !== undefined ? String(details.rate_per_sqft) : '',
    agreementValue: details?.agreement_value !== null && details?.agreement_value !== undefined ? String(details.agreement_value) : row.agreement_value !== null && row.agreement_value !== undefined ? String(row.agreement_value) : '',
    balanceDue: details?.balance_due !== null && details?.balance_due !== undefined ? String(details.balance_due) : row.balance_due !== null && row.balance_due !== undefined ? String(row.balance_due) : '',
    paymentMode: details?.payment_mode ?? row.payment_mode ?? '',
    dueDate: details?.due_date ?? row.due_date ?? '',
    payments,
    terms,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    bookingStatus: ['Draft', 'Confirmed', 'Cancelled', 'Completed'].includes(details?.booking_status) ? details.booking_status : 'Draft',
  };
}
