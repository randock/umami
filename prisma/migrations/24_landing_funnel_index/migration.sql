-- Production already has this partial covering index. As in migration 23,
-- check before issuing CREATE INDEX to avoid locking an active event table.
DO $$
BEGIN
  IF to_regclass('website_event_landing_funnel_idx') IS NOT NULL THEN
    RETURN;
  END IF;

  -- On a large installation, build this optional index separately with
  -- CREATE INDEX CONCURRENTLY so tracking can continue during the build.
  IF (SELECT reltuples FROM pg_class WHERE oid = 'website_event'::regclass) > 1000000 THEN
    RAISE WARNING 'Skipping website_event_landing_funnel_idx on a large table. Build it concurrently using the definition in migration 24.';
    RETURN;
  END IF;

  CREATE INDEX website_event_landing_funnel_idx
    ON website_event (created_at)
    INCLUDE (event_type, event_id, website_id, event_name)
    WHERE event_name IN (
      'landing-view', 'buy-box-submit', 'domain-appraisal-box-submit',
      'contact-completed', 'billing-completed', 'payment-attempted',
      'payment-failed', 'payment-succeeded', 'lead-confirmed'
    );
END $$;
