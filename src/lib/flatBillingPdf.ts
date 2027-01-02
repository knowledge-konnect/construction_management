// The code is shared with the server, which makes the same PDF for the mobile app.
import { buildFlatBookingPdf } from '../../server/src/shared/flatBookingPdf';
import type { FlatBilling } from './flatBilling';
import type { CompanySettings } from './models';

export async function generateFlatBillingPDFImpl(billing: FlatBilling, settings: CompanySettings): Promise<void> {
  const doc = await buildFlatBookingPdf(billing, settings);
  const name = (billing.buyerName || 'buyer').replace(/\s+/g, '_');
  const num = billing.receiptNumber.replace(/[/\\]/g, '-');
  doc.save(`FlatBooking-${num}-${name}.pdf`);
}
