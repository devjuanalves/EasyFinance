-- Infrastructure only. Previously applied migrations and all 37 tables are unchanged.
CREATE TABLE notification_outbox (
 id UUID PRIMARY KEY,
 user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 reset_token_id UUID UNIQUE REFERENCES password_reset_tokens(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 verification_token_id UUID UNIQUE REFERENCES email_verification_tokens(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 type TEXT NOT NULL CHECK (type IN ('reset','verify','change')),
 state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','processing','accepted','failed','expired','cancelled')),
 created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 eligible_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 expires_at TIMESTAMPTZ(6) NOT NULL,
 attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
 max_attempts INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 10),
 lease_owner UUID, lease_until TIMESTAMPTZ(6),
 lease_recoveries INTEGER NOT NULL DEFAULT 0 CHECK (lease_recoveries >= 0),
 temporary_failures INTEGER NOT NULL DEFAULT 0 CHECK (temporary_failures >= 0),
 failure TEXT CHECK (failure IN ('temporary','permanent','timeout','crypto','exhausted','invalid_proof','expired')),
 completed_at TIMESTAMPTZ(6), key_id TEXT NOT NULL,
 nonce BYTEA, ciphertext BYTEA, tag BYTEA,
 CHECK (expires_at > created_at), CHECK (attempts <= max_attempts),
 CHECK ((type='reset' AND reset_token_id IS NOT NULL AND verification_token_id IS NULL) OR (type IN ('verify','change') AND reset_token_id IS NULL AND verification_token_id IS NOT NULL)),
 CHECK ((state='processing') = (lease_owner IS NOT NULL AND lease_until IS NOT NULL)),
 CHECK ((state IN ('pending','processing') AND nonce IS NOT NULL AND octet_length(nonce)=12 AND ciphertext IS NOT NULL AND octet_length(ciphertext) BETWEEN 1 AND 4096 AND tag IS NOT NULL AND octet_length(tag)=16 AND completed_at IS NULL) OR (state IN ('accepted','failed','expired','cancelled') AND nonce IS NULL AND ciphertext IS NULL AND tag IS NULL AND completed_at IS NOT NULL))
);
CREATE INDEX notification_outbox_state_eligible_at_lease_until_idx ON notification_outbox(state,eligible_at,lease_until);
CREATE INDEX notification_outbox_completed_at_idx ON notification_outbox(completed_at);
-- Lock-only capability avoids granting the worker UPDATE on user credentials.
CREATE FUNCTION ef_lock_notification_identity(target UUID) RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 PERFORM id FROM public.users WHERE id=target FOR UPDATE;
 RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION ef_lock_notification_identity(UUID) FROM PUBLIC;
