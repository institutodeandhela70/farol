-- Funis — Fase 5: ascensão (vaga do IPM e mentoria Imperium vendidas depois do ingresso) atribuída ao funil.
--
-- Base: contratos ganhos na HubSpot (pipeline de Contratos, produto em produto_de_interesse) — a regra de
-- Vendas de ticket alto já adotada no FAROL (data e valor do contrato; Hubla/TMB são pagamentos).
-- A entrada recebida vem da IULI pelo vínculo receita_links (negócio ↔ recebimentos).
--
-- Propriedades do negócio usadas:
--   campanha — EVENTO onde a venda aconteceu (IPL-Ep07 = evento do IPL edição 07; IPM-Ep03-T.21; MXP-Ep10)
--   funil    — origem do lead (DP100K, aplicacao_direta, NEP, Nova Era, Evento Online...)
-- Regras (coluna `rule`, para auditoria na tela):
--   mentoria no evento IPL-EpNN            → IPL, funil IPL-FpNN  ("evento IPL")
--   mentoria em evento MXP                 → MXP                  ("evento MXP")
--   mentoria em evento IPM, funil DP100K   → DP100K               ("origem DP100K")
--   mentoria em evento IPM, funil aplicacao_direta/NEP/Nova Era → IPM ("evento IPM"); outras origens ficam sem funil
--   mentoria sem evento na campanha        → sem funil            ("sem evento")  — só conta o vendido nos eventos
--   vaga do IPM: funil DP100K → ascensão do DP100K; aplicacao_direta/NEP/Nova Era → venda do IPM
--   renovações, testes e valor zero ficam de fora; sem regra → product null (aparece como "sem funil")

create or replace view public.funnel_contracts_v with (security_invoker = true) as
with base as (
  select d.workspace_id, d.hubspot_id, d.dealname, d.amount, d.closedate,
         (d.closedate at time zone 'America/Sao_Paulo')::date as day,
         d.produto_contratos as produto,
         nullif(btrim(d.raw_properties ->> 'funil'), '') as funil,
         nullif(btrim(d.raw_properties ->> 'campanha'), '') as campanha,
         case when d.produto_contratos ilike '%imperium%' then 'mentoria'
              when d.produto_contratos ilike 'imers_o palcos milion_rios' then 'vaga_ipm' end as kind
  from public.hubspot_deals d
  where d.is_closed_won and d.closedate is not null and coalesce(d.amount, 0) > 0
    and d.dealname !~* 'teste' and d.dealname !~* 'renov' and d.produto_contratos !~* 'renova'
), r as (
  select b.*,
    case
      when kind = 'mentoria' and campanha ~* '^IPL-Ep[0-9]+' then 'IPL'
      when kind = 'mentoria' and campanha ~* 'MXP' then 'MXP'
      when kind = 'mentoria' and campanha ~* 'IPM' then case when funil = 'DP100K' then 'DP100K' when funil in ('aplicacao_direta', 'NEP', 'Nova Era') then 'IPM' end
      when kind = 'vaga_ipm' and funil = 'DP100K' then 'DP100K'
      when kind = 'vaga_ipm' and funil in ('aplicacao_direta', 'NEP', 'Nova Era') then 'IPM'
    end as product,
    case when kind = 'vaga_ipm' and funil in ('aplicacao_direta', 'NEP', 'Nova Era') then 'venda' else 'ascensao' end as role,
    case
      when kind = 'mentoria' and campanha ~* '^IPL-Ep[0-9]+' then 'IPL-Fp' || lpad((regexp_match(campanha, '^IPL-Ep([0-9]+)', 'i'))[1], 2, '0')
    end as funnel_code,
    case
      when kind = 'mentoria' and campanha ~* '^IPL-Ep[0-9]+' then 'evento IPL'
      when kind = 'mentoria' and campanha ~* 'MXP' then 'evento MXP'
      when kind = 'mentoria' and campanha ~* 'IPM' then case when funil = 'DP100K' then 'origem DP100K' when funil in ('aplicacao_direta', 'NEP', 'Nova Era') then 'evento IPM' else 'outra origem' end
      when kind = 'mentoria' and campanha is null then 'sem evento'
      when kind = 'vaga_ipm' and funil is not null then 'origem do negócio'
    end as rule
  from base b where kind is not null
)
select r.workspace_id, r.hubspot_id, r.dealname, r.kind, r.produto, r.funil, r.campanha, r.closedate, r.day, r.amount,
       r.product, r.role, r.funnel_code, f.id as funnel_id, r.rule,
       coalesce(p.paid, 0) as paid_in
from r
left join public.funnels f on f.workspace_id = r.workspace_id and upper(f.code) = upper(r.funnel_code)
left join lateral (
  select sum(c.valor_pago) as paid
  from public.receita_links l
  join public.iuli_receivables c on c.integration_id = l.integration_id and c.iuli_id = l.iuli_id and c.removed_at is null
  where l.workspace_id = r.workspace_id and l.hubspot_id = r.hubspot_id
) p on true;

-- Resumo por mês e produto, agora com ascensão e a venda de vagas do IPM contratadas na HubSpot.
drop function if exists public.funnels_summary(uuid, date, date);
create or replace function public.funnels_summary(p_workspace_id uuid, p_from date, p_to date)
returns table (month date, product text, spend numeric, orders bigint, revenue numeric, asc_orders bigint, asc_revenue numeric)
language sql stable security invoker set search_path = public as $$
  with cm as materialized (
    select v.campaign_id, f.product
    from public.meta_campaign_funnel_v v
    left join public.funnels f on f.id = v.funnel_id
    where v.workspace_id = p_workspace_id
  ),
  sp as (
    select date_trunc('month', i.date)::date as month, cm.product, sum(i.spend) as spend
    from public.meta_ad_insights_daily i
    left join cm on cm.campaign_id = i.campaign_id
    where i.workspace_id = p_workspace_id and i.date between p_from and p_to and i.spend > 0
    group by 1, 2
  ),
  sl as (
    select date_trunc('month', s.sold_day)::date as month, f.product, count(*) as orders, sum(s.value) as revenue
    from public.funnel_sales_v s
    left join public.funnels f on f.id = s.funnel_id
    where s.workspace_id = p_workspace_id and s.sold_day between p_from and p_to
    group by 1, 2
  ),
  ct as (
    select date_trunc('month', c.day)::date as month, c.product,
           count(*) filter (where c.role = 'venda') as orders, coalesce(sum(c.amount) filter (where c.role = 'venda'), 0) as revenue,
           count(*) filter (where c.role = 'ascensao') as asc_orders, coalesce(sum(c.amount) filter (where c.role = 'ascensao'), 0) as asc_revenue
    from public.funnel_contracts_v c
    where c.workspace_id = p_workspace_id and c.day between p_from and p_to
    group by 1, 2
  ),
  keys as (select month, product from sp union select month, product from sl union select month, product from ct)
  select k.month, k.product,
         coalesce(sp.spend, 0),
         coalesce(sl.orders, 0) + coalesce(ct.orders, 0),
         coalesce(sl.revenue, 0) + coalesce(ct.revenue, 0),
         coalesce(ct.asc_orders, 0), coalesce(ct.asc_revenue, 0)
  from keys k
  left join sp on sp.month = k.month and sp.product is not distinct from k.product
  left join sl on sl.month = k.month and sl.product is not distinct from k.product
  left join ct on ct.month = k.month and ct.product is not distinct from k.product
  order by 1, 2;
$$;
grant execute on function public.funnels_summary(uuid, date, date) to authenticated;

-- Ascensão de uma edição do IPL: mentorias vendidas no evento (campanha IPL-EpNN) + entrada recebida.
create or replace function public.ipl_ascension(p_workspace_id uuid, p_funnel_code text)
returns table (orders bigint, revenue numeric, paid_in numeric, last_day date)
language sql stable security invoker set search_path = public as $$
  select count(*), coalesce(sum(amount), 0), coalesce(sum(paid_in), 0), max(day)
  from public.funnel_contracts_v
  where workspace_id = p_workspace_id and kind = 'mentoria' and upper(funnel_code) = upper(p_funnel_code);
$$;
grant execute on function public.ipl_ascension(uuid, text) to authenticated;
