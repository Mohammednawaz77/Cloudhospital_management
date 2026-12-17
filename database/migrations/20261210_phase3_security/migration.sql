-- Phase 3 (Security/DPDP): additive columns + append-only audit trail.
-- No existing columns/data are dropped or rewritten (sessions backfill only
-- copies existing timestamps into the new columns).
--
-- users: TOTP 2FA (secret stored AES-256-GCM encrypted, see backend code)
ALTER TABLE "users" ADD COLUMN "totp_enabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "users" ADD COLUMN "totp_secret" TEXT;

-- sessions: idle-timeout + absolute-cap enforcement
ALTER TABLE "sessions" ADD COLUMN "last_seen_at" TIMESTAMPTZ(6);
ALTER TABLE "sessions" ADD COLUMN "absolute_expires_at" TIMESTAMPTZ(6);
UPDATE "sessions"
SET "last_seen_at" = COALESCE("created_at", now()),
    "absolute_expires_at" = "expires_at";

-- audit_logs: hash chain (existing rows keep NULL = pre-chain, documented)
ALTER TABLE "audit_logs" ADD COLUMN "prev_hash" VARCHAR(64);
ALTER TABLE "audit_logs" ADD COLUMN "entry_hash" VARCHAR(64);

-- Append-only enforcement: block UPDATE/DELETE at the database level.
CREATE OR REPLACE FUNCTION audit_logs_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only (Phase 3 tamper control)';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS audit_logs_no_update_delete ON "audit_logs";
CREATE TRIGGER audit_logs_no_update_delete
  BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION audit_logs_append_only();
