-- Investor portal invitations (phase 1: schema only).
-- Investor access moves from "email on the row matches the signed-in email" to an explicit link:
-- the investor accepts a single-use invitation while signed in with exactly the invited email,
-- which sets project_investors.user_id. The token is stored only as a SHA-256 hash.
--
-- Rollout safety: this migration is additive. Nothing reads these columns until the API ships, and the
-- existing email fallback in resolveProjectScopedAccess stays on until a later release, so access does
-- not change when this runs. Rows that are matched by email today (user_id IS NULL) become 'none':
-- they must be invited again before the fallback is removed.
-- Idempotent: safe to run more than once. Does not modify email_verified or any user row.

ALTER TABLE public.project_investors
  ADD COLUMN IF NOT EXISTS invitation_status text NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS invitation_token_hash text,
  ADD COLUMN IF NOT EXISTS invitation_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS invited_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS invited_at timestamptz,
  ADD COLUMN IF NOT EXISTS accepted_at timestamptz,
  ADD COLUMN IF NOT EXISTS revoked_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_project_investors_invitation_status'
  ) THEN
    ALTER TABLE public.project_investors
      ADD CONSTRAINT chk_project_investors_invitation_status
      CHECK (invitation_status IN ('none', 'pending', 'accepted', 'revoked'));
  END IF;
  -- A pending invitation always has a token and an expiry; an accepted or revoked one never keeps its token.
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_project_investors_invitation_token'
  ) THEN
    ALTER TABLE public.project_investors
      ADD CONSTRAINT chk_project_investors_invitation_token
      CHECK (
        (invitation_status = 'pending' AND invitation_token_hash IS NOT NULL AND invitation_expires_at IS NOT NULL)
        OR (invitation_status <> 'pending' AND invitation_token_hash IS NULL)
      );
  END IF;
END $$;

-- Token lookup on acceptance; a hash can belong to one invitation only.
CREATE UNIQUE INDEX IF NOT EXISTS uq_project_investors_invitation_token_hash
  ON public.project_investors (invitation_token_hash)
  WHERE invitation_token_hash IS NOT NULL;

-- Portal access resolves by user_id.
CREATE INDEX IF NOT EXISTS idx_project_investors_user_active
  ON public.project_investors (user_id)
  WHERE user_id IS NOT NULL AND is_active;

-- Backfill from the current state. Only rows with no invitation history are touched.
--   linked and active  -> accepted (access already granted through user_id)
--   linked and removed -> revoked
--   not linked         -> stays 'none' (the default); email-matched access needs a fresh invitation
UPDATE public.project_investors
   SET invitation_status = CASE WHEN is_active THEN 'accepted' ELSE 'revoked' END,
       accepted_at = CASE WHEN is_active THEN COALESCE(updated_at, created_at) ELSE NULL END,
       revoked_at  = CASE WHEN is_active THEN NULL ELSE COALESCE(updated_at, created_at) END
 WHERE user_id IS NOT NULL
   AND invitation_status = 'none';

-- Before the email fallback is removed, list the investors that will need a fresh invitation (read-only):
--   SELECT pi.id, pi.project_id, pi.company_id, pi.name, pi.email
--     FROM public.project_investors pi
--    WHERE pi.is_active AND pi.user_id IS NULL AND pi.invitation_status = 'none' AND pi.email IS NOT NULL;
