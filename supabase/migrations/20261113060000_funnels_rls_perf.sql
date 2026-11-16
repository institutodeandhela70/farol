-- Funis — desempenho: as RPCs de leitura agregam meta_ad_insights_daily (130 mil linhas), cuja política de RLS chama
-- is_workspace_member() linha a linha (3,3 s só no scan) e estoura o statement_timeout de 8 s do role authenticated.
-- Mesmo padrão das RPCs meta_ads_*: o miolo vira função `_impl` security definer (sem acesso direto) e a função
-- pública confere a participação no workspace uma vez e delega.

alter function public.funnels_overview(uuid) rename to funnels_overview_impl;
alter function public.funnels_overview_impl(uuid) security definer set search_path = public;
revoke all on function public.funnels_overview_impl(uuid) from public, anon, authenticated;

create or replace function public.funnels_overview(p_workspace_id uuid)
returns TABLE(funnel_id uuid, code text, product text, kind text, number integer, name text, city text, status text, campaigns bigint, auto_links bigint, manual_links bigint, spend numeric, first_day date, last_day date)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_workspace_member(p_workspace_id) then raise exception 'forbidden'; end if;
  return query select * from public.funnels_overview_impl(p_workspace_id);
end $$;
grant execute on function public.funnels_overview(uuid) to authenticated;

alter function public.funnels_results(uuid, date, date) rename to funnels_results_impl;
alter function public.funnels_results_impl(uuid, date, date) security definer set search_path = public;
revoke all on function public.funnels_results_impl(uuid, date, date) from public, anon, authenticated;

create or replace function public.funnels_results(p_workspace_id uuid, p_from date, p_to date)
returns TABLE(funnel_id uuid, code text, spend numeric, orders bigint, revenue numeric, deals_won bigint, deals_value numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_workspace_member(p_workspace_id) then raise exception 'forbidden'; end if;
  return query select * from public.funnels_results_impl(p_workspace_id, p_from, p_to);
end $$;
grant execute on function public.funnels_results(uuid, date, date) to authenticated;

alter function public.funnels_summary(uuid, date, date) rename to funnels_summary_impl;
alter function public.funnels_summary_impl(uuid, date, date) security definer set search_path = public;
revoke all on function public.funnels_summary_impl(uuid, date, date) from public, anon, authenticated;

create or replace function public.funnels_summary(p_workspace_id uuid, p_from date, p_to date)
returns TABLE(month date, product text, spend numeric, orders bigint, revenue numeric, asc_orders bigint, asc_revenue numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_workspace_member(p_workspace_id) then raise exception 'forbidden'; end if;
  return query select * from public.funnels_summary_impl(p_workspace_id, p_from, p_to);
end $$;
grant execute on function public.funnels_summary(uuid, date, date) to authenticated;

alter function public.ipl_ascension(uuid, text) rename to ipl_ascension_impl;
alter function public.ipl_ascension_impl(uuid, text) security definer set search_path = public;
revoke all on function public.ipl_ascension_impl(uuid, text) from public, anon, authenticated;

create or replace function public.ipl_ascension(p_workspace_id uuid, p_funnel_code text)
returns TABLE(orders bigint, revenue numeric, paid_in numeric, last_day date)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_workspace_member(p_workspace_id) then raise exception 'forbidden'; end if;
  return query select * from public.ipl_ascension_impl(p_workspace_id, p_funnel_code);
end $$;
grant execute on function public.ipl_ascension(uuid, text) to authenticated;

alter function public.ipl_edition(uuid, text) rename to ipl_edition_impl;
alter function public.ipl_edition_impl(uuid, text) security definer set search_path = public;
revoke all on function public.ipl_edition_impl(uuid, text) from public, anon, authenticated;

create or replace function public.ipl_edition(p_workspace_id uuid, p_city text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_workspace_member(p_workspace_id) then raise exception 'forbidden'; end if;
  return public.ipl_edition_impl(p_workspace_id, p_city);
end $$;
grant execute on function public.ipl_edition(uuid, text) to authenticated;

alter function public.ipm_commercial(uuid, text, date, boolean) rename to ipm_commercial_impl;
alter function public.ipm_commercial_impl(uuid, text, date, boolean) security definer set search_path = public;
revoke all on function public.ipm_commercial_impl(uuid, text, date, boolean) from public, anon, authenticated;

create or replace function public.ipm_commercial(p_workspace_id uuid, p_funnel_code text, p_from date, p_paid_only boolean)
returns TABLE(month date, sdr_entered bigint, sdr_qualified bigint, sdr_handoff bigint, sdr_discarded bigint, sdr_no_contact bigint, sdr_in_contact bigint, meetings bigint, no_show bigint, attended bigint, won bigint, lost bigint, pending bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_workspace_member(p_workspace_id) then raise exception 'forbidden'; end if;
  return query select * from public.ipm_commercial_impl(p_workspace_id, p_funnel_code, p_from, p_paid_only);
end $$;
grant execute on function public.ipm_commercial(uuid, text, date, boolean) to authenticated;

alter function public.ipm_turma(uuid, text, date, date, date, date) rename to ipm_turma_impl;
alter function public.ipm_turma_impl(uuid, text, date, date, date, date) security definer set search_path = public;
revoke all on function public.ipm_turma_impl(uuid, text, date, date, date, date) from public, anon, authenticated;

create or replace function public.ipm_turma(p_workspace_id uuid, p_funnel_code text, p_from date, p_to date, p_event_from date, p_event_to date)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_workspace_member(p_workspace_id) then raise exception 'forbidden'; end if;
  return public.ipm_turma_impl(p_workspace_id, p_funnel_code, p_from, p_to, p_event_from, p_event_to);
end $$;
grant execute on function public.ipm_turma(uuid, text, date, date, date, date) to authenticated;
