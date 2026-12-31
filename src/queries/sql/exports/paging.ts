import { z } from 'zod';

const FIRST = '00000000-0000-0000-0000-000000000000';

// Pages continue after the last website id instead of at an offset, so a page
// costs the same at the end of a long list, and a website that is added or
// deleted in between never shifts the others.
export const exportPagingParams = {
  after: z.uuid().default(FIRST),
  limit: z.coerce.number().int().min(1).max(50000).default(10000),
};

export function toExportPage<T extends { websiteId: string }>(data: T[], limit: number) {
  return { data, next: data.length < limit ? null : data[data.length - 1].websiteId };
}
