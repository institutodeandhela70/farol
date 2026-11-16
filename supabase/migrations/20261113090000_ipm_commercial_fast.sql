-- Funis — desempenho: ipm_commercial_impl extraía ~8 propriedades de raw_properties (jsonb grande, em TOAST) com
-- vários ->> por negócio, relendo o jsonb a cada acesso (~10 s). jsonb_to_record lê o jsonb uma vez por negócio.
-- Mesma lógica da migration 20261113050000.
create or replace function public.ipm_commercial_impl(p_workspace_id uuid, p_funnel_code text, p_from date, p_paid_only boolean default false)
returns table (
  month date,
  sdr_entered bigint, sdr_qualified bigint, sdr_handoff bigint, sdr_discarded bigint, sdr_no_contact bigint, sdr_in_contact bigint,
  meetings bigint, no_show bigint, attended bigint, won bigint, lost bigint, pending bigint
)
language sql stable security definer set search_path = public as $$
  with sdr_raw as materialized (
    select d.hubspot_id, d.contact_ids, d.created_at_hubspot, d.dealstage, d.produto_contratos, d.dealname, x.*
    from public.hubspot_deals d
    cross join lateral jsonb_to_record(d.raw_properties) as x(acao text, caminho text, hs_v2_date_entered_1325086266 text, hs_v2_date_entered_1325086267 text)
    where d.workspace_id = p_workspace_id and d.pipeline = '882509141'
      and d.created_at_hubspot >= p_from::timestamp at time zone 'America/Sao_Paulo'
  ), sdr as (
    select distinct on (coalesce(r.contact_ids[1], r.hubspot_id))
           date_trunc('month', r.created_at_hubspot at time zone 'America/Sao_Paulo')::date as month,
           r.dealstage as stage,
           coalesce(r.hs_v2_date_entered_1325086266, '') <> '' or r.dealstage in ('1325086266', '1334895366', '1325086267', '1325086268', '1325086270') as qualified,
           r.dealstage in ('1325086267', '1325086268', '1325086270') or coalesce(r.hs_v2_date_entered_1325086267, '') <> '' as handoff
    from sdr_raw r
    where r.dealname !~* 'teste'
      and (r.produto_contratos ilike 'imers_o palcos milion_rios' or coalesce(r.acao, '') ~* 'IPM-F' or coalesce(r.caminho, '') ~* 'IPM-F')
      and (not p_paid_only or coalesce(r.acao, '') || ' ' || coalesce(r.caminho, '') ~* p_funnel_code)
    order by coalesce(r.contact_ids[1], r.hubspot_id), r.created_at_hubspot
  ), sdr_m as (
    select month,
           count(*) as entered,
           count(*) filter (where qualified) as qualified,
           count(*) filter (where handoff) as handoff,
           count(*) filter (where stage = '1325086271') as discarded,
           count(*) filter (where stage in ('1325086265', '1415903603')) as no_contact,
           count(*) filter (where stage in ('1327023205', '1325086266', '1334895366')) as in_contact
    from sdr group by 1
  ), cl_raw as materialized (
    select d.hubspot_id, d.contact_ids, d.created_at_hubspot, d.dealstage, d.is_closed_won, d.dealname, x.*
    from public.hubspot_deals d
    cross join lateral jsonb_to_record(d.raw_properties) as x(fonte text, origem_content text, hs_v2_date_entered_203996286 text, hs_v2_date_entered_decisionmakerboughtin text)
    where d.workspace_id = p_workspace_id and d.pipeline = 'default'
      and d.created_at_hubspot >= p_from::timestamp at time zone 'America/Sao_Paulo'
      and d.produto_contratos ilike 'imers_o palcos milion_rios'
  ), cl as (
    select distinct on (coalesce(r.contact_ids[1], r.hubspot_id))
           date_trunc('month', r.created_at_hubspot at time zone 'America/Sao_Paulo')::date as month,
           r.dealstage as stage,
           r.is_closed_won as won,
           coalesce(r.hs_v2_date_entered_203996286, '') <> '' or r.dealstage = '203996286' as no_show,
           coalesce(r.hs_v2_date_entered_decisionmakerboughtin, '') <> '' or r.dealstage in ('decisionmakerboughtin', 'contractsent', 'closedwon') or r.is_closed_won as attended
    from cl_raw r
    where r.dealname !~* 'teste' and r.dealstage <> '1092147890'
      and (not p_paid_only or r.fonte = 'meta_ads' or coalesce(r.origem_content, '') ~* p_funnel_code)
    order by coalesce(r.contact_ids[1], r.hubspot_id), r.created_at_hubspot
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
revoke all on function public.ipm_commercial_impl(uuid, text, date, boolean) from public, anon, authenticated;
