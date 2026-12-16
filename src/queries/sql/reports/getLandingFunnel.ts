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
  -- Materialize each input once. Joining by website before filtering the events
  -- caused repeated index scans over the same date range for each property group.
  with funnel_events as materialized (
    select e.event_id, e.website_id, e.created_at, e.event_name
    from website_event e
    where e.created_at >= {{lookback}}
      and e.created_at < {{endDate}}
      and e.event_type = {{eventType}}
      -- Keep this list in sync with website_event_landing_funnel_idx.
      and e.event_name in ('landing-view', 'buy-box-submit', 'domain-appraisal-box-submit',
        'contact-completed', 'billing-completed', 'payment-attempted', 'payment-failed',
        'payment-succeeded', 'lead-confirmed')
  ), properties as materialized (
    select d.website_event_id, d.website_id,
      max(d.string_value) filter (where d.data_key = 'journey') as journey,
      max(d.string_value) filter (where d.data_key = 'theme') as theme,
      max(d.string_value) filter (where d.data_key = 'locale') as locale,
      max(d.string_value) filter (where d.data_key = 'method') as method
    from event_data d
    where d.created_at >= {{lookback}}
      and d.created_at < {{endDate}}
      and d.data_key in ('journey', 'theme', 'locale', 'method')
    group by d.website_id, d.website_event_id
    having bool_or(d.data_key = 'journey' and d.string_value is not null)
  ), ranked as (
    select e.website_id, p.journey, e.created_at, e.event_name, p.method,
      row_number() over journey_order as rn,
      first_value(case when e.event_name = 'landing-view' and p.journey ~ '^j[0-9a-f]{32}$'
        then e.created_at end) over journey_order as entry_at,
      first_value(p.theme) over journey_order as theme,
      first_value(p.locale) over journey_order as locale
    from properties p
    join funnel_events e on e.event_id = p.website_event_id and e.website_id = p.website_id
    join website w on w.website_id = e.website_id and w.deleted_at is null
    where w.reset_at is null or e.created_at >= w.reset_at
    -- Rank views before steps so every row inherits the earliest view, even
    -- when a stray checkout event precedes it. Apply the report bounds later.
    window journey_order as (
      partition by e.website_id, p.journey
      order by (e.event_name = 'landing-view') desc, e.created_at, e.event_id
      rows between unbounded preceding and current row
    )
  ), cohort as materialized (
    select website_id, journey, theme, locale, event_name, method, created_at, rn
    from ranked
    where entry_at >= {{startDate}}
      and theme in ('modern','original','minimal') and locale ~ '^[a-z]{2}-[a-z]{2}$'
      and created_at >= entry_at and created_at < entry_at + interval '24 hours'
      and (rn = 1 or event_name <> 'landing-view')
  ), methods(method) as (
    values ('buy-now'), ('rent'), ('lease-to-own'), ('make-offer'), ('information-request'), ('appraisal')
  ), paths as (
    select e.website_id, e.journey, e.theme, e.locale, e.method,
      string_agg(step.code, '' order by e.created_at, step.position) as path
    from cohort e
    join methods m on m.method = e.method
    join (values
        ('buy-box-submit', 'S', 1), ('domain-appraisal-box-submit', 'S', 1),
        ('contact-completed', 'C', 2), ('billing-completed', 'B', 3),
        ('payment-attempted', 'A', 4), ('payment-failed', 'F', 5),
        ('payment-succeeded', 'P', 6), ('lead-confirmed', 'L', 6)
    ) step(name, code, position) on step.name = e.event_name
    where e.rn > 1
    group by e.website_id, e.journey, e.theme, e.locale, e.method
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
    select theme, locale, count(*)::int as visits from cohort where rn = 1 group by theme, locale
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
