import { useMemo, useState } from "react";
import { useWorkspace } from "@/hooks/WorkspaceProvider";
import { CommercialShell, EmptyState, LoadingBlock, Panel, WarnNote } from "@/components/commercial/CommercialUI";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { META_SECTIONS, brl } from "@/lib/metaFormat";
import { KIND_LABEL, useFunnelRegistration, useFunnelsOverview, useLinkCampaign, useUnlinkedCampaigns } from "@/lib/funnels";
import { cn } from "@/lib/utils";

// Cadastro de funis (Fase 1): o que está cadastrado, quanto cada funil já tem de campanhas/mídia
// e quais campanhas ficaram sem funil — com vínculo manual para as fora do padrão do guia.

const STATUS_STYLE = {
  ativo: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
  planejado: "bg-blue-500/15 text-blue-700 dark:text-blue-400",
  encerrado: "bg-muted text-muted-foreground",
} as const;

const dayBR = (d: string | null) => (d ? d.split("-").reverse().join("/") : "—");

type UnlinkedFilter = "todas" | "fora_padrao" | "nao_cadastrado";

export default function Funis() {
  const { workspace } = useWorkspace();
  const ws = workspace?.id;
  const overview = useFunnelsOverview(ws);
  const unlinked = useUnlinkedCampaigns(ws);
  const register = useFunnelRegistration(ws);
  const link = useLinkCampaign(ws);
  const [msg, setMsg] = useState<string | null>(null);
  const [filter, setFilter] = useState<UnlinkedFilter>("todas");
  const [search, setSearch] = useState("");

  const funnels = overview.data ?? [];
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (unlinked.data ?? []).filter((c) => {
      if (filter === "fora_padrao" && c.name_code) return false;
      if (filter === "nao_cadastrado" && !c.name_code) return false;
      return !q || (c.name ?? "").toLowerCase().includes(q) || c.campaign_id.includes(q);
    });
  }, [unlinked.data, filter, search]);

  const totalCampaigns = funnels.reduce((s, f) => s + f.campaigns, 0);
  const outsidePattern = (unlinked.data ?? []).filter((c) => !c.name_code).length;

  const run = (kind: "seed" | "found") =>
    register.mutate(kind, {
      onSuccess: (n) => setMsg(n > 0 ? `${n} funil(is) cadastrado(s).` : "Nada novo para cadastrar."),
      onError: (e) => setMsg(`Erro: ${(e as Error).message}`),
    });

  return (
    <CommercialShell
      eyebrow="Marketing"
      sections={META_SECTIONS}
      title="Funis · Cadastro"
      description="Cadastro de funis. O código no primeiro colchete do nome da campanha (ex.: [IPL-Fp09]) liga a campanha ao funil."
    >
      <Panel
        title="Funis cadastrados"
        action={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" disabled={register.isPending} onClick={() => run("seed")}>
              Importar funis do guia 2026
            </Button>
            <Button variant="outline" size="sm" disabled={register.isPending} onClick={() => run("found")}>
              Cadastrar códigos achados nas campanhas
            </Button>
          </div>
        }
      >
        {msg && <p className="text-sm text-muted-foreground">{msg}</p>}
        {overview.isLoading ? (
          <LoadingBlock />
        ) : funnels.length === 0 ? (
          <EmptyState>Nenhum funil cadastrado. Use "Importar funis do guia 2026".</EmptyState>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full min-w-[64rem] text-sm">
              <thead className="bg-muted/50 text-left text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Código</th>
                  <th className="px-3 py-2 font-medium">Funil</th>
                  <th className="px-3 py-2 font-medium">Tipo</th>
                  <th className="px-3 py-2 font-medium">Cidade</th>
                  <th className="px-3 py-2 text-right font-medium">Campanhas</th>
                  <th className="px-3 py-2 text-right font-medium">Investimento (sem imposto)</th>
                  <th className="px-3 py-2 font-medium">Primeiro dia</th>
                  <th className="px-3 py-2 font-medium">Último dia</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {funnels.map((f) => (
                  <tr key={f.funnel_id} className="border-t border-border">
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-xs font-medium">{f.code}</td>
                    <td className="px-3 py-2">{f.name}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{KIND_LABEL[f.kind]}</td>
                    <td className="px-3 py-2 text-muted-foreground">{f.city ?? "—"}</td>
                    <td className={cn("whitespace-nowrap px-3 py-2 text-right tabular-nums", f.campaigns === 0 && "text-muted-foreground")}>
                      {f.campaigns}
                      {f.manual_links > 0 && <span className="ml-1 text-xs text-muted-foreground">({f.manual_links} manual)</span>}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{f.spend > 0 ? brl(f.spend) : "—"}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{dayBR(f.first_day)}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{dayBR(f.last_day)}</td>
                    <td className="px-3 py-2">
                      <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", STATUS_STYLE[f.status])}>{f.status}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title="Campanhas sem funil">
        {outsidePattern > 0 && (
          <WarnNote>
            {outsidePattern.toLocaleString("pt-BR")} campanhas não seguem o padrão do guia (sem código de funil no primeiro colchete). Vincule à mão as que importam; as
            demais ficam fora do cadastro. {totalCampaigns.toLocaleString("pt-BR")} já estão vinculadas.
          </WarnNote>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Input placeholder="Buscar por nome ou ID" value={search} onChange={(e) => setSearch(e.target.value)} className="h-10 max-w-xs" />
          <select aria-label="Filtro" value={filter} onChange={(e) => setFilter(e.target.value as UnlinkedFilter)} className="h-10 rounded-md border border-input bg-card px-3 text-sm font-medium">
            <option value="todas">Todas sem funil</option>
            <option value="fora_padrao">Fora do padrão (sem código)</option>
            <option value="nao_cadastrado">Código ainda não cadastrado</option>
          </select>
          <span className="text-sm text-muted-foreground">{rows.length.toLocaleString("pt-BR")} campanhas</span>
        </div>
        {unlinked.isLoading ? (
          <LoadingBlock />
        ) : rows.length === 0 ? (
          <EmptyState>Todas as campanhas deste filtro têm funil.</EmptyState>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full min-w-[56rem] text-sm">
              <thead className="bg-muted/50 text-left text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Campanha</th>
                  <th className="px-3 py-2 font-medium">Código no nome</th>
                  <th className="px-3 py-2 font-medium">Criada em</th>
                  <th className="px-3 py-2 font-medium">Vincular ao funil</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 300).map((c) => (
                  <tr key={c.campaign_id} className="border-t border-border">
                    <td className="max-w-[34rem] truncate px-3 py-2" title={c.name ?? ""}>{c.name ?? c.campaign_id}</td>
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-muted-foreground">{c.name_code ?? "—"}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{dayBR(c.created_time?.slice(0, 10) ?? null)}</td>
                    <td className="px-3 py-2">
                      <select
                        aria-label={`Vincular ${c.name ?? c.campaign_id}`}
                        value=""
                        disabled={link.isPending}
                        onChange={(e) => e.target.value && link.mutate({ campaignId: c.campaign_id, funnelId: e.target.value })}
                        className="h-9 max-w-[16rem] rounded-md border border-input bg-card px-2 text-sm"
                      >
                        <option value="">Escolher funil…</option>
                        {funnels.map((f) => (
                          <option key={f.funnel_id} value={f.funnel_id}>{f.code}</option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length > 300 && <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground">Mostrando 300 de {rows.length.toLocaleString("pt-BR")}. Use a busca para afunilar.</p>}
          </div>
        )}
      </Panel>
    </CommercialShell>
  );
}
