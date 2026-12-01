-- Hubla com mais de uma empresa (conta/token) no mesmo workspace: Memorável e Instituto Deandhela.
-- Cada conta e uma integracao 'hubla' com rotulo; o webhook acha a conta pelo token e grava integration_id nas linhas.

-- 1) Mais de uma integracao hubla por workspace (como a IULI), cada uma com rotulo unico.
drop index if exists public.integrations_workspace_provider_single_idx;
create unique index integrations_workspace_provider_single_idx on public.integrations (workspace_id, provider)
  where provider not in ('iuli', 'hubla');
create unique index if not exists integrations_hubla_label_idx on public.integrations (workspace_id, lower(label))
  where provider = 'hubla';

-- 2) Conta atual = Memoravel (ja recebe pelo token existente); cria a conta do Instituto Deandhela ainda sem token.
update public.integrations set label = 'Memorável' where provider = 'hubla' and label is null;
insert into public.integrations (workspace_id, provider, status, label)
select i.workspace_id, 'hubla', 'disconnected', 'Instituto Deandhela'
from public.integrations i
where i.provider = 'hubla' and lower(i.label) = lower('Memorável')
  and not exists (select 1 from public.integrations x where x.workspace_id = i.workspace_id and x.provider = 'hubla' and lower(x.label) = lower('Instituto Deandhela'));

-- 3) Cada linha recebida guarda de qual conta veio.
alter table public.hubla_sales add column if not exists integration_id uuid references public.integrations(id) on delete set null;
alter table public.hubla_subscriptions add column if not exists integration_id uuid references public.integrations(id) on delete set null;
alter table public.hubla_memberships add column if not exists integration_id uuid references public.integrations(id) on delete set null;
alter table public.hubla_abandoned_checkouts add column if not exists integration_id uuid references public.integrations(id) on delete set null;
alter table public.hubla_installments add column if not exists integration_id uuid references public.integrations(id) on delete set null;
alter table public.hubla_refund_requests add column if not exists integration_id uuid references public.integrations(id) on delete set null;
create index if not exists hubla_sales_integration_idx on public.hubla_sales (integration_id);

-- 4) Historico de vendas: a conta sai do ID do produtor da fatura (producer_id), que a Hubla grava em toda venda.
--    4xJCw1... = Memoravel (mesmo ID da planilha exportada e do evento de teste do primeiro token); dcYLwv... = Instituto Deandhela.
update public.hubla_sales s set integration_id = i.id
from public.integrations i
where i.workspace_id = s.workspace_id and i.provider = 'hubla' and s.integration_id is null
  and ((s.producer_id like '4xJCw1%' and lower(i.label) = lower('Memorável'))
    or (s.producer_id like 'dcYLwv%' and lower(i.label) = lower('Instituto Deandhela')));
