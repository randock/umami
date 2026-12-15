import { beforeEach, expect, test, vi } from 'vitest';
import { parseRequest } from '@/lib/request';
import { canViewAllWebsites } from '@/permissions';
import { getLandingFunnel } from '@/queries/sql/reports/getLandingFunnel';
import { GET } from './route';

vi.mock('@/lib/request', () => ({ parseRequest: vi.fn() }));
vi.mock('@/permissions', () => ({ canViewAllWebsites: vi.fn() }));
vi.mock('@/queries/sql/reports/getLandingFunnel', () => ({ getLandingFunnel: vi.fn() }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(parseRequest).mockImplementation(async (request, schema) => {
    const params = schema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    return params.success
      ? { auth: {}, query: params.data }
      : { error: () => new Response(null, { status: 400 }) };
  });
});

const get = (days = '') =>
  GET(new Request(`https://example.test/api/websites/landing-funnel${days}`));

test('requires permission across all websites', async () => {
  vi.mocked(canViewAllWebsites).mockResolvedValue(false);
  expect((await get()).status).toBe(401);
  expect(getLandingFunnel).not.toHaveBeenCalled();
});

test('rejects unbounded ranges before running a query', async () => {
  expect((await get('?days=3000')).status).toBe(400);
  expect(getLandingFunnel).not.toHaveBeenCalled();
});

test('uses a bounded default and prevents public caching', async () => {
  vi.mocked(canViewAllWebsites).mockResolvedValue(true);
  const data = { startAt: '2026-01-01T00:00:00Z', endAt: '2026-01-08T00:00:00Z', segments: [] };
  vi.mocked(getLandingFunnel).mockResolvedValue(data);
  const result = await get();
  expect(getLandingFunnel).toHaveBeenCalledWith(7);
  expect(result.headers.get('cache-control')).toContain('no-store');
  expect(await result.json()).toEqual(data);
});
