-- Funis — página do DP100K: mídia, ingressos (Hubla/TMB pela UTM), ascensão (vaga do IPM e mentoria com origem
-- DP100K, contratos ganhos na HubSpot) por mês. security definer + checagem de membro (mesmo padrão das RPCs
-- meta_ads_*), porque a RLS de meta_ad_insights_daily estoura o statement_timeout no role authenticated.

create or replace function public.dp100k_overview(p_workspace_id uuid, p_from date, p_to date)
returns table (
  month date, spend numeric, impressions numeric, link_clicks numeric, leads numeric,
  orders bigint, revenue numeric,
  vaga_orders bigint, vaga_revenue numeric, ment_orders bigint, ment_revenue numeric
)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_workspace_member(p_workspace_id) then raise exception 'forbidden'; end if;
  return query
  with cm as materialized (
    select v.campaign_id
    from public.meta_campaign_funnel_v v
    join public.funnels f on f.id = v.funnel_id
    where v.workspace_id = p_workspace_id and f.product = 'DP100K'
  ), sp as (
    select date_trunc('month', i.date)::date as m,
           sum(i.spend) as spend, sum(i.impressions) as impressions, sum(i.link_clicks) as link_clicks, sum(i.leads) as leads
    from public.meta_ad_insights_daily i join cm on cm.campaign_id = i.campaign_id
    where i.workspace_id = p_workspace_id and i.date between p_from and p_to and i.spend > 0
    group by 1
  ), sl as (
    select date_trunc('month', s.sold_day)::date as m, count(*) as orders, sum(s.value) as revenue
    from public.funnel_sales_v s
    join public.funnels f on f.id = s.funnel_id
    where s.workspace_id = p_workspace_id and f.product = 'DP100K' and s.sold_day between p_from and p_to
    group by 1
  ), ct as (
    select date_trunc('month', c.day)::date as m,
           count(*) filter (where c.kind = 'vaga_ipm') as vaga_orders,
           coalesce(sum(c.amount) filter (where c.kind = 'vaga_ipm'), 0) as vaga_revenue,
           count(*) filter (where c.kind = 'mentoria') as ment_orders,
           coalesce(sum(c.amount) filter (where c.kind = 'mentoria'), 0) as ment_revenue
    from public.funnel_contracts_v c
    where c.workspace_id = p_workspace_id and c.product = 'DP100K' and c.role = 'ascensao' and c.day between p_from and p_to
    group by 1
  ), keys as (select m from sp union select m from sl union select m from ct)
  select k.m, coalesce(sp.spend, 0), coalesce(sp.impressions, 0), coalesce(sp.link_clicks, 0), coalesce(sp.leads, 0),
         coalesce(sl.orders, 0), coalesce(sl.revenue, 0),
         coalesce(ct.vaga_orders, 0), coalesce(ct.vaga_revenue, 0), coalesce(ct.ment_orders, 0), coalesce(ct.ment_revenue, 0)
  from keys k
  left join sp on sp.m = k.m left join sl on sl.m = k.m left join ct on ct.m = k.m
  order by 1;
end $$;
grant execute on function public.dp100k_overview(uuid, date, date) to authenticated;
