-- Funis — Fase 3: resumo por produto/mês (aba Resumo) e imposto da mídia configurável.
--
-- Produto = funnels.product (IPM, DP100K, IPL, MXP, BM26...). Mídia e vendas sem funil saem com
-- product null, para a tela mostrar a fatia sem atribuição. O imposto (padrão 12,5% sobre a mídia da Meta)
-- é aplicado na tela, a partir de funnel_settings.

create table if not exists public.funnel_settings (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  tax_rate numeric(6, 4) not null default 0.125 check (tax_rate >= 0 and tax_rate < 1),
  updated_at timestamptz not null default now()
);

alter table public.funnel_settings enable row level security;
drop policy if exists "funnel_settings_select_member" on public.funnel_settings;
create policy "funnel_settings_select_member" on public.funnel_settings for select using (public.is_workspace_member(workspace_id));
drop policy if exists "funnel_settings_write_admin" on public.funnel_settings;
create policy "funnel_settings_write_admin" on public.funnel_settings for all
  using (public.is_workspace_member(workspace_id, array['owner', 'admin']::public.workspace_role[]))
  with check (public.is_workspace_member(workspace_id, array['owner', 'admin']::public.workspace_role[]));

-- Mídia (sem imposto), vendas pagas e receita por mês e produto. Dias no fuso de São Paulo.
create or replace function public.funnels_summary(p_workspace_id uuid, p_from date, p_to date)
returns table (month date, product text, spend numeric, orders bigint, revenue numeric)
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
  )
  select coalesce(sp.month, sl.month), coalesce(sp.product, sl.product),
         coalesce(sp.spend, 0), coalesce(sl.orders, 0), coalesce(sl.revenue, 0)
  from sp
  full join sl on sl.month = sp.month and sl.product is not distinct from sp.product
  order by 1, 2;
$$;

grant execute on function public.funnels_summary(uuid, date, date) to authenticated;
