import crypto from 'node:crypto';
import { secret } from '@/lib/crypto';

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

// Shorter than the UUID it replaces, so a hashed URL never outgrows its column,
// and not UUID shaped, so a value that is already hashed is left as it is.
const HASH_LENGTH = 32;

function hashKey() {
  return process.env.URL_ID_HASH_SECRET || secret();
}

function hashId(id: string) {
  return crypto
    .createHmac('sha256', hashKey())
    .update(id.toLowerCase())
    .digest('hex')
    .slice(0, HASH_LENGTH);
}

/**
 * The tracked sites put record ids in their URLs (an offer, an order), and
 * whoever can read the analytics of a site reads its URLs. Each id is stored as
 * a keyed hash instead: the same id always gives the same value, so a record
 * can still be followed from page to page, and the id cannot be read back.
 */
export function hashUrlIds<T extends string | undefined | null>(value: T): T {
  if (!value) {
    return value;
  }

  return value.replace(UUID_RE, hashId) as T;
}
