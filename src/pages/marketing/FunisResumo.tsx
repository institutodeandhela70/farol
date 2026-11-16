import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useWorkspace } from "@/hooks/WorkspaceProvider";
import { CommercialShell, EmptyState, KpiCard, LoadingBlock, Panel, WarnNote } from "@/components/commercial/CommercialUI";
import { axisProps, tooltipStyle } from "@/components/iuli/iuliTheme";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { META_SECTIONS, dec, pct } from "@/lib/metaFormat";
import { formatAxis, formatMoney } from "@/lib/money";
import { DEFAULT_TAX_RATE, useFunnelsSummary, useFunnelTaxRate, useSaveFunnelTaxRate } from "@/lib/funnels";

// Funis · Resumo: investimento e venda de cada funil (produto), por mês. Fase 3 — a venda do funil
// é o ingresso/vaga pago na Hubla e na TMB; a ascensão (mentorias vendidas no evento) entra na Fase 5.

const PRODUCT_ORDER = ["IPM", "DP100K", "IPL", "MXP", "BM26", "VPO", "FA", "KLT", "TTB"];
const PRODUCT_COLOR: Record<string, string> = {
  IPM: "hsl(217 91% 60%)",
  DP100K: "hsl(24 94% 55%)",
  IPL: "hsl(var(--primary))",
  MXP: "hsl(280 70% 60%)",
  BM26: "hsl(0 0% 25%)",
  VPO: "hsl(160 60% 40%)",
  FA: "hsl(45 90% 50%)",
  KLT: "hsl(330 70% 55%)",
  TTB: "hsl(190 70% 45%)",
};
const rank = (p: string) => (PRODUCT_ORDER.includes(p) ? PRODUCT_ORDER.indexOf(p) : PRODUCT_ORDER.length);
const colorOf = (p: string) => PRODUCT_COLOR[p] ?? "hsl(var(--muted-foreground))";
const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]}/${m.slice(2, 4)}`;
const iso = (d: Date) => d.toISOString().slice(0, 10);

function presets() {
  const now = new Date();
  const y = now.getFullYear();
  const first = (back: number) => iso(new Date(Date.UTC(y, now.getMonth() - back, 1)));
  return [
    { label: "Últimos 3 meses", from: first(2), to: iso(now) },
    { label: "Últimos 6 meses", from: first(5), to: iso(now) },
    { label: `Ano de ${y}`, from: `${y}-01-01`, to: iso(now) },
  ];
}

interface ProductAgg {
  product: string;
  spend: number; // sem imposto
  orders: number;
  revenue: number; // venda do funil
  asc: number; // ascensão (contratos vendidos depois do ingresso)
  ascOrders: number;
}

export default function FunisResumo() {
  const { workspace } = useWorkspace();
  const ws = workspace?.id;
  const [from, setFrom] = useState("2026-07-01");
  const [to, setTo] = useState(() => iso(new Date()));
  const summary = useFunnelsSummary(ws, from, to);
  const taxQuery = useFunnelTaxRate(ws);
  const saveTax = useSaveFunnelTaxRate(ws);
  const tax = taxQuery.data ?? DEFAULT_TAX_RATE;
  const [taxDraft, setTaxDraft] = useState<string | null>(null);
  const factor = 1 + tax;

  const { products, months, byProduct, byMonth, unlinkedSpend, unlinkedRevenue, unlinkedAsc, totals } = useMemo(() => {
    const rows = summary.data ?? [];
    const agg = new Map<string, ProductAgg>();
    const monthMap = new Map<string, Record<string, number>>(); // month → { `s:IPM`, `r:IPM` }
    let unlinkedSpend = 0;
    let unlinkedRevenue = 0;
    let unlinkedAsc = 0;
    for (const r of rows) {
      if (!r.product) {
        unlinkedSpend += r.spend;
        unlinkedRevenue += r.revenue;
        unlinkedAsc += r.asc_revenue;
        continue;
      }
      const a = agg.get(r.product) ?? { product: r.product, spend: 0, orders: 0, revenue: 0, asc: 0, ascOrders: 0 };
      a.spend += r.spend;
      a.orders += r.orders;
      a.revenue += r.revenue;
      a.asc += r.asc_revenue;
      a.ascOrders += r.asc_orders;
      agg.set(r.product, a);
      const m = monthMap.get(r.month) ?? {};
      m[`s:${r.product}`] = (m[`s:${r.product}`] ?? 0) + r.spend * factor;
      m[`r:${r.product}`] = (m[`r:${r.product}`] ?? 0) + r.revenue + r.asc_revenue;
      monthMap.set(r.month, m);
    }
    const list = [...agg.values()]
      .filter((a) => a.spend > 0 || a.orders > 0 || a.asc > 0)
      .sort((a, b) => rank(a.product) - rank(b.product) || a.product.localeCompare(b.product));
    const monthsSorted = [...monthMap.keys()].sort();
    return {
      products: list.map((a) => a.product),
      months: monthsSorted,
      byProduct: list,
      byMonth: monthsSorted.map((m) => ({ label: monthLabel(m), ...monthMap.get(m)! })),
      unlinkedSpend,
      unlinkedRevenue,
      unlinkedAsc,
      totals: list.reduce(
        (t, a) => ({ spend: t.spend + a.spend, orders: t.orders + a.orders, revenue: t.revenue + a.revenue, asc: t.asc + a.asc, ascOrders: t.ascOrders + a.ascOrders }),
        { spend: 0, orders: 0, revenue: 0, asc: 0, ascOrders: 0 },
      ),
    };
  }, [summary.data, factor]);

  const spendTotal = totals.spend * factor;
  const fat = totals.revenue + totals.asc;
  const roas = spendTotal > 0 ? fat / spendTotal : null;
  const roasVenda = spendTotal > 0 ? totals.revenue / spendTotal : null;
  const barData = byProduct.map((a) => ({ label: a.product, invest: a.spend * factor, venda: a.revenue, asc: a.asc }));

  const saveTaxDraft = () => {
    if (taxDraft === null) return;
    const v = Number(taxDraft.replace(",", "."));
    if (Number.isFinite(v) && v >= 0 && v < 100) saveTax.mutate(v / 100, { onSuccess: () => setTaxDraft(null) });
  };

  return (
    <CommercialShell
      eyebrow="Marketing"
      sections={META_SECTIONS}
      title="Funis · Resumo"
      description="Investimento em mídia e venda de cada funil. A venda do funil é o ingresso ou vaga pago na Hubla e na TMB."
      filters={
        <div className="flex flex-wrap items-center gap-2">
          {presets().map((p) => (
            <Button key={p.label} variant={from === p.from && to === p.to ? "default" : "outline"} size="sm" onClick={() => { setFrom(p.from); setTo(p.to); }}>
              {p.label}
            </Button>
          ))}
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            De
            <Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="h-9 w-40" />
          </label>
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            Até
            <Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className="h-9 w-40" />
          </label>
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            Imposto sobre a mídia (%)
            <Input
              inputMode="decimal"
              value={taxDraft ?? String((tax * 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 }))}
              onChange={(e) => setTaxDraft(e.target.value)}
              onBlur={saveTaxDraft}
              onKeyDown={(e) => e.key === "Enter" && saveTaxDraft()}
              className="h-9 w-20"
            />
          </label>
        </div>
      }
    >
      {summary.isLoading ? (
        <LoadingBlock />
      ) : byProduct.length === 0 ? (
        <EmptyState>Sem mídia nem vendas de funil neste período. Confira se as campanhas estão vinculadas em Funis · Cadastro.</EmptyState>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <KpiCard label="Investimento em mídia" value={formatMoney(spendTotal)} sub={`com ${pct(tax, 1)} de imposto · ${byProduct.length} funis`} />
            <KpiCard label="Faturamento" value={formatMoney(fat)} sub="venda do funil + ascensão, contratado no período" />
            <KpiCard label="ROAS do marketing" value={roas !== null ? `${dec(roas)}x` : "—"} sub={roasVenda !== null ? `${dec(roasVenda)}x só com a venda do funil` : undefined} tone={roas !== null && roas < 1 ? "warn" : "default"} />
            <KpiCard label="Venda dos funis" value={formatMoney(totals.revenue)} sub={`${totals.orders.toLocaleString("pt-BR")} vendas · ingressos e vagas`} />
            <KpiCard label="Ascensão no evento" value={formatMoney(totals.asc)} sub={`${totals.ascOrders.toLocaleString("pt-BR")} contratos (mentoria Imperium e vagas do desafio)${fat > 0 ? ` · ${pct(totals.asc / fat, 0)} do faturamento` : ""}`} />
          </div>

          {unlinkedSpend > 0 && (
            <WarnNote>
              {formatMoney(unlinkedSpend * factor)} de mídia ({pct(unlinkedSpend / (totals.spend + unlinkedSpend), 0)} do total) está em campanhas sem funil e não entra nas contas acima. {formatMoney(unlinkedRevenue)} de receita
              das vendas pagas e {formatMoney(unlinkedAsc)} de contratos de ascensão também estão sem funil (UTM ausente, negócio sem evento na HubSpot ou origem fora das regras). Vincule as campanhas em Funis · Cadastro.
            </WarnNote>
          )}

          <Panel title="Investimento e faturamento por funil">
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={barData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                  <XAxis dataKey="label" {...axisProps} />
                  <YAxis {...axisProps} width={64} tickFormatter={formatAxis} />
                  <Tooltip formatter={(v: number, name: string) => [formatMoney(v), name]} {...tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: 12 }} iconType="circle" />
                  <Bar dataKey="invest" name="Investimento (com imposto)" fill="hsl(var(--muted-foreground) / 0.55)" maxBarSize={40} radius={[6, 6, 0, 0]} />
                  <Bar dataKey="venda" name="Venda do funil" stackId="fat" fill="hsl(var(--primary))" maxBarSize={40} />
                  <Bar dataKey="asc" name="Ascensão" stackId="fat" fill="hsl(var(--primary) / 0.45)" maxBarSize={40} radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Panel>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <MonthChart title="Investimento por mês" prefix="s" products={products} data={byMonth} sub="Mídia na Meta com imposto, por funil" />
            <MonthChart title="Faturamento por mês" prefix="r" products={products} data={byMonth} sub="Venda do funil + ascensão, por funil" />
          </div>

          <Panel title="Tabela por funil">
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full min-w-[60rem] text-sm">
                <thead className="bg-muted/50 text-left text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-medium">Funil</th>
                    <th className="px-3 py-2 text-right font-medium">Investimento</th>
                    <th className="px-3 py-2 text-right font-medium">Vendas pagas</th>
                    <th className="px-3 py-2 text-right font-medium">Venda do funil</th>
                    <th className="px-3 py-2 text-right font-medium">Ascensão</th>
                    <th className="px-3 py-2 text-right font-medium">Faturamento</th>
                    <th className="px-3 py-2 text-right font-medium">ROAS</th>
                    <th className="px-3 py-2 text-right font-medium">ROAS só venda</th>
                  </tr>
                </thead>
                <tbody>
                  {byProduct.map((a) => {
                    const sp = a.spend * factor;
                    return (
                      <tr key={a.product} className="border-t border-border">
                        <td className="whitespace-nowrap px-3 py-2 font-medium">
                          <span className="mr-2 inline-block size-2.5 rounded-full align-middle" style={{ background: colorOf(a.product) }} />
                          {a.product}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{sp > 0 ? formatMoney(sp) : "—"}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{a.orders.toLocaleString("pt-BR")}</td>
                        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{a.revenue > 0 ? formatMoney(a.revenue) : "—"}</td>
                        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{a.asc > 0 ? formatMoney(a.asc) : "—"}</td>
                        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{a.revenue + a.asc > 0 ? formatMoney(a.revenue + a.asc) : "—"}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{sp > 0 && a.revenue + a.asc > 0 ? `${dec((a.revenue + a.asc) / sp)}x` : "—"}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{sp > 0 && a.revenue > 0 ? `${dec(a.revenue / sp)}x` : "—"}</td>
                      </tr>
                    );
                  })}
                  <tr className="border-t-2 border-border bg-muted/30 font-semibold">
                    <td className="px-3 py-2">Total</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatMoney(spendTotal)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{totals.orders.toLocaleString("pt-BR")}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatMoney(totals.revenue)}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatMoney(totals.asc)}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatMoney(fat)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{roas !== null ? `${dec(roas)}x` : "—"}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{roasVenda !== null ? `${dec(roasVenda)}x` : "—"}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="text-xs text-muted-foreground">
              Investimento: API da Meta, todas as contas, por campanha vinculada ao funil, mais {pct(tax, 1)} de imposto. Venda do funil: faturas pagas da Hubla (Paga) e pedidos efetivados da TMB pelo UTM da campanha, mais as vagas do IPM contratadas por aplicação direta ou NEP
              (contratos ganhos na HubSpot). Ascensão: contratos ganhos na HubSpot vendidos nos eventos (mentoria Imperium nos eventos IPL, MXP e IPM, pela campanha do negócio) e as vagas e mentorias com origem
              DP100K; contrato sem evento, renovação e teste ficam de fora. Valores contratados, não caixa. {months.length > 0 && `Meses: ${monthLabel(months[0])} a ${monthLabel(months[months.length - 1])}.`}
            </p>
          </Panel>
        </>
      )}
    </CommercialShell>
  );
}

function MonthChart({ title, sub, prefix, products, data }: { title: string; sub: string; prefix: "s" | "r"; products: string[]; data: Record<string, number | string>[] }) {
  return (
    <Panel title={title}>
      <p className="-mt-2 text-xs text-muted-foreground">{sub}</p>
      <div className="h-64">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
            <XAxis dataKey="label" {...axisProps} />
            <YAxis {...axisProps} width={64} tickFormatter={formatAxis} />
            <Tooltip formatter={(v: number, name: string) => [formatMoney(v), name]} {...tooltipStyle} />
            <Legend wrapperStyle={{ fontSize: 12 }} iconType="circle" />
            {products.map((p, i) => (
              <Bar key={p} dataKey={`${prefix}:${p}`} name={p} stackId="s" fill={colorOf(p)} maxBarSize={56} radius={i === products.length - 1 ? [6, 6, 0, 0] : [0, 0, 0, 0]} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Panel>
  );
}
