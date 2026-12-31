import { Client } from 'pg';
import { expect, test, vi } from 'vitest';
import { getDomainPageviews } from '@/queries/sql/pageviews/getDomainPageviews';
import { getDailyPageviews } from './getDailyPageviews';
import { getWebsiteDomains } from './getWebsiteDomains';

const db = vi.hoisted(() => ({ client: null as unknown as Client }));

// The same placeholders as the real rawQuery, on the connection of this test.
vi.mock('@/lib/prisma', () => ({
  default: {
    rawQuery: async (sql: string, data: Record<string, unknown>) => {
      const values: unknown[] = [];
      const text = sql.replaceAll(
        /\{\{\s*(\w+)(::\w+)?\s*}}/g,
        (_, name, type) => `$${values.push(data[name])}${type ?? ''}`,
      );
      return (await db.client.query(text, values)).rows;
    },
  },
}));

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const ZERO = '00000000-0000-0000-0000-000000000000';
const DAY = 86_400_000;

// Run with EXPORT_TEST_DATABASE_URL pointing at local PostgreSQL. All writes
// use temporary tables on one connection, shadowing any permanent tables.
test.skipIf(!process.env.EXPORT_TEST_DATABASE_URL)(
  'counts per website and day, and adds up to the export of 30 days',
  async () => {
    db.client = new Client({ connectionString: process.env.EXPORT_TEST_DATABASE_URL });
    await db.client.connect();
    try {
      await db.client.query(`
        create temporary table website (website_id uuid primary key, domain text, created_at timestamptz default now(), deleted_at timestamptz);
        create temporary table website_event (website_id uuid, created_at timestamptz, event_type int);
      `);
      await db.client.query(
        `insert into website (website_id, domain, deleted_at) values
          ($1, 'a.example', null), ($2, 'b.example', null), ($3, 'deleted.example', now()), ($4, null, null), ($5, 'quiet.example', null)`,
        [1, 2, 3, 4, 5].map(id),
      );
      // Yesterday in UTC, so that all of it is also in the last 30 days.
      const start = new Date(Math.floor(Date.now() / DAY) * DAY - DAY);
      const end = new Date(start.getTime() + DAY);
      const event = (n: number, at: number, type = 1) =>
        db.client.query('insert into website_event values ($1, $2, $3)', [
          id(n),
          new Date(at),
          type,
        ]);
      await event(1, start.getTime() - 1);
      await event(1, start.getTime());
      await event(1, end.getTime() - 1);
      await event(1, end.getTime() - 1, 2);
      await event(1, end.getTime());
      await event(2, start.getTime() + 1000);
      await event(3, start.getTime() + 1000);
      await event(4, start.getTime() + 1000);

      const a = { websiteId: id(1), domain: 'a.example', pageviews: 2 };
      const b = { websiteId: id(2), domain: 'b.example', pageviews: 1 };
      expect(await getDailyPageviews(start, end, ZERO, 10)).toEqual([a, b]);
      expect(await getDailyPageviews(start, end, ZERO, 1)).toEqual([a]);
      expect(await getDailyPageviews(start, end, id(1), 1)).toEqual([b]);
      expect(await getDailyPageviews(start, end, id(2), 1)).toEqual([]);

      const total: Record<string, number> = {};
      for (const day of [-DAY, 0, DAY]) {
        const from = new Date(start.getTime() + day);
        for (const row of await getDailyPageviews(from, new Date(from.getTime() + DAY), ZERO, 10)) {
          total[row.domain] = (total[row.domain] ?? 0) + row.pageviews;
        }
      }
      expect(total).toEqual({ 'a.example': 4, 'b.example': 1 });
      expect(await getDomainPageviews()).toEqual([
        { domains: 'a.example', pageviews: 4 },
        { domains: 'b.example', pageviews: 1 },
      ]);

      const list = await getWebsiteDomains(ZERO, 10);
      expect(list.map(site => site.domain)).toEqual(['a.example', 'b.example', 'quiet.example']);
      expect((await getWebsiteDomains(id(1), 1)).map(site => site.websiteId)).toEqual([id(2)]);
    } finally {
      await db.client.end();
    }
  },
);
