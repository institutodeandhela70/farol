import { supabase } from "@/lib/supabase";

interface SaveCredentialParams {
  workspaceId: string;
  provider: "asaas" | "hubla" | "hotmart" | "tmb" | "hubspot" | "vsix" | "iuli" | "brevo" | "meta";
  config: Record<string, unknown>;
  secretValue: string;
  // Só a TMB usa isso hoje: ela tem duas credenciais distintas (Bearer token
  // da REST API em secretValue, valor do header do webhook aqui) — os demais
  // providers têm uma credencial só e não passam esse campo.
  webhookSecretValue?: string;
  // A IULI aceita várias conexões no mesmo workspace (uma por empresa, cada
  // uma com seu token). integrationId atualiza uma conexão específica;
  // forceNew cria mais uma; label é o nome que o usuário deu à empresa.
  integrationId?: string;
  forceNew?: boolean;
  label?: string;
}

interface SaveCredentialResult {
  integrationId: string | null;
  error: string | null;
}

// Grava (ou atualiza) a integração + o segredo dela, sem os dois bugs que já
// pegamos aqui: nunca faz upsert incluindo `id` contra um conflict target
// diferente da PK (troca o id de uma linha existente, quebra FK), e nunca faz
// upsert() numa tabela sem policy de SELECT (integration_secrets) — sempre
// update-then-insert simples nos dois casos.
export async function saveIntegrationCredential({
  workspaceId,
  provider,
  config,
  secretValue,
  webhookSecretValue,
  integrationId: targetId,
  forceNew,
  label,
}: SaveCredentialParams): Promise<SaveCredentialResult> {
  let integrationId = targetId;
  if (!integrationId && !forceNew) {
    const { data: existing } = await supabase
      .from("integrations")
      .select("id")
      .eq("workspace_id", workspaceId)
      .eq("provider", provider)
      .maybeSingle();
    integrationId = existing?.id as string | undefined;
  }

  if (integrationId) {
    const { error } = await supabase
      .from("integrations")
      .update(label !== undefined ? { config, label } : { config })
      .eq("id", integrationId);
    if (error) return { integrationId: null, error: error.message };
  } else {
    integrationId = crypto.randomUUID();
    const { error } = await supabase
      .from("integrations")
      .insert({ id: integrationId, workspace_id: workspaceId, provider, config, ...(label !== undefined ? { label } : {}) });
    if (error) return { integrationId: null, error: error.message };
  }

  // O segredo e gravado por RPC no servidor: integration_secrets nao tem politica de SELECT, entao um update/insert
  // direto do cliente nao troca o token de uma integracao ja existente (falhava em silencio).
  const { error: secretError } = await supabase.rpc("save_integration_secret", {
    p_integration_id: integrationId,
    p_api_key: secretValue,
    p_webhook_secret: webhookSecretValue ?? null,
  });
  if (secretError) return { integrationId: null, error: secretError.message };

  return { integrationId, error: null };
}
