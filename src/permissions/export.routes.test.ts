import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { GET as visitorActivity } from '@/app/api/websites/[websiteId]/visitor-activity/route';
import { GET as domains } from '@/app/api/websites/domains/route';
import { GET as landingFunnel } from '@/app/api/websites/landing-funnel/route';
import { GET as dailyPageviews } from '@/app/api/websites/pageviews/daily/route';
import { checkAuth } from '@/lib/auth';

vi.mock('@/lib/auth', () => ({ checkAuth: vi.fn() }));
vi.mock('@/lib/load', () => ({}));
vi.mock('@/queries/prisma', () => ({}));
vi.mock('@/queries/sql/exports/getDailyPageviews', () => ({ getDailyPageviews: async () => [] }));
vi.mock('@/queries/sql/exports/getWebsiteDomains', () => ({ getWebsiteDomains: async () => [] }));
vi.mock('@/queries/sql/reports/getLandingFunnel', () => ({ getLandingFunnel: async () => ({}) }));
vi.mock('@/queries/sql/visitors/getVisitorActivity', () => ({
  getVisitorActivity: async () => ({}),
}));

const request = (path: string) => new Request(`https://example.test/api/websites/${path}`);

// The real permission on every call that it opens.
const calls: Record<string, () => Promise<Response>> = {
  'pageviews per day': () => dailyPageviews(request('pageviews/daily?day=2026-03-01')),
  'list of websites': () => domains(request('domains')),
  'landing funnel': () => landingFunnel(request('landing-funnel')),
  'activity of a visitor': () =>
    visitorActivity(request('a/visitor-activity?sessionId=b'), {
      params: Promise.resolve({ websiteId: 'a' }),
    }),
};

beforeEach(() => {
  vi.stubEnv('EXPORT_USER_IDS', 'listed');
  vi.useFakeTimers({ now: new Date('2026-03-05T00:00:00Z') });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

const as = (id: string, role: string) =>
  vi.mocked(checkAuth).mockResolvedValue({ user: { id, role, isAdmin: role === 'admin' } } as any);

for (const [name, call] of Object.entries(calls)) {
  test(`${name}: an admin and the listed view-only user may read it, and nobody else`, async () => {
    as('someone', 'admin');
    expect((await call()).status).toBe(200);
    as('listed', 'view-only');
    expect((await call()).status).toBe(200);
    as('someone', 'view-only');
    expect((await call()).status).toBe(401);
    as('listed', 'user');
    expect((await call()).status).toBe(401);
    vi.mocked(checkAuth).mockResolvedValue(null);
    expect((await call()).status).toBe(401);
  });
}
