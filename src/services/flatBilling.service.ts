/**
 * Flat Billing (booking receipt) service — talks to the Fastify backend
 * (/api/flat-billings/*) exclusively, mirroring document.service.ts's
 * pattern exactly. There is no direct Supabase access here.
 *
 * localStorage (flatBillingRepo, see src/lib/flatBilling.ts) is used ONLY as
 * a client-side recovery/autosave cache — written on every successful save,
 * read only if the backend request itself fails. Supabase/the backend
 * remains the source of truth.
 */
import type { FlatBilling } from '@/lib/flatBilling';
import { flatBillingRepo, parseFlatBillingRow } from '@/lib/flatBilling';
import { apiDelete, apiGet, apiPost } from '@/services/apiClient';
import { getCurrentUserIdFromToken } from '@/services/auth.service';

function currentStorageScope(companyId: string) {
  return { userId: getCurrentUserIdFromToken() ?? 'anonymous', companyId };
}

export async function listFlatBillings(companyId: string, projectId?: string): Promise<FlatBilling[]> {
  const endpoint = projectId ? `/api/flat-billings?projectId=${encodeURIComponent(projectId)}` : '/api/flat-billings';
  const { data, error } = await apiGet<{ flatBillings: any[] }>(endpoint);
  if (!error && Array.isArray(data?.flatBillings)) {
    return data!.flatBillings.map(parseFlatBillingRow);
  }

  console.warn('Failed to load receipts from the server, showing locally cached drafts', error);
  return flatBillingRepo.list(currentStorageScope(companyId));
}

export async function getFlatBilling(id: string, companyId?: string): Promise<FlatBilling | null> {
  const { data, error } = await apiGet<{ flatBilling: any }>(`/api/flat-billings/${id}`);
  if (!error && data?.flatBilling) {
    return parseFlatBillingRow(data.flatBilling);
  }

  console.warn('Failed to load receipt from the server, checking locally cached drafts', error);
  if (!companyId) return null;
  return flatBillingRepo.get(currentStorageScope(companyId), id);
}

export interface SaveFlatBillingResult {
  ok: boolean;
  receiptNumber?: string;
  error?: string;
}

export async function saveFlatBilling(billing: FlatBilling, companyId: string, _userId: string): Promise<SaveFlatBillingResult> {
  // Always cache the draft locally first — if the network request below
  // fails, the user's edits aren't lost and can be recovered on retry.
  try {
    flatBillingRepo.save(currentStorageScope(companyId), billing);
  } catch (cacheError) {
    // A full or blocked browser cache must not stop the save to the server.
    console.warn('Could not cache the receipt locally', cacheError);
  }

  const { data, error } = await apiPost<{ ok: boolean; id: string; receiptNumber?: string }>('/api/flat-billings', {
    flatBilling: {
      ...billing,
      projectId: billing.projectId ?? null,
      projectUnitId: billing.projectUnitId ?? null,
      projectName: billing.projectName ?? '',
    },
    companyId,
  });

  if (error || !data?.ok) {
    console.warn('Failed to save receipt to the server; it remains cached locally until the next successful save', error);
    return {
      ok: false,
      error: error || 'The flat booking could not be saved. Please try again.',
    };
  }

  return { ok: true, receiptNumber: data.receiptNumber };
}

const RECEIPT_METHODS: Record<string, string> = { Cash: 'cash', Cheque: 'cheque', UPI: 'upi', 'NEFT / RTGS': 'bank_transfer', 'Bank Transfer': 'bank_transfer' };

/** Adds what the buyer paid at booking to Payments received. The booking has to be saved first, because it links the buyer to the project. */
export async function saveBookingPayment(billing: FlatBilling, amount: number): Promise<{ ok: boolean; error?: string }> {
  const { data, error: loadError } = await apiGet<{ flatBilling: { customer_id: string | null } }>(`/api/flat-billings/${billing.id}`);
  const customerId = data?.flatBilling?.customer_id;
  if (loadError || !customerId) return { ok: false, error: loadError || undefined };
  const { error } = await apiPost('/api/receipts', {
    receipt: {
      customerId,
      projectId: billing.projectId ?? null,
      amount,
      paymentMethod: RECEIPT_METHODS[billing.paymentMode] ?? 'other',
      receivedDate: billing.date,
      notes: `Booking of flat ${billing.flatNo}`,
    },
  });
  return error ? { ok: false, error } : { ok: true };
}

export async function deleteFlatBilling(id: string, companyId?: string): Promise<boolean> {
  const { error } = await apiDelete<{ ok: boolean }>('/api/flat-billings/' + id);
  if (!error) {
    if (companyId) flatBillingRepo.delete(currentStorageScope(companyId), id);
    return true;
  }

  console.warn('Failed to delete receipt on the server', error);
  return false;
}

export async function nextFlatBillingSequence(companyId: string): Promise<number> {
  const { data, error } = await apiGet<{ nextSequence: number }>(`/api/flat-billings/next-sequence?companyId=${encodeURIComponent(companyId)}`);
  if (!error && typeof data?.nextSequence === 'number') {
    return data.nextSequence;
  }

  console.warn('Failed to get sequence from the server, falling back to a local counter', error);
  return flatBillingRepo.nextSequence(currentStorageScope(companyId));
}
