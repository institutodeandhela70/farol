-- Funis — Fase 2: vendas (Hubla, TMB) e negócios (HubSpot) ligados ao funil pelo utm_campaign.
--
-- O nome da campanha viaja como utm_campaign; o primeiro colchete (funnel_code_of) é o código do funil.
-- Venda sem UTM no padrão cai em "sem funil" (funnel_id null) e continua visível: a tela mostra
-- a fatia da receita sem atribuição como indicador de qualidade.
--
-- Regras de "venda paga": Hubla status 'Paga' em paid_at (valor total_value) · TMB status 'Efetivado'
-- em data_efetivado (valor total do pedido, valor_total). Receita aqui é valor de fatura/pedido, não caixa.

create or replace view public.funnel_sales_v with (security_invoker = true) as
select
  s.workspace_id,
  'hubla'::text as source,
  s.invoice_id as sale_ref,
  s.paid_at as sold_at,
  (s.paid_at at time zone 'America/Sao_Paulo')::date as sold_day,
  s.product_name,
  s.total_value as value,
  s.utm_campaign,
  s.utm_medium,
  s.utm_content,
  public.funnel_code_of(s.utm_campaign) as funnel_code,
  f.id as funnel_id
from public.hubla_sales s
left join public.funnels f on f.workspace_id = s.workspace_id and upper(f.code) = public.funnel_code_of(s.utm_campaign)
where s.status = 'Paga' and s.paid_at is not null
union all
select
  t.workspace_id,
  'tmb',
  t.pedido_id::text,
  t.data_efetivado,
  (t.data_efetivado at time zone 'America/Sao_Paulo')::date,
  t.product_name,
  t.valor_total,
  coalesce(nullif(t.utm_campaign, ''), nullif(t.utm_last_campaign, '')),
  t.utm_medium,
  coalesce(nullif(t.utm_content, ''), nullif(t.utm_last_content, '')),
  public.funnel_code_of(coalesce(nullif(t.utm_campaign, ''), nullif(t.utm_last_campaign, ''))),
  f.id
from public.tmb_sales t
left join public.funnels f on f.workspace_id = t.workspace_id
  and upper(f.code) = public.funnel_code_of(coalesce(nullif(t.utm_campaign, ''), nullif(t.utm_last_campaign, '')))
where t.status = 'Efetivado' and t.data_efetivado is not null;

-- Negócios ganhos da HubSpot com funil: UTM da Hubla (hbl_utm_campaign) ou, na falta, o código
-- citado na propriedade "campanha" do negócio.
create or replace view public.funnel_deals_v with (security_invoker = true) as
select
  d.workspace_id,
  d.hubspot_id,
  d.dealname,
  d.pipeline,
  d.amount,
  d.closedate,
  d.is_closed_won,
  x.code as funnel_code,
  f.id as funnel_id
from public.hubspot_deals d
cross join lateral (
  select coalesce(
    public.funnel_code_of(d.raw_properties ->> 'hbl_utm_campaign'),
    upper((regexp_match(coalesce(d.raw_properties ->> 'campanha', ''), '([A-Za-z0-9]+-(?:Fp|Le)[0-9]+)', 'i'))[1])
  ) as code
) x
left join public.funnels f on f.workspace_id = d.workspace_id and upper(f.code) = x.code;

-- Resultado por funil no período (dia de São Paulo). funnel_id null = sem funil.
-- Investimento: Meta (sem imposto) por campanha vinculada ao funil; vendas pagas Hubla+TMB; negócios ganhos HubSpot.
create or replace function public.funnels_results(p_workspace_id uuid, p_from date, p_to date)
returns table (
  funnel_id uuid, code text, spend numeric, orders bigint, revenue numeric, deals_won bigint, deals_value numeric
)
language sql stable security invoker set search_path = public as $$
  with sp as (
    select v.funnel_id, sum(i.spend) as spend
    from public.meta_ad_insights_daily i
    join public.meta_campaign_funnel_v v on v.workspace_id = i.workspace_id and v.campaign_id = i.campaign_id
    where i.workspace_id = p_workspace_id and i.date between p_from and p_to
    group by v.funnel_id
  ),
  sl as (
    select s.funnel_id, count(*) as orders, sum(s.value) as revenue
    from public.funnel_sales_v s
    where s.workspace_id = p_workspace_id and s.sold_day between p_from and p_to
    group by s.funnel_id
  ),
  dl as (
    select d.funnel_id, count(*) as won, sum(d.amount) as val
    from public.funnel_deals_v d
    where d.workspace_id = p_workspace_id and d.is_closed_won
      and (d.closedate at time zone 'America/Sao_Paulo')::date between p_from and p_to
    group by d.funnel_id
  ),
  ids as (select funnel_id from sp union select funnel_id from sl union select funnel_id from dl)
  select ids.funnel_id, f.code,
         coalesce(sp.spend, 0), coalesce(sl.orders, 0), coalesce(sl.revenue, 0),
         coalesce(dl.won, 0), coalesce(dl.val, 0)
  from ids
  left join public.funnels f on f.id = ids.funnel_id
  left join sp on sp.funnel_id is not distinct from ids.funnel_id
  left join sl on sl.funnel_id is not distinct from ids.funnel_id
  left join dl on dl.funnel_id is not distinct from ids.funnel_id
  order by coalesce(sl.revenue, 0) desc;
$$;

grant execute on function public.funnels_results(uuid, date, date) to authenticated;
