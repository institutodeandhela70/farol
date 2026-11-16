-- Funis — Fase 1: cadastro de funis + parser do nome da campanha + vínculo campanha → funil.
--
-- A chave é o CÓDIGO DO FUNIL (primeiro colchete do nome da campanha, ex.: [IPL-Fp09]),
-- conforme o guia "[ID][NOMENCLATURA][FUNIS]". O nome da campanha viaja como utm_campaign
-- até o lead e a venda, então o mesmo código liga Meta → lead → venda (fases seguintes).
--
-- Vínculo automático: código do nome da campanha = funnels.code (sem diferenciar maiúsculas).
-- Override manual (funnel_campaign_overrides) vence o automático — para campanhas fora do padrão.

-- ---------------------------------------------------------------------------
-- Cadastro
-- ---------------------------------------------------------------------------
create table if not exists public.funnels (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  code text not null,                       -- IPL-Fp09, IPM-Fp03, BM26...
  product text not null,                    -- IPM, DP100K, IPL, MXP, BM26, VPO, KLT, FA, TTB
  kind text not null default 'other' check (kind in ('Fp', 'Le', 'other')),  -- Fp perpétuo/venda · Le lançamento/captação
  number integer,                           -- 01, 02, 03...
  name text not null,
  description text,
  city text,                                -- IPL: edição por cidade (liga captação Le ↔ venda Fp)
  status text not null default 'ativo' check (status in ('planejado', 'ativo', 'encerrado')),
  starts_on date,
  ends_on date,
  budget numeric(14, 2),
  goals jsonb not null default '{}'::jsonb, -- metas e premissas (fases seguintes)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists funnels_workspace_code_uidx on public.funnels (workspace_id, upper(code));

create table if not exists public.funnel_campaign_overrides (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  campaign_id text not null,
  funnel_id uuid not null references public.funnels(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (workspace_id, campaign_id)
);

do $$
declare t text;
begin
  foreach t in array array['funnels', 'funnel_campaign_overrides'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "%s_select_member" on public.%I', t, t);
    execute format('create policy "%s_select_member" on public.%I for select using (public.is_workspace_member(workspace_id))', t, t);
    execute format('drop policy if exists "%s_write_admin" on public.%I', t, t);
    execute format(
      'create policy "%s_write_admin" on public.%I for all using (public.is_workspace_member(workspace_id, array[''owner'', ''admin'']::public.workspace_role[])) with check (public.is_workspace_member(workspace_id, array[''owner'', ''admin'']::public.workspace_role[]))',
      t, t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Parser do nome da campanha
-- ---------------------------------------------------------------------------
-- Código do funil: primeiro colchete, só se tiver o formato de código (PRODUTO ou PRODUTO-Fp01/Le01).
create or replace function public.funnel_code_of(p_name text)
returns text language sql immutable parallel safe as $$
  select case when c ~ '^[A-Z0-9]+(-(FP|LE)[0-9]+)?$' then c end
  from (select upper(btrim((regexp_match(coalesce(p_name, ''), '^\s*\[([^\]]+)\]'))[1])) as c) x;
$$;

-- Blocos entre colchetes, em maiúsculas.
create or replace function public.campaign_blocks(p_name text)
returns text[] language sql immutable parallel safe as $$
  select coalesce(array_agg(upper(btrim(m[1])) order by ord), '{}')
  from regexp_matches(coalesce(p_name, ''), '\[([^\]]+)\]', 'g') with ordinality as t(m, ord);
$$;

-- Data de criação do final do nome: _DD_MM (dia_mês) — ano não vem no nome.
create or replace function public.campaign_created_dm(p_name text)
returns text language sql immutable parallel safe as $$
  select (regexp_match(coalesce(p_name, ''), '_([0-3][0-9])_([01][0-9])\s*$'))[1] || '/' ||
         (regexp_match(coalesce(p_name, ''), '_([0-3][0-9])_([01][0-9])\s*$'))[2];
$$;

-- ---------------------------------------------------------------------------
-- Campanhas já com funil (automático ou manual) e blocos interpretados
-- ---------------------------------------------------------------------------
create or replace view public.meta_campaign_funnel_v with (security_invoker = true) as
select
  c.workspace_id,
  c.campaign_id,
  c.account_id,
  c.name,
  c.effective_status,
  c.created_time,
  public.funnel_code_of(c.name) as name_code,
  coalesce(o.funnel_id, f.id) as funnel_id,
  case when o.funnel_id is not null then 'manual' when f.id is not null then 'auto' end as link_source,
  case when 'CBO' = any (b.blocks) then 'CBO' when 'ABO' = any (b.blocks) then 'ABO' end as budget_mode,
  case
    when 'FRIO' = any (b.blocks) then 'FRIO'
    when 'MORNO' = any (b.blocks) then 'MORNO'
    when 'QUENTE' = any (b.blocks) then 'QUENTE'
    when 'RMKT' = any (b.blocks) then 'RMKT'
  end as temperature,
  (select x from unnest(b.blocks) x
    where x in ('VENDA', 'VENDAS', 'CAPTAÇÃO', 'CAPTACAO', 'LEAD_MQL', 'CP', 'ANTECIPAÇÃO', 'ANTECIPACAO',
                'AQUECIMENTO', 'NUTRICAO', 'DISTRIBUICAO', 'APLICACAO_DIRETA', 'RMKT', 'NEP', 'ENGAJAMENTO')
    limit 1) as stage,
  public.campaign_created_dm(c.name) as created_dm
from public.meta_campaigns c
cross join lateral (select public.campaign_blocks(c.name) as blocks) b
left join public.funnel_campaign_overrides o on o.workspace_id = c.workspace_id and o.campaign_id = c.campaign_id
left join public.funnels f on f.workspace_id = c.workspace_id and upper(f.code) = public.funnel_code_of(c.name);

-- ---------------------------------------------------------------------------
-- Visão do cadastro: campanhas, investimento e período de cada funil
-- ---------------------------------------------------------------------------
create or replace function public.funnels_overview(p_workspace_id uuid)
returns table (
  funnel_id uuid, code text, product text, kind text, number integer, name text, city text, status text,
  campaigns bigint, auto_links bigint, manual_links bigint, spend numeric, first_day date, last_day date
)
language sql stable security invoker set search_path = public as $$
  with links as (
    select funnel_id, campaign_id, link_source from public.meta_campaign_funnel_v
    where workspace_id = p_workspace_id and funnel_id is not null
  ),
  sp as (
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

-- ---------------------------------------------------------------------------
-- Cadastra os funis que aparecem no nome das campanhas e ainda não existem
-- ---------------------------------------------------------------------------
create or replace function public.funnels_register_missing(p_workspace_id uuid)
returns integer
language plpgsql security invoker set search_path = public as $$
declare v_count integer;
begin
  with found as (
    select distinct name_code as code
    from public.meta_campaign_funnel_v
    where workspace_id = p_workspace_id and name_code is not null and funnel_id is null
      -- só códigos no padrão do guia (PRODUTO-Fp01/Le01) ou produtos sem número; evita 'VENDAS', 'RMKT', 'LIVES'...
      and (name_code ~ '-(FP|LE)[0-9]+$' or name_code in ('BM26', 'KLT', 'TTB'))
  ), ins as (
    insert into public.funnels (workspace_id, code, product, kind, number, name)
    select p_workspace_id,
           code,
           split_part(code, '-', 1),
           case when code ~ '-FP[0-9]+$' then 'Fp' when code ~ '-LE[0-9]+$' then 'Le' else 'other' end,
           nullif(substring(code from '[0-9]+$'), '')::integer,
           code
    from found
    on conflict do nothing
    returning 1
  )
  select count(*) into v_count from ins;
  return v_count;
end $$;

-- ---------------------------------------------------------------------------
-- Semente: funis de 2026 do guia de nomenclatura
-- ---------------------------------------------------------------------------
create or replace function public.funnels_seed_2026(p_workspace_id uuid)
returns integer
language plpgsql security invoker set search_path = public as $$
declare v_count integer;
begin
  with seed(code, product, kind, number, name, city) as (values
    ('IPM-Fp01', 'IPM', 'Fp', 1, 'Imersão Palcos Milionários · aplicação direta pelo site', null),
    ('IPM-Fp02', 'IPM', 'Fp', 2, 'Imersão Palcos Milionários · aplicação direta com urgência', null),
    ('IPM-Fp03', 'IPM', 'Fp', 3, 'Imersão Palcos Milionários · formulário com qualificação (MQL)', null),
    ('IPM-Le01', 'IPM', 'Le', 1, 'Imersão Palcos Milionários · lançamento NEP', null),
    ('DP100K-Fp01', 'DP100K', 'Fp', 1, 'Desafio Palestrante 100K · venda direta do ingresso', null),
    ('DP100K-Fp02', 'DP100K', 'Fp', 2, 'Desafio Palestrante 100K · venda direta do ingresso (2ª versão)', null),
    ('IPL-Fp01', 'IPL', 'Fp', 1, 'Imersão Palestrante Lucrativo · Campinas · venda do ingresso', 'CAMPINAS'),
    ('IPL-Le01', 'IPL', 'Le', 1, 'Imersão Palestrante Lucrativo · Belo Horizonte · captação', 'BH'),
    ('IPL-Fp02', 'IPL', 'Fp', 2, 'Imersão Palestrante Lucrativo · Belo Horizonte · venda do ingresso', 'BH'),
    ('IPL-Le02', 'IPL', 'Le', 2, 'Imersão Palestrante Lucrativo · Mato Grosso · captação', 'MT'),
    ('IPL-Fp03', 'IPL', 'Fp', 3, 'Imersão Palestrante Lucrativo · Mato Grosso · venda do ingresso', 'MT'),
    ('IPL-Le03', 'IPL', 'Le', 3, 'Imersão Palestrante Lucrativo · Florianópolis · captação', 'FL'),
    ('IPL-Fp04', 'IPL', 'Fp', 4, 'Imersão Palestrante Lucrativo · Florianópolis · venda do ingresso', 'FL'),
    ('IPL-Le04', 'IPL', 'Le', 4, 'Imersão Palestrante Lucrativo · Rio de Janeiro · captação', 'RJ'),
    ('IPL-Fp05', 'IPL', 'Fp', 5, 'Imersão Palestrante Lucrativo · Rio de Janeiro · venda do ingresso', 'RJ'),
    ('IPL-Le06', 'IPL', 'Le', 6, 'Imersão Palestrante Lucrativo · São Paulo · captação', 'SP'),
    ('IPL-Fp06', 'IPL', 'Fp', 6, 'Imersão Palestrante Lucrativo · São Paulo · venda do ingresso', 'SP'),
    ('IPL-Le07', 'IPL', 'Le', 7, 'Imersão Palestrante Lucrativo · Curitiba · captação', 'PR'),
    ('IPL-Fp07', 'IPL', 'Fp', 7, 'Imersão Palestrante Lucrativo · Curitiba · venda do ingresso', 'PR'),
    ('IPL-Le08', 'IPL', 'Le', 8, 'Imersão Palestrante Lucrativo · Fortaleza · captação', 'CE'),
    ('IPL-Fp08', 'IPL', 'Fp', 8, 'Imersão Palestrante Lucrativo · Fortaleza · venda do ingresso', 'CE'),
    ('IPL-Le09', 'IPL', 'Le', 9, 'Imersão Palestrante Lucrativo · Porto Alegre · captação', 'RS'),
    ('IPL-Fp09', 'IPL', 'Fp', 9, 'Imersão Palestrante Lucrativo · Porto Alegre · venda do ingresso', 'RS'),
    ('IPL-Le10', 'IPL', 'Le', 10, 'Imersão Palestrante Lucrativo · Goiânia · captação', 'GO'),
    ('IPL-Fp10', 'IPL', 'Fp', 10, 'Imersão Palestrante Lucrativo · Goiânia · venda do ingresso', 'GO'),
    ('MXP-Fp01', 'MXP', 'Fp', 1, 'Memorável Experience · venda do ingresso', null),
    ('MXP-Le01', 'MXP', 'Le', 1, 'Memorável Experience · lançamento (captação)', null),
    ('MXP-Le02', 'MXP', 'Le', 2, 'Memorável Experience · lançamento (captação)', null),
    ('BM26', 'BM26', 'other', null, 'Black Memorável 2026 · captação, distribuição e aquecimento', null),
    ('VPO-Le01', 'VPO', 'Le', 1, 'Vivendo de Palestras · lançamento (captação)', null),
    ('KLT', 'KLT', 'other', null, 'Relacionamento do perfil · distribuição e nutrição de conteúdo do Instagram', null),
    ('FA-Fp01', 'FA', 'Fp', 1, 'FA · venda perpétua', null),
    ('TTB', 'TTB', 'other', null, 'The Tathis Brazil · engajamento (live)', null)
  ), ins as (
    insert into public.funnels (workspace_id, code, product, kind, number, name, city)
    select p_workspace_id, code, product, kind, number, name, city from seed
    on conflict do nothing
    returning 1
  )
  select count(*) into v_count from ins;
  return v_count;
end $$;

grant execute on function public.funnels_overview(uuid), public.funnels_register_missing(uuid), public.funnels_seed_2026(uuid) to authenticated;
