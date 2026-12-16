import { Client } from 'pg';
import { expect, test, vi } from 'vitest';
import { landingFunnelSql } from './getLandingFunnel';

vi.mock('@/lib/prisma', () => ({ default: {} }));

// Run with FUNNEL_TEST_DATABASE_URL pointing at local PostgreSQL. All writes
// use temporary tables on one connection, shadowing any permanent tables.
test.skipIf(!process.env.FUNNEL_TEST_DATABASE_URL)(
  'attributes ordered, deduplicated paths to the first locale and website',
  async () => {
    const db = new Client({ connectionString: process.env.FUNNEL_TEST_DATABASE_URL });
    await db.connect();
    try {
      await db.query(`
      create temporary table website (website_id int primary key, reset_at timestamptz, deleted_at timestamptz);
      create temporary table website_event (event_id serial primary key, website_id int, created_at timestamptz, event_type int, event_name text);
      create temporary table event_data (website_event_id int, website_id int, created_at timestamptz, data_key text, string_value text);
      insert into website values (1,null,null),(2,null,null),(3,null,now());
    `);
      let t = Date.parse('2026-01-02T00:00:00Z');
      const event = async (
        name: string,
        method = 'buy-now',
        site = 1,
        locale = 'nl-be',
        id = 'a',
      ) => {
        t += 1000;
        await db.query(
          `with e as (
        insert into website_event (website_id,created_at,event_type,event_name)
        values ($1,$2,2,$3) returning *
      ) insert into event_data select event_id, website_id, created_at, key, value from e, jsonb_each_text($4)`,
          [
            site,
            new Date(t),
            name,
            JSON.stringify({ theme: 'modern', locale, method, journey: `j${id.repeat(32)}` }),
          ],
        );
      };
      await event('landing-view');
      await event('landing-view', 'buy-now', 1, 'en-gb');
      for (const name of [
        'buy-box-submit',
        'contact-completed',
        'billing-completed',
        'payment-attempted',
        'payment-failed',
        'payment-attempted',
        'payment-succeeded',
        'payment-succeeded',
      ])
        await event(name);
      await event('buy-box-submit', 'rent');
      await event('landing-view', 'buy-now', 2);
      await event('contact-completed', 'buy-now', 2);
      await event('buy-box-submit', 'buy-now', 2);
      await event('payment-succeeded', 'buy-now', 2);
      for (const name of ['buy-box-submit', 'contact-completed', 'lead-confirmed'])
        await event(name, 'make-offer', 2);
      await event('landing-view', 'buy-now', 3);
      await event('landing-view', 'rent', 1, 'fr-fr', 'b');

      // A reload inside the report does not count as a new entry.
      t = Date.parse('2026-01-01T23:59:58Z');
      await event('landing-view', 'buy-now', 1, 'en-gb', 'c');
      await event('landing-view', 'buy-now', 1, 'en-gb', 'c');
      await event('buy-box-submit', 'buy-now', 1, 'en-gb', 'c');

      // Steps without an entry, and those before the first view, must not count.
      await event('buy-box-submit', 'rent', 1, 'en-gb', 'd');
      await event('buy-box-submit', 'rent', 1, 'de-de', 'e');
      await event('landing-view', 'rent', 1, 'de-de', 'e');
      await event('contact-completed', 'rent', 1, 'de-de', 'e');

      // A second view cannot move the 24-hour conversion deadline.
      t = Date.parse('2026-01-02T00:00:00Z');
      await event('landing-view', 'make-offer', 1, 'nl-nl', 'f');
      await event('buy-box-submit', 'make-offer', 1, 'nl-nl', 'f');
      await event('contact-completed', 'make-offer', 1, 'nl-nl', 'f');
      t = Date.parse('2026-01-02T23:59:59Z');
      await event('landing-view', 'make-offer', 1, 'nl-nl', 'f');
      await event('lead-confirmed', 'make-offer', 1, 'nl-nl', 'f');

      const values: unknown[] = [];
      const params: Record<string, unknown> = {
        startDate: new Date('2026-01-02'),
        endDate: new Date('2026-01-09'),
        lookback: new Date('2026-01-01'),
        eventType: 2,
      };
      const sql = landingFunnelSql.replace(
        /\{\{(\w+)\}\}/g,
        (_, name) => `$${values.push(params[name])}`,
      );
      const { rows } = await db.query(sql, values);
      const segment = (method: string, locale = 'nl-be') =>
        rows.find(row => row.locale === locale && row.method === method);
      expect(rows).toHaveLength(28);
      expect(segment('purchases', 'en-gb')).toBeUndefined();
      expect(segment('rent', 'de-de')).toMatchObject({ visits: 1, submitted: 0, contacts: 0 });
      expect(segment('make-offer', 'nl-nl')).toMatchObject({
        visits: 1,
        submitted: 1,
        contacts: 1,
        completed: 0,
      });
      expect(segment('purchases')).toEqual({
        method: 'purchases',
        theme: 'modern',
        locale: 'nl-be',
        visits: 2,
        submitted: 2,
        contacts: 1,
        billing: 1,
        attempted: 1,
        failed: 1,
        completed: 1,
      });
      expect(segment('rent')).toMatchObject({ submitted: 1, contacts: 0, completed: 0 });
      expect(segment('make-offer')).toMatchObject({
        submitted: 1,
        contacts: 1,
        completed: 1,
        billing: 0,
      });
      expect(segment('buy-now', 'fr-fr')).toMatchObject({ visits: 1, submitted: 0, completed: 0 });
    } finally {
      await db.end();
    }
  },
);
