import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useWorkspace } from "@/hooks/WorkspaceProvider";
import { CommercialShell, EmptyState, KpiCard, LoadingBlock, Panel, WarnNote } from "@/components/commercial/CommercialUI";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { META_SECTIONS, dec, int, pct } from "@/lib/metaFormat";
import { formatMoney } from "@/lib/money";
import { DEFAULT_TAX_RATE, useFunnelsOverview, useFunnelTaxRate, useIpmCommercial, useIpmTurma, type IpmCommercialRow } from "@/lib/funnels";
import { cn } from "@/lib/utils";

// Funis · IPM: uma turma do Imersão Palcos Milionários de ponta a ponta — anúncio, lead, vaga vendida,
// evento e mentoria — mais o funil comercial da HubSpot (SDR e closer).
// MQL por renda ainda não existe aqui: o formulário do IPM não grava a renda no HubSpot.

const MONTHS = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
const monthLabel = (m: string) => MONTHS[Number(m.slice(5, 7)) - 1] ?? m;
const monthEnd = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
};
const ratio = (a: number, b: number) => (b > 0 ? a / b : null);
const money = (v: number | null) => (v === null ? "—" : formatMoney(v));
const Note = ({ children }: { children: ReactNode }) => <p className="text-xs text-muted-foreground">{children}</p>;

export default function FunisIpm() {
  const { workspace } = useWorkspace();
  const ws = workspace?.id;
  const overview = useFunnelsOverview(ws);
  const tax = useFunnelTaxRate(ws).data ?? DEFAULT_TAX_RATE;

  const turmas = useMemo(
    () => (overview.data ?? []).filter((f) => f.product === "IPM" && f.kind === "Fp").sort((a, b) => (b.last_day ?? "").localeCompare(a.last_day ?? "") || (b.number ?? 0) - (a.number ?? 0)),
    [overview.data],
  );
  const [code, setCode] = useState<string | null>(null);
  useEffect(() => {
    if (!code && turmas.length > 0) setCode(turmas[0].code);
  }, [code, turmas]);
  const turma = turmas.find((t) => t.code === code) ?? null;

  return (
    <CommercialShell
      eyebrow="Marketing"
      sections={META_SECTIONS}
      title="Funis · IPM"
      description="Uma turma do Imersão Palcos Milionários de ponta a ponta, do anúncio à mentoria."
      filters={
        turmas.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Turma">
            {turmas.map((t) => (
              <Button key={t.funnel_id} size="sm" variant={t.code === code ? "default" : "outline"} onClick={() => setCode(t.code)}>
                {t.code}
              </Button>
            ))}
          </div>
        ) : undefined
      }
    >
      {overview.isLoading ? (
        <LoadingBlock />
      ) : turmas.length === 0 ? (
        <EmptyState>Nenhum funil do IPM cadastrado. Importe os funis do guia em Funis · Cadastro.</EmptyState>
      ) : turma ? (
        <Turma key={turma.code} ws={ws} code={turma.code} tax={tax} />
      ) : null}
    </CommercialShell>
  );
}

// Um funil IPM-Fp roda o ano todo e atende várias turmas: o ciclo padrão é o do evento do mês passado,
// com captação de dois meses antes até o dia 16 do mês do evento (editável).
function defaultCycle() {
  const now = new Date();
  const ev = new Date(Date.UTC(now.getFullYear(), now.getMonth() - 1, 1));
  const start = new Date(Date.UTC(ev.getUTCFullYear(), ev.getUTCMonth() - 2, 1));
  const ym = (d: Date) => d.toISOString().slice(0, 7);
  return { from: `${ym(start)}-01`, to: `${ym(ev)}-16`, eventMonth: ym(ev) };
}

function Turma({ ws, code, tax }: { ws: string | undefined; code: string; tax: number }) {
  const factor = 1 + tax;
  const cycle = useMemo(defaultCycle, []);
  const [from, setFrom] = useState(cycle.from);
  const [to, setTo] = useState(cycle.to);
  const [eventMonth, setEventMonth] = useState(cycle.eventMonth);
  const [paidOnly, setPaidOnly] = useState(true);

  const turma = useIpmTurma(ws, code, from, to, `${eventMonth}-01`, monthEnd(eventMonth));
  const commercial = useIpmCommercial(ws, code, `${from.slice(0, 7)}-01`, paidOnly);
  const t = turma.data;

  const total = useMemo(() => {
    const m = t?.months ?? [];
    return {
      spend: m.reduce((s, x) => s + x.spend, 0) * factor,
      impressions: m.reduce((s, x) => s + x.impressions, 0),
      clicks: m.reduce((s, x) => s + x.link_clicks, 0),
      leads: m.reduce((s, x) => s + x.leads, 0),
    };
  }, [t, factor]);
  const spendByMonth = useMemo(() => new Map((t?.months ?? []).map((m) => [m.month.slice(0, 7), m.spend * factor])), [t, factor]);

  const vagas = t?.vagas ?? { orders: 0, revenue: 0 };
  const ment = t?.mentorias ?? { orders: 0, revenue: 0, paid_in: 0 };
  const roas = ratio(vagas.revenue, total.spend);
  const roasTotal = ratio(vagas.revenue + ment.revenue, total.spend);
  const cac = ratio(total.spend, vagas.orders);

  return (
    <div className="space-y-6">
      <Panel title="Período da turma">
        <div className="flex flex-wrap items-end gap-3">
          <label className="space-y-1 text-xs text-muted-foreground">
            Captação de
            <Input type="date" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} className="h-9 w-40" />
          </label>
          <label className="space-y-1 text-xs text-muted-foreground">
            até
            <Input type="date" value={to} onChange={(e) => e.target.value && setTo(e.target.value)} className="h-9 w-40" />
          </label>
          <label className="space-y-1 text-xs text-muted-foreground">
            Mês do evento
            <Input type="month" value={eventMonth} onChange={(e) => e.target.value && setEventMonth(e.target.value)} className="h-9 w-40" />
          </label>
        </div>
        <Note>
          Mídia: campanhas [{code}] da Meta no período, mais {pct(tax, 1)} de imposto. Vagas e mentorias: negócios ganhos na HubSpot no mês do evento.
        </Note>
      </Panel>

      {turma.isLoading ? (
        <LoadingBlock />
      ) : (
        <>
          <Panel title="1. Ascensão para a Mentoria Imperium">
            {ment.orders === 0 ? (
              <WarnNote>Nenhuma mentoria vendida no evento IPM deste mês na HubSpot (negócio com a campanha do evento e origem aplicação direta, NEP ou Nova Era).</WarnNote>
            ) : null}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <KpiCard label="Mentorias vendidas" value={int(ment.orders)} sub="no evento da turma" />
              <KpiCard label="Faturamento Imperium" value={formatMoney(ment.revenue)} sub="contratado" />
              <KpiCard label="Entrada recebida" value={formatMoney(ment.paid_in)} sub="recebimentos da IULI ligados ao negócio" />
              <KpiCard label="Mentorias por vaga" value={vagas.orders > 0 ? pct(ment.orders / vagas.orders, 0) : "—"} sub={`${int(ment.orders)} mentorias ÷ ${int(vagas.orders)} vagas`} />
            </div>
          </Panel>

          <Panel title="2. Resultado da turma">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <KpiCard label="Vagas IPM vendidas" value={int(vagas.orders)} sub={vagas.orders > 0 ? `funil pago (aplicação direta) · ticket ${formatMoney(vagas.revenue / vagas.orders)}` : "funil pago (aplicação direta)"} />
              <KpiCard label="Faturamento das vagas" value={formatMoney(vagas.revenue)} sub="contratado" />
              <KpiCard label="Investimento em mídia" value={formatMoney(total.spend)} sub={`com ${pct(tax, 1)} de imposto`} />
              <KpiCard label="ROAS" value={roas !== null ? `${dec(roas)}x` : "—"} sub={roasTotal !== null ? `${dec(roasTotal)}x com a mentoria` : undefined} tone={roas !== null && roas < 1 ? "warn" : "default"} />
              <KpiCard label="CAC" value={money(cac)} sub="investimento ÷ vagas" />
            </div>
          </Panel>

          <Panel title="3. Funil de ponta a ponta">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
              <Stage n={1} title="Anúncio" sub="Meta">
                <Metric big={int(total.impressions)} label="impressões" />
                <Metric label="Investimento" value={formatMoney(total.spend)} />
                <Metric label="CPM" value={money(ratio(total.spend * 1000, total.impressions))} />
                <Metric label="CTR do link" value={total.impressions > 0 ? pct(total.clicks / total.impressions, 2) : "—"} />
              </Stage>
              <Stage n={2} title="Lead" sub="conversões de lead da Meta">
                <Metric big={int(total.leads)} label="leads" />
                <Metric label="CPL" value={money(ratio(total.spend, total.leads))} />
                <Metric label="Cliques → lead" value={total.clicks > 0 ? pct(total.leads / total.clicks, 1) : "—"} />
                <Note>MQL por renda indisponível: a renda do formulário não chega ao HubSpot nem à Meta.</Note>
              </Stage>
              <Stage n={3} title="Venda IPM" sub="aplicação direta">
                <Metric big={int(vagas.orders)} label="vagas" />
                <Metric label="Faturamento" value={formatMoney(vagas.revenue)} />
                <Metric label="CAC" value={money(cac)} />
                <Metric label="ROAS" value={roas !== null ? `${dec(roas)}x` : "—"} />
              </Stage>
              <Stage n={4} title="Mentoria Imperium" sub="no evento">
                <Metric big={int(ment.orders)} label="vendidas" />
                <Metric label="Faturamento" value={formatMoney(ment.revenue)} />
                <Metric label="Entrada" value={formatMoney(ment.paid_in)} />
                <Metric label="ROAS total" value={roasTotal !== null ? `${dec(roasTotal)}x` : "—"} />
              </Stage>
            </div>
          </Panel>

          <Panel title="4. Evolução por mês da captação">
            {(t?.months ?? []).length === 0 ? (
              <EmptyState>Sem mídia das campanhas [{code}] no período.</EmptyState>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[32rem] text-sm">
                  <thead>
                    <tr className="border-b text-xs text-muted-foreground">
                      <th className="px-3 py-2 text-left font-medium">Mês</th>
                      <th className="px-3 py-2 text-right font-medium">Investimento</th>
                      <th className="px-3 py-2 text-right font-medium">Leads</th>
                      <th className="px-3 py-2 text-right font-medium">CPL</th>
                      <th className="px-3 py-2 text-right font-medium">CPM</th>
                      <th className="px-3 py-2 text-right font-medium">CTR</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(t?.months ?? []).map((m) => {
                      const sp = m.spend * factor;
                      return (
                        <tr key={m.month} className="border-b last:border-0">
                          <td className="px-3 py-2">{monthLabel(m.month)}</td>
                          <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatMoney(sp)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{int(m.leads)}</td>
                          <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{money(ratio(sp, m.leads))}</td>
                          <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{money(ratio(sp * 1000, m.impressions))}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{m.impressions > 0 ? pct(m.link_clicks / m.impressions, 2) : "—"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </>
      )}

      <Commercial rows={commercial.data ?? []} loading={commercial.isLoading} paidOnly={paidOnly} setPaidOnly={setPaidOnly} spendByMonth={spendByMonth} />
    </div>
  );
}

function Commercial({
  rows,
  loading,
  paidOnly,
  setPaidOnly,
  spendByMonth,
}: {
  rows: IpmCommercialRow[];
  loading: boolean;
  paidOnly: boolean;
  setPaidOnly: (v: boolean) => void;
  spendByMonth: Map<string, number>;
}) {
  const sum = (k: keyof IpmCommercialRow) => rows.reduce((s, r) => s + (r[k] as number), 0);
  const spendAll = rows.reduce((s, r) => s + (spendByMonth.get(r.month.slice(0, 7)) ?? 0), 0);
  const meetings = sum("meetings");
  const attended = sum("attended");
  const won = sum("won");
  const noShow = sum("no_show");
  const pending = sum("pending");
  const entered = sum("sdr_entered");

  return (
    <Panel
      title="5. Funil comercial na HubSpot"
      action={
        <div className="flex gap-1" role="group" aria-label="Origem">
          {[true, false].map((v) => (
            <Button key={String(v)} size="sm" variant={paidOnly === v ? "default" : "outline"} onClick={() => setPaidOnly(v)}>
              {v ? "Tráfego pago" : "Todas as origens"}
            </Button>
          ))}
        </div>
      }
    >
      {loading ? (
        <LoadingBlock />
      ) : rows.length === 0 ? (
        <EmptyState>Sem negócios do IPM nos pipelines de SDR e de Agendamento a partir do mês de captação.</EmptyState>
      ) : (
        <div className="space-y-4">
          <Note>
            SDR = pipeline Oportunidades Inbound; closer = pipeline de Agendamento, produto Imersão Palcos Milionários. Cada pessoa conta uma vez no mês em que o negócio foi criado; testes ficam de fora.
            Compareceu = chegou à negociação ou à venda. {paidOnly ? "Tráfego pago = negócio com a campanha [IPM-Fp] (SDR) ou fonte Meta Ads (closer)." : "Todas as origens, inclusive aplicação direta e orgânico."}
          </Note>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <KpiCard label="Reuniões marcadas" value={int(meetings)} sub={meetings > 0 && spendAll > 0 ? `custo por reunião ${formatMoney(spendAll / meetings)}` : undefined} />
            <KpiCard label="Compareceram" value={int(attended)} sub={meetings > 0 ? `${pct(attended / meetings, 1)} das reuniões` : undefined} />
            <KpiCard label="No-show" value={meetings > 0 ? pct(noShow / meetings, 1) : "—"} sub={`${int(noShow)} pessoas · meta até 30%`} tone={meetings > 0 && noShow / meetings > 0.3 ? "warn" : "default"} />
            <KpiCard label="Vendas ganhas" value={int(won)} sub={attended > 0 ? `${pct(won / attended, 1)} de quem compareceu · meta 15%` : undefined} />
            <KpiCard label="Sem desfecho" value={meetings > 0 ? pct(pending / meetings, 1) : "—"} sub={`${int(pending)} em Reunião Agendada sem atualização`} />
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Mini label="Entrou no SDR" value={int(entered)} sub={spendAll > 0 && entered > 0 ? `custo por pessoa ${formatMoney(spendAll / entered)}` : undefined} />
            <Mini label="Qualificação" value={int(sum("sdr_qualified"))} sub={entered > 0 ? pct(sum("sdr_qualified") / entered, 1) : undefined} />
            <Mini label="Repasse ao closer" value={int(sum("sdr_handoff"))} sub={entered > 0 ? pct(sum("sdr_handoff") / entered, 1) : undefined} />
            <Mini label="Reunião marcada" value={int(meetings)} sub={spendAll > 0 && meetings > 0 ? `custo ${formatMoney(spendAll / meetings)}` : undefined} />
            <Mini label="Negociação" value={int(attended)} sub={attended > 0 && spendAll > 0 ? `custo ${formatMoney(spendAll / attended)}` : undefined} />
            <Mini label="Venda ganha" value={int(won)} sub={won > 0 && spendAll > 0 ? `custo ${formatMoney(spendAll / won)}` : undefined} />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[36rem] text-sm">
              <thead>
                <tr className="border-b text-xs text-muted-foreground">
                  <th className="px-3 py-2 text-left font-medium">Etapa</th>
                  {rows.map((r) => (
                    <th key={r.month} className="px-3 py-2 text-right font-medium">
                      {monthLabel(r.month)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(
                  [
                    ["Entraram no SDR", (r: IpmCommercialRow) => int(r.sdr_entered)],
                    ["Chegaram à qualificação", (r: IpmCommercialRow) => int(r.sdr_qualified)],
                    ["Repassadas ao closer", (r: IpmCommercialRow) => int(r.sdr_handoff)],
                    ["Descartadas no SDR", (r: IpmCommercialRow) => int(r.sdr_discarded)],
                    ["Sem primeiro contato (hoje)", (r: IpmCommercialRow) => int(r.sdr_no_contact)],
                    ["Reuniões marcadas", (r: IpmCommercialRow) => int(r.meetings)],
                    ["No-show", (r: IpmCommercialRow) => int(r.no_show)],
                    ["Compareceram (negociação)", (r: IpmCommercialRow) => int(r.attended)],
                    ["Vendas ganhas", (r: IpmCommercialRow) => int(r.won)],
                    ["Perdidas no closer", (r: IpmCommercialRow) => int(r.lost)],
                    ["Sem desfecho (Reunião Agendada)", (r: IpmCommercialRow) => int(r.pending)],
                    ["Tx. no-show", (r: IpmCommercialRow) => (r.meetings > 0 ? pct(r.no_show / r.meetings, 1) : "—")],
                    ["Venda ÷ comparecimento", (r: IpmCommercialRow) => (r.attended > 0 ? pct(r.won / r.attended, 1) : "—")],
                    ["Custo por reunião", (r: IpmCommercialRow) => money(ratio(spendByMonth.get(r.month.slice(0, 7)) ?? 0, r.meetings))],
                    ["Custo por venda ganha", (r: IpmCommercialRow) => money(ratio(spendByMonth.get(r.month.slice(0, 7)) ?? 0, r.won))],
                  ] as [string, (r: IpmCommercialRow) => string][]
                ).map(([label, fn]) => (
                  <tr key={label} className="border-b last:border-0">
                    <td className="px-3 py-2">{label}</td>
                    {rows.map((r) => (
                      <td key={r.month} className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                        {fn(r)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Note>
            O custo por reunião e por venda usa a mídia do mês inteiro com imposto. A qualificação e o repasse do SDR dependem das datas de entrada em cada etapa do pipeline, que a HubSpot nem
            sempre preenche, então esses dois números tendem a ficar abaixo do real. Vendas ganhas na HubSpot ficam abaixo das vendas da Hubla/IULI quando o negócio não é marcado como ganho.
          </Note>
        </div>
      )}
    </Panel>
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
    <div className={cn("flex items-baseline justify-between gap-2 text-sm")}>
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium tabular-nums">{value}</span>
    </div>
  );
}

function Mini({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-lg border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-xl font-bold tabular-nums">{value}</p>
      {sub ? <p className="text-xs text-muted-foreground">{sub}</p> : null}
    </div>
  );
}
