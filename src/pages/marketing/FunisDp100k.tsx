import { useMemo, useState, type ReactNode } from "react";
import { useWorkspace } from "@/hooks/WorkspaceProvider";
import { CommercialShell, EmptyState, KpiCard, LoadingBlock, Panel, WarnNote } from "@/components/commercial/CommercialUI";
import { Input } from "@/components/ui/input";
import { META_SECTIONS, dec, int, pct } from "@/lib/metaFormat";
import { formatMoney } from "@/lib/money";
import { DEFAULT_TAX_RATE, useDp100kOverview, useFunnelTaxRate } from "@/lib/funnels";

// Funis · DP100K: o desafio de ingressos de ponta a ponta — anúncio, ingresso, vaga do IPM vendida no desafio
// e mentoria Imperium no evento, atribuídas ao DP100K pela origem do negócio na HubSpot (funil = DP100K).
// MQL por renda não existe aqui: a pesquisa do DP100K não chega ao FAROL.

const MONTHS = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
const monthLabel = (m: string) => MONTHS[Number(m.slice(5, 7)) - 1] ?? m;
const ratio = (a: number, b: number) => (b > 0 ? a / b : null);
const money = (v: number | null) => (v === null ? "—" : formatMoney(v));
const Note = ({ children }: { children: ReactNode }) => <p className="text-xs text-muted-foreground">{children}</p>;

function defaultRange() {
  const now = new Date();
  const start = new Date(Date.UTC(now.getFullYear(), now.getMonth() - 3, 1));
  const end = new Date(Date.UTC(now.getFullYear(), now.getMonth() + 1, 0));
  return { from: start.toISOString().slice(0, 10), to: end.toISOString().slice(0, 10) };
}

export default function FunisDp100k() {
  const { workspace } = useWorkspace();
  const ws = workspace?.id;
  const tax = useFunnelTaxRate(ws).data ?? DEFAULT_TAX_RATE;
  const factor = 1 + tax;
  const range = useMemo(defaultRange, []);
  const [from, setFrom] = useState(range.from);
  const [to, setTo] = useState(range.to);
  const query = useDp100kOverview(ws, from, to);
  const rows = query.data ?? [];

  const t = useMemo(() => {
    const sum = (k: "spend" | "impressions" | "link_clicks" | "leads" | "orders" | "revenue" | "vaga_orders" | "vaga_revenue" | "ment_orders" | "ment_revenue") => rows.reduce((s, r) => s + r[k], 0);
    return {
      spend: sum("spend") * factor, impressions: sum("impressions"), clicks: sum("link_clicks"), leads: sum("leads"),
      orders: sum("orders"), revenue: sum("revenue"),
      vagaOrders: sum("vaga_orders"), vagaRevenue: sum("vaga_revenue"), mentOrders: sum("ment_orders"), mentRevenue: sum("ment_revenue"),
    };
  }, [rows, factor]);

  const roasTicket = ratio(t.revenue, t.spend);
  const asc = t.vagaRevenue + t.mentRevenue;
  const roasTotal = ratio(t.revenue + asc, t.spend);
  const cpi = ratio(t.spend, t.orders);

  return (
    <CommercialShell
      eyebrow="Marketing"
      sections={META_SECTIONS}
      title="Funis · DP100K"
      description="O Desafio Palestrante 100K de ponta a ponta, do anúncio à mentoria Imperium."
    >
      <div className="space-y-6">
        <Panel title="Período">
          <div className="flex flex-wrap items-end gap-3">
            <label className="space-y-1 text-xs text-muted-foreground">
              De
              <Input type="date" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} className="h-9 w-40" />
            </label>
            <label className="space-y-1 text-xs text-muted-foreground">
              Até
              <Input type="date" value={to} onChange={(e) => e.target.value && setTo(e.target.value)} className="h-9 w-40" />
            </label>
          </div>
          <Note>Mídia: campanhas dos funis DP100K do cadastro, mais {pct(tax, 1)} de imposto. Ingressos: faturas pagas da Hubla e pedidos efetivados da TMB com a UTM do funil.</Note>
        </Panel>

        {query.isLoading ? (
          <LoadingBlock />
        ) : rows.length === 0 ? (
          <EmptyState>Sem mídia, ingressos nem ascensão do DP100K no período. Confira se os funis DP100K estão cadastrados em Funis · Cadastro.</EmptyState>
        ) : (
          <>
            <Panel title="1. Ascensão para o IPM e a Mentoria Imperium">
              {t.orders > 0 && t.vagaOrders === 0 ? <WarnNote>Nenhuma vaga do IPM com origem DP100K no período.</WarnNote> : null}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <KpiCard label="Vagas IPM no desafio" value={int(t.vagaOrders)} sub={`${formatMoney(t.vagaRevenue)} contratado`} />
                <KpiCard label="Mentorias Imperium" value={int(t.mentOrders)} sub={`${formatMoney(t.mentRevenue)} contratado`} />
                <KpiCard label="Ingresso → IPM" value={t.orders > 0 ? pct(t.vagaOrders / t.orders, 2) : "—"} sub={`${int(t.vagaOrders)} vagas ÷ ${int(t.orders)} ingressos`} />
                <KpiCard label="Ascensão total" value={formatMoney(asc)} sub="vagas + mentorias, origem DP100K" />
              </div>
            </Panel>

            <Panel title="2. Resultado do funil">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <KpiCard label="Ingressos vendidos" value={int(t.orders)} sub={t.orders > 0 ? `ticket médio ${formatMoney(t.revenue / t.orders)}` : undefined} />
                <KpiCard label="Receita de ingressos" value={formatMoney(t.revenue)} sub="faturas pagas" />
                <KpiCard label="Investimento em mídia" value={formatMoney(t.spend)} sub={`com ${pct(tax, 1)} de imposto`} />
                <KpiCard label="ROAS do ingresso" value={roasTicket !== null ? `${dec(roasTicket)}x` : "—"} sub={roasTicket !== null && roasTicket < 1 ? "não paga a mídia" : undefined} tone={roasTicket !== null && roasTicket < 1 ? "warn" : "default"} />
                <KpiCard label="ROAS com ascensão" value={roasTotal !== null ? `${dec(roasTotal)}x` : "—"} sub={`custo por ingresso ${money(cpi)}`} />
              </div>
            </Panel>

            <Panel title="3. Funil de ponta a ponta">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
                <Stage n={1} title="Anúncio" sub="Meta">
                  <Metric big={int(t.impressions)} label="impressões" />
                  <Metric label="Investimento" value={formatMoney(t.spend)} />
                  <Metric label="CPM" value={money(ratio(t.spend * 1000, t.impressions))} />
                  <Metric label="CTR do link" value={t.impressions > 0 ? pct(t.clicks / t.impressions, 2) : "—"} />
                </Stage>
                <Stage n={2} title="Ingresso" sub="Hubla e TMB">
                  <Metric big={int(t.orders)} label="ingressos pagos" />
                  <Metric label="Receita" value={formatMoney(t.revenue)} />
                  <Metric label="Custo por ingresso" value={money(cpi)} />
                  <Metric label="Cliques → ingresso" value={t.clicks > 0 ? pct(t.orders / t.clicks, 1) : "—"} />
                </Stage>
                <Stage n={3} title="Venda IPM" sub="vaga vendida no desafio">
                  <Metric big={int(t.vagaOrders)} label="vagas IPM" />
                  <Metric label="Faturamento" value={formatMoney(t.vagaRevenue)} />
                  <Metric label="Custo por vaga" value={money(ratio(t.spend, t.vagaOrders))} />
                </Stage>
                <Stage n={4} title="Mentoria Imperium" sub="no evento, origem DP100K">
                  <Metric big={int(t.mentOrders)} label="vendidas" />
                  <Metric label="Faturamento" value={formatMoney(t.mentRevenue)} />
                  <Metric label="Retorno total" value={roasTotal !== null ? `${dec(roasTotal)}x` : "—"} />
                </Stage>
              </div>
              <Note>MQL por renda indisponível: a pesquisa do DP100K ainda não está ligada ao FAROL.</Note>
            </Panel>

            <Panel title="4. Evolução por mês">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[40rem] text-sm">
                  <thead>
                    <tr className="border-b text-xs text-muted-foreground">
                      <th className="px-3 py-2 text-left font-medium">Mês</th>
                      <th className="px-3 py-2 text-right font-medium">Investimento</th>
                      <th className="px-3 py-2 text-right font-medium">Ingressos</th>
                      <th className="px-3 py-2 text-right font-medium">Custo por ingresso</th>
                      <th className="px-3 py-2 text-right font-medium">Receita</th>
                      <th className="px-3 py-2 text-right font-medium">Vagas IPM</th>
                      <th className="px-3 py-2 text-right font-medium">Mentorias</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => {
                      const sp = r.spend * factor;
                      return (
                        <tr key={r.month} className="border-b last:border-0">
                          <td className="px-3 py-2">{monthLabel(r.month)}</td>
                          <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{sp > 0 ? formatMoney(sp) : "—"}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{int(r.orders)}</td>
                          <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{money(ratio(sp, r.orders))}</td>
                          <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatMoney(r.revenue)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{int(r.vaga_orders)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{int(r.ment_orders)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Note>
                Vagas e mentorias: contratos ganhos na HubSpot com origem (propriedade funil) DP100K, no mês do contrato; contrato de renovação, teste e valor zero ficam de fora. O dev pode estar sem as vendas
                mais recentes da Hubla.
              </Note>
            </Panel>
          </>
        )}
      </div>
    </CommercialShell>
  );
}

function Stage({ n, title, sub, children }: { n: number; title: string; sub: string; children: ReactNode }) {
  return (
    <div className="space-y-2 rounded-lg border p-4">
      <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Etapa {n}</p>
      <div>
        <p className="font-semibold">{title}</p>
        <p className="text-xs text-muted-foreground">{sub}</p>
      </div>
      {children}
    </div>
  );
}

function Metric({ big, label, value }: { big?: string; label: string; value?: string }) {
  if (big) {
    return (
      <div>
        <p className="text-2xl font-bold tabular-nums">{big}</p>
        <p className="text-xs text-muted-foreground">{label}</p>
      </div>
    );
  }
  return (
    <div className="flex items-baseline justify-between gap-2 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium tabular-nums">{value}</span>
    </div>
  );
}
