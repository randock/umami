import { beforeEach, expect, test, vi } from 'vitest';
import { checkAuth } from '@/lib/auth';
import { getWebsiteDomains } from '@/queries/sql/exports/getWebsiteDomains';
import { GET } from './route';

vi.mock('@/lib/auth', () => ({ checkAuth: vi.fn() }));
vi.mock('@/lib/load', () => ({}));
vi.mock('@/queries/prisma', () => ({}));
vi.mock('@/queries/sql/exports/getWebsiteDomains', () => ({ getWebsiteDomains: vi.fn() }));

const A = '11111111-1111-4111-8111-111111111111';

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getWebsiteDomains).mockResolvedValue([
    { websiteId: A, domain: 'a.example', createdAt: new Date('2026-01-01T00:00:00Z') },
  ]);
});

const get = (params = '') => GET(new Request(`https://example.test/api/websites/domains${params}`));

test('refuses who may not read the exports', async () => {
  vi.mocked(checkAuth).mockResolvedValue({ user: { id: 'a', role: 'view-only' } } as any);
  expect((await get()).status).toBe(401);
  expect(getWebsiteDomains).not.toHaveBeenCalled();
});

test('lists the websites in pages', async () => {
  vi.mocked(checkAuth).mockResolvedValue({
    user: { id: 'a', role: 'admin', isAdmin: true },
  } as any);
  const response = await get('?limit=1');
  expect(getWebsiteDomains).toHaveBeenCalledWith('00000000-0000-0000-0000-000000000000', 1);
  expect(response.headers.get('cache-control')).toContain('no-store');
  expect(await response.json()).toEqual({
    data: [{ websiteId: A, domain: 'a.example', createdAt: '2026-01-01T00:00:00.000Z' }],
    next: A,
  });
  expect((await (await get()).json()).next).toBeNull();
});
