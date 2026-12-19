-- Forward-only MFA addition. No financial data or existing migration is rewritten.
CREATE TABLE mfa_factors (
 id UUID PRIMARY KEY, user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE RESTRICT,
 version INTEGER NOT NULL DEFAULT 0 CHECK(version >= 0),
 active JSONB, pending JSONB, pending_until TIMESTAMPTZ(6), pending_session TEXT,
 last_step BIGINT NOT NULL DEFAULT -1 CHECK(last_step >= -1),
 created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK ((pending IS NULL AND pending_until IS NULL AND pending_session IS NULL) OR
        (pending IS NOT NULL AND pending_until IS NOT NULL AND pending_session ~ '^[a-f0-9]{64}$'))
);
CREATE TABLE mfa_challenges (
 id UUID PRIMARY KEY, user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 token_hash TEXT NOT NULL UNIQUE CHECK(token_hash ~ '^[a-f0-9]{64}$'),
 credential_version TEXT NOT NULL CHECK(credential_version ~ '^[a-f0-9]{64}$'),
 factor_version INTEGER NOT NULL CHECK(factor_version >= 1),
 previous_hash TEXT, remember_me BOOLEAN NOT NULL DEFAULT FALSE,
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
 created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 expires_at TIMESTAMPTZ(6) NOT NULL, used_at TIMESTAMPTZ(6), CHECK(expires_at > created_at)
);
CREATE INDEX mfa_challenges_user_id_expires_at_idx ON mfa_challenges(user_id,expires_at);
CREATE TABLE mfa_recovery_codes (
 id UUID PRIMARY KEY, user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 code_hash TEXT NOT NULL UNIQUE CHECK(code_hash ~ '^[a-f0-9]{64}$'), used_at TIMESTAMPTZ(6)
);
CREATE INDEX mfa_recovery_codes_user_id_idx ON mfa_recovery_codes(user_id);
CREATE UNIQUE INDEX auth_sessions_id_user_id_mfa_key ON auth_sessions(id,user_id);
CREATE TABLE mfa_session_proofs (
 id UUID PRIMARY KEY, user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 factor_version INTEGER NOT NULL CHECK(factor_version >= 1),
 verified_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(id,user_id) REFERENCES auth_sessions(id,user_id) ON DELETE RESTRICT
);
CREATE INDEX mfa_session_proofs_user_id_idx ON mfa_session_proofs(user_id);
ALTER TABLE account_security_events DROP CONSTRAINT account_security_events_action_check;
ALTER TABLE account_security_events ADD CONSTRAINT account_security_events_action_check CHECK(action IN (
 'login_succeeded','login_failed','password_changed','session_revoked','reset_requested','reset_completed',
 'verification_requested','verification_completed','email_change_requested','email_changed','delivery_unavailable','delivery_failed',
 'mfa_enrollment_started','mfa_activated','mfa_rotated','mfa_disabled','mfa_recovery_rotated','mfa_recovery_used','mfa_failed','mfa_verified'
));
