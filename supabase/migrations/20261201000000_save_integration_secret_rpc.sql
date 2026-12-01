-- Trocar o token de uma integracao existente pela tela (Hubla, HubSpot, etc.) nao gravava nada: integration_secrets tem
-- politica de UPDATE mas nao de SELECT, entao o update do cliente nao enxerga a linha (0 linhas, sem erro) e o insert
-- seguinte cai em 23505 (ignorado). A tela mostrava "Token salvo" e o segredo antigo continuava valendo (webhook 401).
-- Esta RPC grava o segredo no servidor, so para owner/admin do workspace da integracao, sem expor leitura do segredo.
create or replace function public.save_integration_secret(p_integration_id uuid, p_api_key text, p_webhook_secret text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_ws uuid;
begin
  select workspace_id into v_ws from public.integrations where id = p_integration_id;
  if v_ws is null or not public.is_workspace_member(v_ws, array['owner', 'admin']::public.workspace_role[]) then
    raise exception 'forbidden';
  end if;
  insert into public.integration_secrets (integration_id, api_key, webhook_secret)
  values (p_integration_id, p_api_key, p_webhook_secret)
  on conflict (integration_id) do update
    set api_key = excluded.api_key,
        webhook_secret = case when p_webhook_secret is not null then excluded.webhook_secret else public.integration_secrets.webhook_secret end,
        updated_at = now();
end $$;
revoke all on function public.save_integration_secret(uuid, text, text) from public, anon;
grant execute on function public.save_integration_secret(uuid, text, text) to authenticated;
