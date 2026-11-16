-- Funis — Fase 6: página do IPM (turma): mídia da Meta, vagas, mentorias no evento e funil comercial da HubSpot (SDR + closer).
--
-- Funil comercial (mesma lógica da planilha Perpétuo da GD):
--   SDR    = pipeline "Oportunidades Inbound" (882509141), negócios do IPM (produto de interesse ou campanha [IPM-FpNN] em acao/caminho).
--   Closer = pipeline "Pipeline de Agendamento" (default), produto Imersão Palcos Milionários.
--   Cada pessoa (primeiro contato do negócio) conta uma vez no mês de criação do negócio; testes ficam de fora.
--   Tráfego pago = campanha [IPM-FpNN] no negócio (SDR) ou fonte meta_ads / origem_content com o código (closer).
--   Compareceu = chegou à negociação ou à venda; no-show = passou pela etapa "Reagendamento (no Show)".
-- As datas de entrada por etapa vêm de raw_properties (hs_v2_date_entered_<id>).

create or replace function public.ipm_commercial(p_workspace_id uuid, p_funnel_code text, p_from date, p_paid_only boolean default false)
returns table (
  month date,
  sdr_entered bigint, sdr_qualified bigint, sdr_handoff bigint, sdr_discarded bigint, sdr_no_contact bigint, sdr_in_contact bigint,
  meetings bigint, no_show bigint, attended bigint, won bigint, lost bigint, pending bigint
)
language sql stable security invoker set search_path = public as $$
  with sdr as (
    select distinct on (coalesce(d.contact_ids[1], d.hubspot_id))
           date_trunc('month', d.created_at_hubspot at time zone 'America/Sao_Paulo')::date as month,
           d.dealstage as stage,
           (d.raw_properties ->> 'hs_v2_date_entered_1325086266') <> '' or d.dealstage in ('1325086266', '1334895366', '1325086267', '1325086268', '1325086270') as qualified,
           d.dealstage in ('1325086267', '1325086268', '1325086270') or coalesce(d.raw_properties ->> 'hs_v2_date_entered_1325086267', '') <> '' as handoff
    from public.hubspot_deals d
    where d.workspace_id = p_workspace_id and d.pipeline = '882509141'
      and d.created_at_hubspot >= p_from::timestamp at time zone 'America/Sao_Paulo'
      and d.dealname !~* 'teste'
      and (d.produto_contratos ilike 'imers_o palcos milion_rios'
           or coalesce(d.raw_properties ->> 'acao', '') ~* 'IPM-F' or coalesce(d.raw_properties ->> 'caminho', '') ~* 'IPM-F')
      and (not p_paid_only or coalesce(d.raw_properties ->> 'acao', '') || ' ' || coalesce(d.raw_properties ->> 'caminho', '') ~* p_funnel_code)
    order by coalesce(d.contact_ids[1], d.hubspot_id), d.created_at_hubspot
  ), sdr_m as (
    select month,
           count(*) as entered,
           count(*) filter (where qualified) as qualified,
           count(*) filter (where handoff) as handoff,
           count(*) filter (where stage = '1325086271') as discarded,
           count(*) filter (where stage in ('1325086265', '1415903603')) as no_contact,
           count(*) filter (where stage in ('1327023205', '1325086266', '1334895366')) as in_contact
    from sdr group by 1
  ), cl as (
    select distinct on (coalesce(d.contact_ids[1], d.hubspot_id))
           date_trunc('month', d.created_at_hubspot at time zone 'America/Sao_Paulo')::date as month,
           d.dealstage as stage,
           d.is_closed_won as won,
           coalesce(d.raw_properties ->> 'hs_v2_date_entered_203996286', '') <> '' or d.dealstage = '203996286' as no_show,
           coalesce(d.raw_properties ->> 'hs_v2_date_entered_decisionmakerboughtin', '') <> '' or d.dealstage in ('decisionmakerboughtin', 'contractsent', 'closedwon') or d.is_closed_won as attended
    from public.hubspot_deals d
    where d.workspace_id = p_workspace_id and d.pipeline = 'default'
      and d.created_at_hubspot >= p_from::timestamp at time zone 'America/Sao_Paulo'
      and d.produto_contratos ilike 'imers_o palcos milion_rios'
      and d.dealname !~* 'teste' and d.dealstage <> '1092147890'
      and (not p_paid_only or d.raw_properties ->> 'fonte' = 'meta_ads' or coalesce(d.raw_properties ->> 'origem_content', '') ~* p_funnel_code)
    order by coalesce(d.contact_ids[1], d.hubspot_id), d.created_at_hubspot
  ), cl_m as (
    select month,
           count(*) as meetings,
           count(*) filter (where no_show) as no_show,
           count(*) filter (where attended) as attended,
           count(*) filter (where won) as won,
           count(*) filter (where stage in ('203967342', 'closedlost') and not won) as lost,
           count(*) filter (where stage in ('appointmentscheduled', '1394723725')) as pending
    from cl group by 1
  )
  select m.month,
         coalesce(s.entered, 0), coalesce(s.qualified, 0), coalesce(s.handoff, 0), coalesce(s.discarded, 0), coalesce(s.no_contact, 0), coalesce(s.in_contact, 0),
         coalesce(c.meetings, 0), coalesce(c.no_show, 0), coalesce(c.attended, 0), coalesce(c.won, 0), coalesce(c.lost, 0), coalesce(c.pending, 0)
  from (select month from sdr_m union select month from cl_m) m
  left join sdr_m s on s.month = m.month
  left join cl_m c on c.month = m.month
  order by 1;
$$;
grant execute on function public.ipm_commercial(uuid, text, date, boolean) to authenticated;

-- Vagas da turma = funil pago: aplicação direta (coluna funil do negócio), vendidas no mês do evento. Resultado da turma: mídia da Meta (campanhas do funil), vagas vendidas e mentorias vendidas no evento.
create or replace function public.ipm_turma(p_workspace_id uuid, p_funnel_code text, p_from date, p_to date, p_event_from date, p_event_to date)
returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare
  num text := lpad(coalesce((regexp_match(p_funnel_code, '([0-9]+)$'))[1], '0'), 2, '0');
  r jsonb;
begin
  with cm as materialized (
    select v.campaign_id from public.meta_campaign_funnel_v v
    where v.workspace_id = p_workspace_id and (upper(v.name_code) = upper(p_funnel_code) or exists (
      select 1 from public.funnels f where f.id = v.funnel_id and upper(f.code) = upper(p_funnel_code)))
  ), mm as (
    select date_trunc('month', i.date)::date as month,
           sum(i.spend) as spend, sum(i.impressions) as impressions, sum(i.link_clicks) as link_clicks,
           sum(i.leads) as leads, min(i.date) as first_day, max(i.date) as last_day
    from public.meta_ad_insights_daily i join cm on cm.campaign_id = i.campaign_id
    where i.workspace_id = p_workspace_id and i.date between p_from and p_to and i.spend > 0
    group by 1
  ), vg as (
    select count(*) as orders, coalesce(sum(amount), 0) as revenue
    from public.funnel_contracts_v
    where workspace_id = p_workspace_id and kind = 'vaga_ipm' and product = 'IPM' and role = 'venda' and funil = 'aplicacao_direta'
      and day between date_trunc('month', p_event_from)::date and (date_trunc('month', p_event_from) + interval '1 month - 1 day')::date
  ), mt as (
    select count(*) as orders, coalesce(sum(amount), 0) as revenue, coalesce(sum(paid_in), 0) as paid_in
    from public.funnel_contracts_v
    where workspace_id = p_workspace_id and kind = 'mentoria' and product = 'IPM'
      and campanha ~* ('IPM-Ep' || num) and day between p_event_from and p_event_to
  )
  select jsonb_build_object(
    'months', coalesce((select jsonb_agg(jsonb_build_object('month', month, 'spend', spend, 'impressions', impressions, 'link_clicks', link_clicks, 'leads', leads) order by month) from mm), '[]'::jsonb),
    'first_day', (select min(first_day) from mm), 'last_day', (select max(last_day) from mm),
    'vagas', (select jsonb_build_object('orders', orders, 'revenue', revenue) from vg),
    'mentorias', (select jsonb_build_object('orders', orders, 'revenue', revenue, 'paid_in', paid_in) from mt)
  ) into r;
  return r;
end;
$$;
grant execute on function public.ipm_turma(uuid, text, date, date, date, date) to authenticated;
