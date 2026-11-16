-- Funis — desempenho: funnels_overview_impl rodava a view de campanhas e o somatório de mídia uma vez por funil
-- (nested loop, 39 voltas, ~3 s). Com os CTEs materializados cada um roda uma só vez.
create or replace function public.funnels_overview_impl(p_workspace_id uuid)
returns table (
  funnel_id uuid, code text, product text, kind text, number integer, name text, city text, status text,
  campaigns bigint, auto_links bigint, manual_links bigint, spend numeric, first_day date, last_day date
)
language sql stable security definer set search_path = public as $$
  with links as materialized (
    select v.funnel_id, v.campaign_id, v.link_source from public.meta_campaign_funnel_v v
    where v.workspace_id = p_workspace_id and v.funnel_id is not null
  ),
  sp as materialized (
    select i.campaign_id, sum(i.spend) as spend, min(i.date) as first_day, max(i.date) as last_day
    from public.meta_ad_insights_daily i
    where i.workspace_id = p_workspace_id and i.spend > 0
    group by i.campaign_id
  )
  select f.id, f.code, f.product, f.kind, f.number, f.name, f.city, f.status,
         count(l.campaign_id),
         count(l.campaign_id) filter (where l.link_source = 'auto'),
         count(l.campaign_id) filter (where l.link_source = 'manual'),
         coalesce(sum(sp.spend), 0), min(sp.first_day), max(sp.last_day)
  from public.funnels f
  left join links l on l.funnel_id = f.id
  left join sp on sp.campaign_id = l.campaign_id
  where f.workspace_id = p_workspace_id
  group by f.id
  order by f.product, f.kind, f.number nulls first, f.code;
$$;
revoke all on function public.funnels_overview_impl(uuid) from public, anon, authenticated;
