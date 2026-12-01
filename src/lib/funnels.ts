import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";

// Cadastro de funis (migration 20261113000000). A chave é o código do funil — primeiro colchete
// do nome da campanha, conforme o guia de nomenclatura. Override manual vence o vínculo automático.

export interface FunnelOverviewRow {
  funnel_id: string;
  code: string;
  product: string;
  kind: "Fp" | "Le" | "other";
  number: number | null;
  name: string;
  city: string | null;
  status: "planejado" | "ativo" | "encerrado";
  campaigns: number;
  auto_links: number;
  manual_links: number;
  spend: number;
  first_day: string | null;
  last_day: string | null;
}

export interface UnlinkedCampaign {
  campaign_id: string;
  account_id: string;
  name: string | null;
  effective_status: string | null;
  created_time: string | null;
  name_code: string | null;
}

export const KIND_LABEL: Record<FunnelOverviewRow["kind"], string> = { Fp: "Perpétuo / venda", Le: "Lançamento / captação", other: "Outro" };

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));

export function useFunnelsOverview(ws: string | undefined) {
  return useQuery({
    queryKey: ["funnels-overview", ws],
    enabled: !!ws,
    queryFn: async (): Promise<FunnelOverviewRow[]> => {
      const { data, error } = await supabase.rpc("funnels_overview", { p_workspace_id: ws });
      if (error) throw error;
      return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
        ...(r as unknown as FunnelOverviewRow),
        campaigns: num(r.campaigns),
        auto_links: num(r.auto_links),
        manual_links: num(r.manual_links),
        spend: num(r.spend),
      }));
    },
  });
}

export function useUnlinkedCampaigns(ws: string | undefined) {
  return useQuery({
    queryKey: ["funnels-unlinked", ws],
    enabled: !!ws,
    queryFn: async (): Promise<UnlinkedCampaign[]> => {
      const { data, error } = await supabase
        .from("meta_campaign_funnel_v")
        .select("campaign_id, account_id, name, effective_status, created_time, name_code")
        .eq("workspace_id", ws!)
        .is("funnel_id", null)
        .order("created_time", { ascending: false, nullsFirst: false })
        .limit(2000);
      if (error) throw error;
      return (data ?? []) as UnlinkedCampaign[];
    },
  });
}

export interface FunnelResultRow {
  funnel_id: string | null;
  code: string | null;
  spend: number;
  orders: number;
  revenue: number;
  deals_won: number;
  deals_value: number;
}

/** Resultado por funil no período (dias de São Paulo). funnel_id null = vendas/mídia sem funil. */
export function useFunnelsResults(ws: string | undefined, from: string, to: string) {
  return useQuery({
    queryKey: ["funnels-results", ws, from, to],
    enabled: !!ws && !!from && !!to,
    queryFn: async (): Promise<FunnelResultRow[]> => {
      const { data, error } = await supabase.rpc("funnels_results", { p_workspace_id: ws, p_from: from, p_to: to });
      if (error) throw error;
      return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
        funnel_id: (r.funnel_id as string | null) ?? null,
        code: (r.code as string | null) ?? null,
        spend: num(r.spend),
        orders: num(r.orders),
        revenue: num(r.revenue),
        deals_won: num(r.deals_won),
        deals_value: num(r.deals_value),
      }));
    },
  });
}

export interface FunnelSummaryRow {
  month: string; // AAAA-MM-01
  product: string | null; // null = sem funil
  spend: number; // Meta, sem imposto
  orders: number; // vendas pagas (Hubla/TMB) + vagas do IPM contratadas
  revenue: number;
  asc_orders: number; // ascensão: mentorias no evento / vagas do IPM vendidas no desafio
  asc_revenue: number;
}

/** Mídia, vendas pagas e receita por mês e produto (aba Resumo). */
export function useFunnelsSummary(ws: string | undefined, from: string, to: string) {
  return useQuery({
    queryKey: ["funnels-summary", ws, from, to],
    enabled: !!ws && !!from && !!to,
    queryFn: async (): Promise<FunnelSummaryRow[]> => {
      const { data, error } = await supabase.rpc("funnels_summary", { p_workspace_id: ws, p_from: from, p_to: to });
      if (error) throw error;
      return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
        month: String(r.month),
        product: (r.product as string | null) ?? null,
        spend: num(r.spend),
        orders: num(r.orders),
        revenue: num(r.revenue),
        asc_orders: num(r.asc_orders),
        asc_revenue: num(r.asc_revenue),
      }));
    },
  });
}

export interface IplAscension {
  orders: number;
  revenue: number;
  paid_in: number;
  last_day: string | null;
}

/** Mentorias vendidas no evento da edição (campanha IPL-EpNN no negócio) e entrada recebida na IULI. */
export function useIplAscension(ws: string | undefined, fpCode: string | undefined) {
  return useQuery({
    queryKey: ["ipl-ascension", ws, fpCode],
    enabled: !!ws && !!fpCode,
    queryFn: async (): Promise<IplAscension> => {
      const { data, error } = await supabase.rpc("ipl_ascension", { p_workspace_id: ws, p_funnel_code: fpCode });
      if (error) throw error;
      const r = ((data ?? [])[0] ?? {}) as Record<string, unknown>;
      return { orders: num(r.orders), revenue: num(r.revenue), paid_in: num(r.paid_in), last_day: (r.last_day as string | null) ?? null };
    },
  });
}

// ---------------------------------------------------------------------------
// IPM — turma (migration 20261113050000): mídia, vagas, mentorias e funil comercial da HubSpot
// ---------------------------------------------------------------------------

export interface IpmTurma {
  months: { month: string; spend: number; impressions: number; link_clicks: number; leads: number }[];
  first_day: string | null;
  last_day: string | null;
  vagas: { orders: number; revenue: number };
  mentorias: { orders: number; revenue: number; paid_in: number };
}

export function useIpmTurma(ws: string | undefined, code: string | undefined, from: string, to: string, eventFrom: string, eventTo: string) {
  return useQuery({
    queryKey: ["ipm-turma", ws, code, from, to, eventFrom, eventTo],
    enabled: !!ws && !!code && !!from && !!to && !!eventFrom && !!eventTo,
    queryFn: async (): Promise<IpmTurma> => {
      const { data, error } = await supabase.rpc("ipm_turma", { p_workspace_id: ws, p_funnel_code: code, p_from: from, p_to: to, p_event_from: eventFrom, p_event_to: eventTo });
      if (error) throw error;
      const d = (data ?? {}) as Record<string, any>;
      return {
        months: (d.months ?? []).map((m: Record<string, unknown>) => ({ month: String(m.month), spend: num(m.spend), impressions: num(m.impressions), link_clicks: num(m.link_clicks), leads: num(m.leads) })),
        first_day: d.first_day ?? null,
        last_day: d.last_day ?? null,
        vagas: { orders: num(d.vagas?.orders), revenue: num(d.vagas?.revenue) },
        mentorias: { orders: num(d.mentorias?.orders), revenue: num(d.mentorias?.revenue), paid_in: num(d.mentorias?.paid_in) },
      };
    },
  });
}

export interface IpmCommercialRow {
  month: string;
  sdr_entered: number;
  sdr_qualified: number;
  sdr_handoff: number;
  sdr_discarded: number;
  sdr_no_contact: number;
  sdr_in_contact: number;
  meetings: number;
  no_show: number;
  attended: number;
  won: number;
  lost: number;
  pending: number;
}

/** Funil comercial do IPM por mês de entrada (SDR e closer). paidOnly = só tráfego pago da campanha do funil. */
export function useIpmCommercial(ws: string | undefined, code: string | undefined, from: string, paidOnly: boolean) {
  return useQuery({
    queryKey: ["ipm-commercial", ws, code, from, paidOnly],
    enabled: !!ws && !!code && !!from,
    queryFn: async (): Promise<IpmCommercialRow[]> => {
      const { data, error } = await supabase.rpc("ipm_commercial", { p_workspace_id: ws, p_funnel_code: code, p_from: from, p_paid_only: paidOnly });
      if (error) throw error;
      return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
        month: String(r.month),
        sdr_entered: num(r.sdr_entered), sdr_qualified: num(r.sdr_qualified), sdr_handoff: num(r.sdr_handoff), sdr_discarded: num(r.sdr_discarded),
        sdr_no_contact: num(r.sdr_no_contact), sdr_in_contact: num(r.sdr_in_contact),
        meetings: num(r.meetings), no_show: num(r.no_show), attended: num(r.attended), won: num(r.won), lost: num(r.lost), pending: num(r.pending),
      }));
    },
  });
}

// ---------------------------------------------------------------------------
// DP100K (migration 20261113070000): mídia, ingressos e ascensão por mês
// ---------------------------------------------------------------------------

export interface Dp100kMonth {
  month: string;
  spend: number;
  impressions: number;
  link_clicks: number;
  leads: number;
  orders: number;
  revenue: number;
  vaga_orders: number;
  vaga_revenue: number;
  ment_orders: number;
  ment_revenue: number;
}

export function useDp100kOverview(ws: string | undefined, from: string, to: string) {
  return useQuery({
    queryKey: ["dp100k-overview", ws, from, to],
    enabled: !!ws && !!from && !!to,
    queryFn: async (): Promise<Dp100kMonth[]> => {
      const { data, error } = await supabase.rpc("dp100k_overview", { p_workspace_id: ws, p_from: from, p_to: to });
      if (error) throw error;
      return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
        month: String(r.month), spend: num(r.spend), impressions: num(r.impressions), link_clicks: num(r.link_clicks), leads: num(r.leads),
        orders: num(r.orders), revenue: num(r.revenue), vaga_orders: num(r.vaga_orders), vaga_revenue: num(r.vaga_revenue),
        ment_orders: num(r.ment_orders), ment_revenue: num(r.ment_revenue),
      }));
    },
  });
}

export const DEFAULT_TAX_RATE = 0.125;

/** Imposto sobre a mídia da Meta (padrão 12,5%). */
export function useFunnelTaxRate(ws: string | undefined) {
  return useQuery({
    queryKey: ["funnel-tax-rate", ws],
    enabled: !!ws,
    queryFn: async (): Promise<number> => {
      const { data, error } = await supabase.from("funnel_settings").select("tax_rate").eq("workspace_id", ws!).maybeSingle();
      if (error) throw error;
      return data ? Number(data.tax_rate) : DEFAULT_TAX_RATE;
    },
  });
}

export function useSaveFunnelTaxRate(ws: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (rate: number) => {
      // workspace_id é a própria chave de conflito, então o upsert é seguro aqui.
      const { error } = await supabase.from("funnel_settings").upsert({ workspace_id: ws!, tax_rate: rate, updated_at: new Date().toISOString() }, { onConflict: "workspace_id" });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["funnel-tax-rate", ws] }),
  });
}

// ---------------------------------------------------------------------------
// IPL — uma edição por cidade (RPC ipl_edition, migration 20261113030000)
// ---------------------------------------------------------------------------

export interface IplGoals {
  seat_goal?: number; // meta de cadeiras
  goal_date?: string; // data-limite da meta (AAAA-MM-DD)
  event_start?: string;
  event_end?: string;
  attendance?: number; // 0–1, % de presença prevista
  upsell_rate?: number; // 0–1, % dos presentes que compram mentoria
  upsell_ticket?: number; // R$ por mentoria
  lead_goal?: number; // meta de leads da captação
}

export interface IplStageMedia {
  spend: number;
  impressions: number;
  reach: number;
  link_clicks: number;
  lpv: number;
  leads: number;
  initiate_checkouts: number;
  first_day: string | null;
  last_day: string | null;
}

export type IplFront = "meteorico" | "anuncios" | "disparo" | "outros" | "upgrade";

export interface IplEdition {
  fp: { id: string; code: string; name: string; goals: IplGoals };
  le: { id: string; code: string } | null;
  media: Partial<Record<"antecipacao" | "captacao" | "venda_direta", IplStageMedia>>;
  fronts: { front: IplFront; orders: number; chairs: number; revenue: number; first_day: string | null }[];
  daily: { day: string; chairs: number }[];
  tickets: IplTicketKindRow[];
}

export type IplTicketKind = "individual" | "duas_cadeiras" | "segunda_cadeira" | "vip";

export interface IplTicketKindRow {
  kind: IplTicketKind;
  orders: number;
  chairs: number;
  revenue: number;
  first_day: string | null;
  offers: { offer: string; orders: number; revenue: number }[];
}

const toStage = (m: Record<string, unknown>): IplStageMedia => ({
  spend: num(m.spend),
  impressions: num(m.impressions),
  reach: num(m.reach),
  link_clicks: num(m.link_clicks),
  lpv: num(m.lpv),
  leads: num(m.leads),
  initiate_checkouts: num(m.initiate_checkouts),
  first_day: (m.first_day as string | null) ?? null,
  last_day: (m.last_day as string | null) ?? null,
});

export function useIplEdition(ws: string | undefined, city: string | null) {
  return useQuery({
    queryKey: ["ipl-edition", ws, city],
    enabled: !!ws && !!city,
    queryFn: async (): Promise<IplEdition | null> => {
      const { data, error } = await supabase.rpc("ipl_edition", { p_workspace_id: ws, p_city: city });
      if (error) throw error;
      if (!data) return null;
      const d = data as Record<string, any>;
      const media: IplEdition["media"] = {};
      for (const k of ["antecipacao", "captacao", "venda_direta"] as const) if (d.media?.[k]) media[k] = toStage(d.media[k]);
      return {
        fp: { id: d.fp.id, code: d.fp.code, name: d.fp.name, goals: (d.fp.goals ?? {}) as IplGoals },
        le: d.le ?? null,
        media,
        fronts: (d.fronts ?? []).map((f: Record<string, unknown>) => ({ front: f.front as IplFront, orders: num(f.orders), chairs: num(f.chairs), revenue: num(f.revenue), first_day: (f.first_day as string | null) ?? null })),
        daily: (d.daily ?? []).map((x: Record<string, unknown>) => ({ day: String(x.day), chairs: num(x.chairs) })),
        tickets: (d.tickets ?? []).map((t: Record<string, any>) => ({
          kind: t.kind as IplTicketKind,
          orders: num(t.orders),
          chairs: num(t.chairs),
          revenue: num(t.revenue),
          first_day: (t.first_day as string | null) ?? null,
          offers: (t.offers ?? []).map((o: Record<string, unknown>) => ({ offer: String(o.offer ?? ""), orders: num(o.orders), revenue: num(o.revenue) })),
        })),
      };
    },
  });
}

export function useSaveFunnelGoals(ws: string | undefined, city: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ funnelId, goals }: { funnelId: string; goals: IplGoals }) => {
      const { error } = await supabase.rpc("funnel_set_goals", { p_funnel_id: funnelId, p_goals: goals });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["ipl-edition", ws, city] }),
  });
}

function useInvalidate(ws: string | undefined) {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ["funnels-overview", ws] });
    qc.invalidateQueries({ queryKey: ["funnels-unlinked", ws] });
  };
}

/** Importa os funis de 2026 do guia ou cadastra os códigos encontrados nas campanhas. Devolve quantos foram criados. */
export function useFunnelRegistration(ws: string | undefined) {
  const invalidate = useInvalidate(ws);
  return useMutation({
    mutationFn: async (kind: "seed" | "found"): Promise<number> => {
      const fn = kind === "seed" ? "funnels_seed_2026" : "funnels_register_missing";
      const { data, error } = await supabase.rpc(fn, { p_workspace_id: ws });
      if (error) throw error;
      return Number(data ?? 0);
    },
    onSuccess: invalidate,
  });
}

/** Vínculo manual campanha → funil (funnelId null remove o override). Sem upsert: apaga e insere. */
export function useLinkCampaign(ws: string | undefined) {
  const invalidate = useInvalidate(ws);
  return useMutation({
    mutationFn: async ({ campaignId, funnelId }: { campaignId: string; funnelId: string | null }) => {
      const del = await supabase.from("funnel_campaign_overrides").delete().eq("workspace_id", ws!).eq("campaign_id", campaignId);
      if (del.error) throw del.error;
      if (funnelId) {
        const ins = await supabase.from("funnel_campaign_overrides").insert({ workspace_id: ws!, campaign_id: campaignId, funnel_id: funnelId });
        if (ins.error) throw ins.error;
      }
    },
    onSuccess: invalidate,
  });
}
