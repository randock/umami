-- Fork migration: drop the session and website_event indexes that no query
-- uses. In production they had no scans at all in pg_stat_user_indexes, while
-- every new session and event still had to update them.
--
-- Production already dropped them by hand with DROP INDEX CONCURRENTLY, which
-- cannot run inside a migration transaction. On any other large database do the
-- same first: a plain DROP INDEX locks the table while it waits and runs.

-- session
DROP INDEX IF EXISTS "session_created_at_idx";
DROP INDEX IF EXISTS "session_website_id_idx";
DROP INDEX IF EXISTS "session_website_id_created_at_idx";
DROP INDEX IF EXISTS "session_website_id_created_at_browser_idx";
DROP INDEX IF EXISTS "session_website_id_created_at_os_idx";
DROP INDEX IF EXISTS "session_website_id_created_at_device_idx";
DROP INDEX IF EXISTS "session_website_id_created_at_screen_idx";
DROP INDEX IF EXISTS "session_website_id_created_at_language_idx";
DROP INDEX IF EXISTS "session_website_id_created_at_country_idx";
DROP INDEX IF EXISTS "session_website_id_created_at_region_idx";
DROP INDEX IF EXISTS "session_website_id_created_at_city_idx";

-- website_event
DROP INDEX IF EXISTS "website_event_visit_id_idx";
DROP INDEX IF EXISTS "website_event_website_id_idx";
DROP INDEX IF EXISTS "website_event_website_id_created_at_url_path_idx";
DROP INDEX IF EXISTS "website_event_website_id_created_at_url_query_idx";
DROP INDEX IF EXISTS "website_event_website_id_created_at_referrer_domain_idx";
DROP INDEX IF EXISTS "website_event_website_id_created_at_page_title_idx";
DROP INDEX IF EXISTS "website_event_website_id_visit_id_created_at_idx";
