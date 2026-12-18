-- Customer receipts get numbers from document_sequences (document_type 'Receipt'), in the same
-- company + financial-year series style as quotations and invoices, instead of RCPT-<timestamp>.
-- The live check constraint already allows 'Invoice' (added outside the migration history), so the
-- constraint is recreated with every type in use. Existing receipt numbers are not changed.
ALTER TABLE public.document_sequences
  DROP CONSTRAINT IF EXISTS document_sequences_document_type_check;

ALTER TABLE public.document_sequences
  ADD CONSTRAINT document_sequences_document_type_check
  CHECK (document_type IN ('Quotation', 'BookingReceipt', 'Invoice', 'Receipt'));
