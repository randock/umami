import { afterEach, expect, test, vi } from 'vitest';
import type { Auth } from '@/lib/types';
import { canReadExports } from './export';

const auth = (id: string, role: string) =>
  ({ user: { id, role, isAdmin: role === 'admin' } }) as Auth;

afterEach(() => vi.unstubAllEnvs());

test('an admin may always read the exports', async () => {
  expect(await canReadExports(auth('a', 'admin'))).toBe(true);
});

test('a view-only user may only when it is listed', async () => {
  expect(await canReadExports(auth('a', 'view-only'))).toBe(false);
  vi.stubEnv('EXPORT_USER_IDS', 'b, a');
  expect(await canReadExports(auth('a', 'view-only'))).toBe(true);
  expect(await canReadExports(auth('c', 'view-only'))).toBe(false);
  expect(await canReadExports(auth('', 'view-only'))).toBe(false);
});

test('a user who can change something may not, even when it is listed', async () => {
  vi.stubEnv('EXPORT_USER_IDS', 'a');
  expect(await canReadExports(auth('a', 'user'))).toBe(false);
});

test('a share link may not', async () => {
  vi.stubEnv('EXPORT_USER_IDS', '');
  expect(
    await canReadExports({ user: null, shareToken: { websiteId: 'a' } } as unknown as Auth),
  ).toBe(false);
});
