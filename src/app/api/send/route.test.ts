import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { parseRequest } from '@/lib/request';
import { saveEvent } from '@/queries/sql';
import { POST } from './route';

vi.mock('@/lib/request', () => ({
  parseRequest: vi.fn(),
}));

vi.mock('@/lib/clickhouse', () => ({
  default: { enabled: false },
}));

vi.mock('@/lib/load', () => ({
  fetchWebsite: vi.fn().mockResolvedValue({ id: '99999999-0000-4000-8000-000000000000' }),
}));

vi.mock('@/lib/detect', () => ({
  getClientInfo: vi.fn().mockResolvedValue({
    ip: '203.0.113.7',
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Firefox/130.0',
    device: 'desktop',
    browser: 'firefox',
    os: 'Mac OS',
    country: 'NL',
    region: 'NL-NH',
    city: 'Amsterdam',
  }),
  hasBlockedIp: () => false,
}));

vi.mock('@/queries/sql', () => ({
  createSession: vi.fn(),
  saveEvent: vi.fn(),
  saveSessionData: vi.fn(),
}));

const WEBSITE_ID = '99999999-0000-4000-8000-000000000000';
const OFFER_ID = '11111111-2222-7333-8444-555555555555';
const ORDER_ID = 'aaaaaaaa-bbbb-7ccc-8ddd-eeeeeeeeeeee';

// HMAC-SHA256 of each id with the secret below, first 32 hex characters
const OFFER_HASH = 'ece88c2568b9d01ed87a9b791f3d9db7';
const ORDER_HASH = '1a20a59275b7226eea7fcaf651efbeaf';

const parseRequestMock = vi.mocked(parseRequest);
const saveEventMock = vi.mocked(saveEvent);

const send = (type: string, payload: Record<string, unknown>) => {
  parseRequestMock.mockResolvedValue({
    body: { type, payload: { website: WEBSITE_ID, hostname: 'example.com', ...payload } },
    error: undefined,
  } as never);

  return POST(new Request('http://localhost/api/send', { method: 'POST' }));
};

beforeEach(() => {
  process.env.APP_SECRET = 'test-app-secret';
  process.env.URL_ID_HASH_SECRET = 'test-url-id-hash-secret';
  parseRequestMock.mockReset();
  saveEventMock.mockReset();
});

afterEach(() => {
  delete process.env.APP_SECRET;
  delete process.env.URL_ID_HASH_SECRET;
});

test('stores the ids of the page and of the referrer as hashes', async () => {
  const response = await send('event', {
    url: `/en-gb/checkout/offer/${OFFER_ID}?leadId=${OFFER_ID}&utm_source=newsletter`,
    referrer: `https://example.com/en-gb/checkout/${ORDER_ID}/pay?orderId=${ORDER_ID}`,
    title: 'Make an offer',
  });

  expect(response.status).toBe(200);
  expect(saveEventMock).toHaveBeenCalledTimes(1);
  expect(saveEventMock.mock.calls[0][0]).toMatchObject({
    websiteId: WEBSITE_ID,
    urlPath: `/en-gb/checkout/offer/${OFFER_HASH}`,
    urlQuery: `leadId=${OFFER_HASH}&utm_source=newsletter`,
    referrerPath: `/en-gb/checkout/${ORDER_HASH}/pay`,
    referrerQuery: `orderId=${ORDER_HASH}`,
    referrerDomain: 'example.com',
    utmSource: 'newsletter',
  });
  expect(JSON.stringify(saveEventMock.mock.calls[0][0])).not.toContain(OFFER_ID);
  expect(JSON.stringify(saveEventMock.mock.calls[0][0])).not.toContain(ORDER_ID);
});

test('stores the id of a measured page as a hash', async () => {
  const response = await send('performance', {
    url: `/en-gb/checkout/${ORDER_ID}/pay`,
    title: 'Pay',
    lcp: 1200,
  });

  expect(response.status).toBe(200);
  expect(saveEventMock).toHaveBeenCalledTimes(1);
  expect(saveEventMock.mock.calls[0][0]).toMatchObject({
    urlPath: `/en-gb/checkout/${ORDER_HASH}/pay`,
    lcp: 1200,
  });
});

test('stores a page without ids as it came', async () => {
  await send('event', { url: '/en-gb?utm_source=newsletter', referrer: 'https://www.google.com/' });

  expect(saveEventMock.mock.calls[0][0]).toMatchObject({
    urlPath: '/en-gb',
    urlQuery: 'utm_source=newsletter',
    referrerPath: '/',
    referrerDomain: 'google.com',
  });
});
