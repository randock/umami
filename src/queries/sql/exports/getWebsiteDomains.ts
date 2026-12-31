import prisma from '@/lib/prisma';

export interface WebsiteDomain {
  websiteId: string;
  domain: string;
  createdAt: Date;
}

export const websiteDomainsSql = `
  select
    website_id as "websiteId",
    domain,
    created_at as "createdAt"
  from website
  where website_id > {{after::uuid}}
    and deleted_at is null
    and domain is not null
  order by website_id
  limit {{limit::int}}
`;

export async function getWebsiteDomains(after: string, limit: number): Promise<WebsiteDomain[]> {
  return prisma.rawQuery(websiteDomainsSql, { after, limit }, 'getWebsiteDomains');
}
