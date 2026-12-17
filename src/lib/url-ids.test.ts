import { afterEach, beforeEach, expect, test } from 'vitest';
import { hashUrlIds } from './url-ids';

const OFFER_ID = '11111111-2222-7333-8444-555555555555';
const ORDER_ID = 'aaaaaaaa-bbbb-7ccc-8ddd-eeeeeeeeeeee';

// HMAC-SHA256 of each id with the secret below, first 32 hex characters. The
// query that hashes the stored history has to give these same values.
const OFFER_HASH = 'ece88c2568b9d01ed87a9b791f3d9db7';
const ORDER_HASH = '1a20a59275b7226eea7fcaf651efbeaf';

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

beforeEach(() => {
  process.env.URL_ID_HASH_SECRET = 'test-url-id-hash-secret';
});

afterEach(() => {
  delete process.env.URL_ID_HASH_SECRET;
  delete process.env.APP_SECRET;
});

test('replaces every id of a URL with its hash', () => {
  expect(
    hashUrlIds(`/en-gb/checkout/offer/${OFFER_ID}?leadId=${OFFER_ID}&orderId=${ORDER_ID}#pay`),
  ).toBe(`/en-gb/checkout/offer/${OFFER_HASH}?leadId=${OFFER_HASH}&orderId=${ORDER_HASH}#pay`);
});

test('hashes absolute URLs too', () => {
  expect(hashUrlIds(`https://example.com/checkout/${ORDER_ID}/pay`)).toBe(
    `https://example.com/checkout/${ORDER_HASH}/pay`,
  );
});

test('gives an id the same hash however it is written', () => {
  expect(hashUrlIds(`/checkout/offer/${OFFER_ID.toUpperCase()}`)).toBe(
    `/checkout/offer/${OFFER_HASH}`,
  );
});

test('leaves a URL without ids as it is', () => {
  expect(hashUrlIds('/en-gb/checkout/offer?utm_source=newsletter')).toBe(
    '/en-gb/checkout/offer?utm_source=newsletter',
  );
});

test('leaves an already hashed URL as it is', () => {
  const hashed = hashUrlIds(`/checkout/offer/${OFFER_ID}`);

  expect(hashUrlIds(hashed)).toBe(hashed);
});

test('passes empty values through', () => {
  expect(hashUrlIds(undefined)).toBeUndefined();
  expect(hashUrlIds(null)).toBeNull();
  expect(hashUrlIds('')).toBe('');
});

test('still hashes ids when no secret of its own is set', () => {
  delete process.env.URL_ID_HASH_SECRET;
  process.env.APP_SECRET = 'test-app-secret';

  const hashed = hashUrlIds(`/checkout/offer/${OFFER_ID}`);

  expect(hashed).not.toMatch(UUID_RE);
  expect(hashed).toMatch(/^\/checkout\/offer\/[0-9a-f]{32}$/);
  expect(hashed).not.toBe(`/checkout/offer/${OFFER_HASH}`);
});
