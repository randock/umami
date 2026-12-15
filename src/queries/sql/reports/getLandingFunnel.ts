import { EVENT_TYPE } from '@/lib/constants';
import prisma from '@/lib/prisma';

export interface LandingFunnelSegment {
  theme: string;
  locale: string;
  method: string;
  visits: number;
  submitted: number;
  contacts: number;
  billing: number;
  attempted: number;
  failed: number;
  completed: number;
}

// A site per domain makes polling individual website reports impractical.
// Identify can change both session_id and visit_id halfway through a purchase.
// The short-lived journey property is scoped by website and never returned.
export const landingFunnelSql = `
  with events as materialized (
    select e.website_id, e.event_id, e.created_at, e.event_name,
      max(d.string_value) filter (where d.data_key = 'journey') as journey,
      max(d.string_value) filter (where d.data_key = 'theme') as theme,
      max(d.string_value) filter (where d.data_key = 'locale') as locale,
      max(d.string_value) filter (where d.data_key = 'method') as method
    from website_event e
    join website w on w.website_id = e.website_id and w.deleted_at is null
    join event_data d on d.website_event_id = e.event_id and d.website_id = e.website_id
    where e.created_at >= {{lookback}} and e.created_at < {{endDate}}
      and d.created_at >= {{lookback}} and d.created_at < {{endDate}}
      and (w.reset_at is null or e.created_at >= w.reset_at)
      and e.event_type = {{eventType}}
      and e.event_name in ('landing-view', 'buy-box-submit', 'domain-appraisal-box-submit',
        'contact-completed', 'billing-completed', 'payment-attempted', 'payment-failed',
        'payment-succeeded', 'lead-confirmed')
      and (d.data_key = 'journey' or
        (e.event_name = 'landing-view' and d.data_key in ('theme','locale')) or
        (e.event_name <> 'landing-view' and d.data_key = 'method'))
    group by e.event_id, e.website_id, e.created_at, e.event_name
  ), first_views as (
    select distinct on (website_id, journey) website_id, journey, created_at, theme, locale
    from events
    where event_name = 'landing-view' and journey ~ '^j[0-9a-f]{32}$'
    order by website_id, journey, created_at, event_id
  ), entries as (
    select * from first_views where created_at >= {{startDate}}
      and theme in ('modern','original','minimal') and locale ~ '^[a-z]{2}-[a-z]{2}$'
  ), methods(method) as (
    values ('buy-now'), ('rent'), ('lease-to-own'), ('make-offer'), ('information-request'), ('appraisal')
  ), paths as (
    select v.website_id, v.journey, v.theme, v.locale, e.method,
      string_agg(step.code, '' order by e.created_at, step.position) as path
    from entries v
    join events e using (website_id, journey)
    join methods m on m.method = e.method
    join (values
        ('buy-box-submit', 'S', 1), ('domain-appraisal-box-submit', 'S', 1),
        ('contact-completed', 'C', 2), ('billing-completed', 'B', 3),
        ('payment-attempted', 'A', 4), ('payment-failed', 'F', 5),
        ('payment-succeeded', 'P', 6), ('lead-confirmed', 'L', 6)
    ) step(name, code, position) on step.name = e.event_name
    where e.created_at >= v.created_at and e.created_at < v.created_at + interval '24 hours'
    group by v.website_id, v.journey, v.theme, v.locale, e.method
  ), reached as (
    select website_id, journey, theme, locale, method,
      path like '%S%C%' as contact,
      path like '%S%C%B%' as billing,
      path like '%S%C%B%A%' as attempted,
      path like '%S%C%B%A%F%' as failed,
      case when method in ('make-offer','information-request') then path like '%S%C%L%'
           else path like '%S%C%B%A%P%' end as completed
    from paths where path like '%S%'
  ), results as (
    select theme, locale, method, contact, billing, attempted, failed, completed from reached
    union all
    -- A visit can try two methods. Count it once for all purchases, and only
    -- combine paths after requiring each step to belong to the same method.
    select theme, locale, 'purchases', bool_or(contact), bool_or(billing),
      bool_or(attempted), bool_or(failed), bool_or(completed)
    from reached where method in ('buy-now','rent','lease-to-own')
    group by website_id, journey, theme, locale
  ), totals as (
    select theme, locale, count(*)::int as visits from entries group by theme, locale
  )
  select t.theme, t.locale, m.method, t.visits,
    count(r.method)::int as submitted, count(*) filter (where r.contact)::int as contacts,
    count(*) filter (where r.billing)::int as billing,
    count(*) filter (where r.attempted)::int as attempted,
    count(*) filter (where r.failed)::int as failed,
    count(*) filter (where r.completed)::int as completed
  from totals t cross join (select method from methods union all select 'purchases') m
  left join results r on r.theme = t.theme and r.locale = t.locale and r.method = m.method
  group by t.theme, t.locale, m.method, t.visits
  order by t.theme, t.locale, m.method
`;

export async function getLandingFunnel(days: number) {
  const endDate = new Date();
  const day = 86_400_000;
  const startDate = new Date(endDate.getTime() - days * day);
  // A journey expires after 24 hours. Include that much history to avoid
  // treating a reload of an older landing as a fresh entry.
  const segments: LandingFunnelSegment[] = await prisma.rawQuery(
    landingFunnelSql,
    {
      startDate,
      endDate,
      lookback: new Date(startDate.getTime() - day),
      eventType: EVENT_TYPE.customEvent,
    },
    'getLandingFunnel',
  );
  return { startAt: startDate.toISOString(), endAt: endDate.toISOString(), segments };
}
