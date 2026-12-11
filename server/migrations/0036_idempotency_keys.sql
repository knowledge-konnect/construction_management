-- Duplicate-request protection for payment and other money-moving endpoints.
-- The API stores one row per request it has accepted, so a double click, a retry or a
-- replayed request is answered from this table instead of being saved a second time.
-- Safe to run more than once. To undo: DROP TABLE public.idempotency_keys;

BEGIN;

CREATE TABLE IF NOT EXISTS public.idempotency_keys (
  scope text NOT NULL,                 -- the user who sent the request
  key text NOT NULL,                   -- Idempotency-Key header, or a hash of the request
  method text NOT NULL,
  path text NOT NULL,
  request_hash text NOT NULL,          -- hash of path + body, to catch a key reused for a different request
  status text NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress','completed')),
  response_status integer,
  response_body jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (scope, key)
);

CREATE INDEX IF NOT EXISTS idx_idempotency_keys_updated_at ON public.idempotency_keys (updated_at);

ALTER TABLE public.idempotency_keys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.idempotency_keys FROM anon, authenticated;
GRANT ALL ON public.idempotency_keys TO service_role;

COMMIT;
