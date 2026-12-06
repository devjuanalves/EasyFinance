-- Additive provider metadata. Historical 38 application tables remain.
ALTER TABLE notification_outbox
 ADD COLUMN provider TEXT,
 ADD COLUMN provider_message_id TEXT,
 ADD COLUMN delivery_status TEXT,
 ADD COLUMN provider_event_at TIMESTAMPTZ(6),
 ADD COLUMN provider_event_ids TEXT[] NOT NULL DEFAULT '{}',
 ADD CONSTRAINT notification_provider_name CHECK(provider IS NULL OR provider ~ '^[a-z][a-z0-9_-]{0,31}$'),
 ADD CONSTRAINT notification_provider_status CHECK(delivery_status IS NULL OR delivery_status IN ('accepted','sent','delayed','delivered','failed','bounced','suppressed','complained')),
 ADD CONSTRAINT notification_provider_binding CHECK(provider_message_id IS NULL OR (provider IS NOT NULL AND state='accepted' AND delivery_status IS NOT NULL)),
 ADD CONSTRAINT notification_provider_events_bound CHECK(cardinality(provider_event_ids)<=128);
CREATE UNIQUE INDEX notification_outbox_provider_provider_message_id_key ON notification_outbox(provider,provider_message_id);
CREATE TABLE notification_provider_budget (
 id TEXT PRIMARY KEY CHECK(id ~ '^[a-z][a-z0-9_-]{0,31}$'),
 day_start TIMESTAMPTZ(6) NOT NULL,
 month_start TIMESTAMPTZ(6) NOT NULL,
 daily INTEGER NOT NULL DEFAULT 0 CHECK(daily>=0),
 monthly INTEGER NOT NULL DEFAULT 0 CHECK(monthly>=0),
 observed_daily INTEGER NOT NULL DEFAULT 0 CHECK(observed_daily>=0),
 observed_monthly INTEGER NOT NULL DEFAULT 0 CHECK(observed_monthly>=0),
 blocked_until TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
