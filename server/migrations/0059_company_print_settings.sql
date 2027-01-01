-- What is printed on quotations, invoices and receipts was kept in one browser only: the tagline, city, state, footer
-- and whether the bank details are shown. It is saved with the company now, so every phone and computer prints the same.
-- Only adds columns. No existing row is changed. Safe to run more than once.

ALTER TABLE public.company_settings
  ADD COLUMN IF NOT EXISTS tagline text,
  ADD COLUMN IF NOT EXISTS contact_person text,
  ADD COLUMN IF NOT EXISTS city text,
  ADD COLUMN IF NOT EXISTS state text,
  ADD COLUMN IF NOT EXISTS pincode text,
  ADD COLUMN IF NOT EXISTS show_bank_on_pdf boolean,
  ADD COLUMN IF NOT EXISTS default_state text,
  ADD COLUMN IF NOT EXISTS footer_text text;

NOTIFY pgrst, 'reload schema';
