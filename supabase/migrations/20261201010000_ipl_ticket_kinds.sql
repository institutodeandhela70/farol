-- IPL: detalhamento das faturas por tipo de ingresso (individual, 2 cadeiras, segunda cadeira, VIP), pelo nome da oferta na Hubla.
create or replace function public.ipl_ticket_kind(p_offer text)
returns text language sql immutable parallel safe as $$
  select case
    when p_offer ~* 'upgrade|vip|complemento' then 'vip'
    when p_offer ~* 'segunda cadeira' then 'segunda_cadeira'
    when p_offer ~* '2 cadeiras' then 'duas_cadeiras'
    else 'individual'
  end;
$$;

CREATE OR REPLACE FUNCTION public.ipl_edition_impl(p_workspace_id uuid, p_city text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_fp public.funnels;
  v_le public.funnels;
  v_media jsonb;
  v_front jsonb;
  v_daily jsonb;
  v_tickets jsonb;
begin
  select * into v_fp from public.funnels where workspace_id = p_workspace_id and product = 'IPL' and kind = 'Fp' and city = p_city limit 1;
  select * into v_le from public.funnels where workspace_id = p_workspace_id and product = 'IPL' and kind = 'Le' and city = p_city limit 1;
  if v_fp.id is null then return null; end if;

  select coalesce(jsonb_object_agg(stage, to_jsonb(m) - 'stage'), '{}'::jsonb) into v_media
  from (
    select case
             when v.funnel_id = v_fp.id then 'venda_direta'
             when v.name ~* 'antecipa' then 'antecipacao'
             else 'captacao'
           end as stage,
           sum(i.spend) as spend, sum(i.impressions) as impressions, sum(i.reach) as reach,
           sum(i.link_clicks) as link_clicks, sum(i.landing_page_views) as lpv,
           sum(i.leads) as leads, sum(i.initiate_checkouts) as initiate_checkouts,
           min(i.date) filter (where i.spend > 0) as first_day, max(i.date) filter (where i.spend > 0) as last_day
    from public.meta_ad_insights_daily i
    join public.meta_campaign_funnel_v v on v.workspace_id = i.workspace_id and v.campaign_id = i.campaign_id
    where i.workspace_id = p_workspace_id and v.funnel_id in (v_fp.id, v_le.id)
    group by 1
  ) m;

  with s as (
    select h.paid_at, (h.paid_at at time zone 'America/Sao_Paulo')::date as day, h.total_value, coalesce(h.items_count, 1) as qty,
           public.ipl_sale_front(h.offer_name, public.funnel_code_of(h.utm_campaign), v_fp.code) as front
    from public.hubla_sales h
    where h.workspace_id = p_workspace_id and h.status = 'Paga' and public.ipl_city_code(h.product_name) = p_city
  )
  select
    coalesce((select jsonb_agg(jsonb_build_object('front', front, 'orders', orders, 'chairs', chairs, 'revenue', revenue, 'first_day', first_day) order by front)
              from (select front, count(*) as orders, case when front = 'upgrade' then 0 else sum(qty) end as chairs,
                           sum(total_value) as revenue, min(day) as first_day from s group by front) f), '[]'::jsonb),
    coalesce((select jsonb_agg(jsonb_build_object('day', day, 'chairs', chairs) order by day)
              from (select day, sum(qty) as chairs from s where front <> 'upgrade' group by day) d), '[]'::jsonb)
  into v_front, v_daily;

  -- Detalhamento das faturas pagas por tipo de ingresso (pelo nome da oferta na Hubla).
  with t as (
    select public.ipl_ticket_kind(h.offer_name) as kind, h.offer_name, h.total_value, coalesce(h.items_count, 1) as qty,
           (h.paid_at at time zone 'America/Sao_Paulo')::date as day
    from public.hubla_sales h
    where h.workspace_id = p_workspace_id and h.status = 'Paga' and public.ipl_city_code(h.product_name) = p_city
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'kind', k.kind, 'orders', k.orders, 'chairs', k.chairs, 'revenue', k.revenue, 'first_day', k.first_day, 'offers', k.offers
         ) order by k.kind), '[]'::jsonb)
  into v_tickets
  from (
    select t.kind, count(*) as orders,
           case t.kind when 'vip' then 0 when 'duas_cadeiras' then count(*) * 2 else sum(t.qty) end as chairs,
           sum(t.total_value) as revenue, min(t.day) as first_day,
           (select jsonb_agg(jsonb_build_object('offer', o.offer_name, 'orders', o.n, 'revenue', o.r) order by o.n desc)
              from (select t2.offer_name, count(*) as n, sum(t2.total_value) as r from t t2 where t2.kind = t.kind group by t2.offer_name) o) as offers
    from t group by t.kind
  ) k;

  return jsonb_build_object(
    'fp', jsonb_build_object('id', v_fp.id, 'code', v_fp.code, 'name', v_fp.name, 'goals', v_fp.goals),
    'le', case when v_le.id is null then null else jsonb_build_object('id', v_le.id, 'code', v_le.code) end,
    'media', v_media, 'fronts', v_front, 'daily', v_daily, 'tickets', v_tickets
  );
end $function$;

revoke all on function public.ipl_edition_impl(uuid, text) from public, anon, authenticated;
