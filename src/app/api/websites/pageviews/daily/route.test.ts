import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { checkAuth } from '@/lib/auth';
import { getDailyPageviews } from '@/queries/sql/exports/getDailyPageviews';
import { GET } from './route';

vi.mock('@/lib/auth', () => ({ checkAuth: vi.fn() }));
vi.mock('@/lib/load', () => ({}));
vi.mock('@/queries/prisma', () => ({}));
vi.mock('@/queries/sql/exports/getDailyPageviews', () => ({ getDailyPageviews: vi.fn() }));

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ now: new Date('2026-03-02T00:00:00Z') });
  vi.mocked(checkAuth).mockResolvedValue({
    user: { id: 'a', role: 'admin', isAdmin: true },
  } as any);
  vi.mocked(getDailyPageviews).mockResolvedValue([
    { websiteId: A, domain: 'a.example', pageviews: 3 },
    { websiteId: B, domain: 'b.example', pageviews: 1 },
  ]);
});
afterEach(() => vi.useRealTimers());

const get = (params: string) =>
  GET(new Request(`https://example.test/api/websites/pageviews/daily?${params}`));

test('refuses who may not read the exports', async () => {
  vi.mocked(checkAuth).mockResolvedValue({ user: { id: 'a', role: 'user' } } as any);
  expect((await get('day=2026-03-01')).status).toBe(401);
  vi.mocked(checkAuth).mockResolvedValue(null);
  expect((await get('day=2026-03-01')).status).toBe(401);
  expect(getDailyPageviews).not.toHaveBeenCalled();
});

test('refuses a day that is not over, or is not a day', async () => {
  for (const day of ['2026-03-02', '2027-01-01', '2026-02-30', '2026-3-1', '1772323200000', '']) {
    expect((await get(`day=${day}`)).status, day).toBe(400);
  }
  expect((await get('')).status).toBe(400);
  expect(getDailyPageviews).not.toHaveBeenCalled();
});

test('refuses a wrong place or size of a page', async () => {
  for (const more of ['after=a', 'limit=0', 'limit=50001', 'limit=1.5']) {
    expect((await get(`day=2026-03-01&${more}`)).status, more).toBe(400);
  }
});

test('reads exactly one day in UTC, and says where the next page begins', async () => {
  const response = await get(`day=2026-03-01&limit=2&after=${A}`);
  expect(getDailyPageviews).toHaveBeenCalledWith(
    new Date('2026-03-01T00:00:00Z'),
    new Date('2026-03-02T00:00:00Z'),
    A,
    2,
  );
  expect(response.headers.get('cache-control')).toContain('no-store');
  expect(await response.json()).toEqual({
    day: '2026-03-01',
    data: [
      { websiteId: A, domain: 'a.example', pageviews: 3 },
      { websiteId: B, domain: 'b.example', pageviews: 1 },
    ],
    next: B,
  });
});

test('a page that is not full is the last one', async () => {
  expect((await (await get('day=2026-03-01&limit=3')).json()).next).toBeNull();
  vi.mocked(getDailyPageviews).mockResolvedValue([]);
  expect(await (await get('day=2026-03-01&limit=3')).json()).toEqual({
    day: '2026-03-01',
    data: [],
    next: null,
  });
});
