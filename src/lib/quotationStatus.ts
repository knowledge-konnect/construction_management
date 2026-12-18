import type { QuotationStatus } from './models';

// Same rules as server/src/quotationRules.ts (the server enforces them; tests keep the two tables equal).
const ALLOWED_NEXT: Record<QuotationStatus, QuotationStatus[]> = {
  DRAFT: ['GENERATED'],
  GENERATED: ['DRAFT', 'SENT', 'ACCEPTED', 'REJECTED'],
  SENT: ['DRAFT', 'ACCEPTED', 'REJECTED'],
  ACCEPTED: [],
  REJECTED: ['DRAFT'],
  EXPIRED: ['DRAFT'],
};

/** Today's date in India (yyyy-mm-dd), the same clock the API uses. */
export function todayInIndia(now: Date = new Date()): string {
  return new Date(now.getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** Generated and Sent quotations expire after their valid-until date (India time). The stored status is not changed. */
export function isQuotationExpired(status: QuotationStatus, validUntil: string | null | undefined, today: string = todayInIndia()): boolean {
  if (status === 'EXPIRED') return true;
  if (status !== 'GENERATED' && status !== 'SENT') return false;
  const date = String(validUntil ?? '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && date < today;
}

export const CUSTOMER_FACING_STATUSES: QuotationStatus[] = ['GENERATED', 'SENT', 'ACCEPTED'];

/** Statuses the list may offer for a quotation. An owner/admin may also reopen Accepted as Sent (the server refuses it if a project uses the quotation). */
export function allowedNextStatuses(from: QuotationStatus, isManager: boolean): QuotationStatus[] {
  const next = ALLOWED_NEXT[from] ?? [];
  return from === 'ACCEPTED' && isManager ? ['SENT'] : next;
}

