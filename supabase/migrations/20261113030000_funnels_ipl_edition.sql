-- Funis — Fase 4 (IPL): dados de uma edição por cidade.
--
-- Uma edição do IPL tem um funil de captação (Le) e um de venda do ingresso (Fp), ligados pela cidade
-- (funnels.city). Mídia: campanhas vinculadas ao Le (antecipação × captação) e ao Fp (venda direta).
-- Vendas: Hubla, produto "Imersão Palestrante Lucrativo - Cidade (UF)", status Paga, dia de São Paulo.
-- Frente de venda (pela oferta e pelo UTM):
--   upgrade   — oferta de upgrade/complemento VIP (entra na receita, não soma cadeira)
--   meteorico — oferta do Meteórico
--   anuncios  — venda direta por anúncio: UTM do funil Fp da cidade
--   disparo   — oferta de disparo
--   outros    — bio, vendedores, sem UTM

create or replace function public.ipl_city_code(p_product_name text)
returns text language sql immutable parallel safe as $$
  select case
    when p_product_name !~* 'palestrante lucrativo' then null
    when p_product_name ~* 'campinas' then 'CAMPINAS'
    when p_product_name ~* 'belo horizonte' then 'BH'
    when p_product_name ~* 'cuiab' then 'MT'
    when p_product_name ~* 'florian' then 'FL'
    when p_product_name ~* 'rio de janeiro' then 'RJ'
    when p_product_name ~* 's[ãa]o paulo' then 'SP'
    when p_product_name ~* 'curitiba' then 'PR'
    when p_product_name ~* 'fortaleza' then 'CE'
    when p_product_name ~* 'porto alegre' then 'RS'
    when p_product_name ~* 'goi[âa]nia' then 'GO'
  end;
$$;

create or replace function public.ipl_sale_front(p_offer text, p_utm_code text, p_fp_code text)
returns text language sql immutable parallel safe as $$
  select case
    when p_offer ~* 'upgrade|complemento vip' then 'upgrade'
    when p_offer ~* 'mete' then 'meteorico'
    when p_utm_code is not null and upper(p_utm_code) = upper(p_fp_code) then 'anuncios'
    when p_offer ~* 'disparo' then 'disparo'
    else 'outros'
  end;
$$;

create or replace function public.ipl_edition(p_workspace_id uuid, p_city text)
returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare
  v_fp public.funnels;
  v_le public.funnels;
  v_media jsonb;
  v_front jsonb;
  v_daily jsonb;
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

  return jsonb_build_object(
    'fp', jsonb_build_object('id', v_fp.id, 'code', v_fp.code, 'name', v_fp.name, 'goals', v_fp.goals),
    'le', case when v_le.id is null then null else jsonb_build_object('id', v_le.id, 'code', v_le.code) end,
    'media', v_media, 'fronts', v_front, 'daily', v_daily
  );
end $$;

-- Metas e premissas da edição (guardadas em funnels.goals do funil Fp): só owner/admin editam (RLS de funnels).
create or replace function public.funnel_set_goals(p_funnel_id uuid, p_goals jsonb)
returns void
language sql security invoker set search_path = public as $$
  update public.funnels set goals = coalesce(goals, '{}'::jsonb) || p_goals, updated_at = now() where id = p_funnel_id;
$$;

grant execute on function public.ipl_edition(uuid, text), public.funnel_set_goals(uuid, jsonb) to authenticated;
