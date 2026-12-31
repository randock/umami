import { EVENT_TYPE } from '@/lib/constants';
import prisma from '@/lib/prisma';

export interface DailyPageviews {
  websiteId: string;
  domain: string;
  pageviews: number;
}

// Counts what getDomainPageviews counts, for one day instead of the last 30.
// The event type is part of the text rather than a parameter: only then can
// every plan use the partial index of migration 23, which holds all this needs.
export const dailyPageviewsSql = `
  with counted as (
    select website_id, count(*)::int as pageviews
    from website_event
    where created_at >= {{startDate}}
      and created_at < {{endDate}}
      and event_type = ${EVENT_TYPE.pageView}
      and website_id > {{after::uuid}}
    group by website_id
  )
  select
    website.website_id as "websiteId",
    website.domain,
    counted.pageviews
  from counted
    inner join website on website.website_id = counted.website_id
  where website.deleted_at is null
    and website.domain is not null
  order by website.website_id
  limit {{limit::int}}
`;

export async function getDailyPageviews(
  startDate: Date,
  endDate: Date,
  after: string,
  limit: number,
): Promise<DailyPageviews[]> {
  return prisma.rawQuery(
    dailyPageviewsSql,
    { startDate, endDate, after, limit },
    'getDailyPageviews',
  );
}
