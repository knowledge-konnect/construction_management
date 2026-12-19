-- Rent is available to company expenses as well as project expenses. Apply after 0052.
--
-- 0052 inserted a global 'rent' category with ON CONFLICT DO NOTHING. Databases that already had a global 'rent'
-- category (seeded for project expenses) kept it as applies_to = 'project', so Rent was missing from the Company
-- Expenses category list. 'both' keeps it in project expense pickers and adds it to company expenses.
--
-- Only that one global row changes, and only while it is still 'project'. No expense row is touched: expenses keep
-- the category id they already have. Safe to re-run.

UPDATE public.expense_categories
SET applies_to = 'both'
WHERE company_id IS NULL
  AND code = 'rent'
  AND applies_to = 'project';
