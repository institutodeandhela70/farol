import { useEffect, useMemo, useState, type ChangeEvent, type ReactNode } from "react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useWorkspace } from "@/hooks/WorkspaceProvider";
import { CommercialShell, EmptyState, KpiCard, LoadingBlock, Panel, WarnNote } from "@/components/commercial/CommercialUI";
import { axisProps, tooltipStyle } from "@/components/iuli/iuliTheme";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { META_SECTIONS, dec, int, pct } from "@/lib/metaFormat";
import { formatMoney } from "@/lib/money";
import {
  DEFAULT_TAX_RATE,
  useFunnelsOverview,
  useFunnelTaxRate,
  useIplAscension,
  useIplEdition,
  useSaveFunnelGoals,
  type IplEdition,
  type IplFront,
  type IplGoals,
} from "@/lib/funnels";
import { cn } from "@/lib/utils";

// Funis · IPL: uma edição (cidade) de ponta a ponta — antecipação, captação do Meteórico, vendas, venda
// direta, outros canais, evento e mentoria. A mentoria é PREVISÃO pelas premissas; o realizado vem da
// IULI na Fase 5.

const TICKET_KINDS = [
  { kind: "individual", label: "Ingresso individual", hint: "1 cadeira, de qualquer lote, remarketing ou Meteórico" },
  { kind: "duas_cadeiras", label: "Ingresso 2 cadeiras", hint: "oferta de 2 cadeiras numa fatura (conta 2 cadeiras)" },
  { kind: "segunda_cadeira", label: "Segunda cadeira", hint: "cadeira extra comprada por quem já tem ingresso" },
  { kind: "vip", label: "VIP (upgrade)", hint: "upgrade para VIP não soma cadeira; ingresso VIP completo soma 1 cadeira" },
] as const;

const FRONT_LABEL: Record<IplFront, string> = {
  meteorico: "Meteórico",
  anuncios: "Venda direta: anúncios",
  disparo: "Venda direta: disparo",
  outros: "Outros (bio, vendedores, sem UTM)",
  upgrade: "Upgrade VIP (só receita)",
};
const DEFAULTS = { seat_goal: 300, attendance: 0.8, upsell_rate: 0.1, upsell_ticket: 60000 };
const DAY = 86400000;
const toDay = (s: string) => new Date(`${s}T12:00:00Z`).getTime();
const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);
const dayBR = (s: string | null | undefined) => (s ? s.split("-").reverse().slice(0, 2).join("/") : "—");

export default function FunisIpl() {
  const { workspace } = useWorkspace();
  const ws = workspace?.id;
  const overview = useFunnelsOverview(ws);
  const tax = useFunnelTaxRate(ws).data ?? DEFAULT_TAX_RATE;
  const factor = 1 + tax;

  const editions = useMemo(
    () =>
      (overview.data ?? [])
        .filter((f) => f.product === "IPL" && f.kind === "Fp" && f.city)
        .sort((a, b) => (b.last_day ?? "").localeCompare(a.last_day ?? "") || (b.number ?? 0) - (a.number ?? 0)),
    [overview.data],
  );
  const [city, setCity] = useState<string | null>(null);
  useEffect(() => {
    if (!city && editions.length > 0) setCity(editions[0].city);
  }, [city, editions]);

  const query = useIplEdition(ws, city);
  const ed = query.data ?? null;

  return (
    <CommercialShell
      eyebrow="Marketing"
      sections={META_SECTIONS}
      title="Funis · IPL"
      description="Uma edição do Imersão Palestrante Lucrativo de ponta a ponta, da antecipação à mentoria."
      filters={
        editions.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Edição">
            {editions.map((e) => (
              <Button key={e.funnel_id} size="sm" variant={e.city === city ? "default" : "outline"} onClick={() => setCity(e.city)}>
                {e.city} · {e.code.replace("IPL-", "")}
              </Button>
            ))}
          </div>
        ) : undefined
      }
    >
      {overview.isLoading || (query.isLoading && !!city) ? (
        <LoadingBlock />
      ) : editions.length === 0 ? (
        <EmptyState>Nenhum funil do IPL cadastrado. Importe os funis do guia em Funis · Cadastro.</EmptyState>
      ) : !ed ? (
        <EmptyState>Selecione uma edição.</EmptyState>
      ) : (
        <Edition ed={ed} factor={factor} tax={tax} ws={ws} city={city} />
      )}
    </CommercialShell>
  );
}

function Edition({ ed, factor, tax, ws, city }: { ed: IplEdition; factor: number; tax: number; ws: string | undefined; city: string | null }) {
  const g = ed.fp.goals;
  const ascQuery = useIplAscension(ws, ed.fp.code);
  const realized = ascQuery.data && ascQuery.data.orders > 0 ? ascQuery.data : null;
  const seatGoal = g.seat_goal ?? DEFAULTS.seat_goal;
  const attendance = g.attendance ?? DEFAULTS.attendance;
  const upsellRate = g.upsell_rate ?? DEFAULTS.upsell_rate;
  const upsellTicket = g.upsell_ticket ?? DEFAULTS.upsell_ticket;

  const ant = ed.media.antecipacao;
  const cap = ed.media.captacao;
  const vd = ed.media.venda_direta;
  const front = (k: IplFront) => ed.fronts.find((f) => f.front === k);
  const chairs = ed.fronts.reduce((s, f) => s + f.chairs, 0);
  const revenue = ed.fronts.reduce((s, f) => s + f.revenue, 0);
  const meteorico = front("meteorico");
  const anuncios = front("anuncios");
  const outrosCanais = { chairs: (front("disparo")?.chairs ?? 0) + (front("outros")?.chairs ?? 0), revenue: (front("disparo")?.revenue ?? 0) + (front("outros")?.revenue ?? 0) };

  const spendAnt = (ant?.spend ?? 0) * factor;
  const spendCap = (cap?.spend ?? 0) * factor;
  const spendVd = (vd?.spend ?? 0) * factor;
  const spendMeteorico = spendAnt + spendCap;
  const spendTotal = spendMeteorico + spendVd;

  // Ritmo e projeção
  const days = ed.daily;
  const lastSale = days.length ? days[days.length - 1].day : null;
  const goalDate = g.goal_date ?? null;
  const today = isoDay(Date.now());
  const ref = lastSale && lastSale > today ? lastSale : today;
  const last7 = days.filter((d) => toDay(d.day) > toDay(ref) - 7 * DAY).reduce((s, d) => s + d.chairs, 0);
  const pace = last7 / 7;
  const daysLeft = goalDate ? Math.max(0, Math.round((toDay(goalDate) - toDay(ref)) / DAY)) : null;
  const projection = daysLeft !== null ? Math.round(chairs + pace * daysLeft) : null;
  const needed = daysLeft && daysLeft > 0 ? Math.max(0, (seatGoal - chairs) / daysLeft) : null;

  const chart = useMemo(() => {
    if (days.length === 0) return [];
    const start = toDay(days[0].day);
    const end = Math.max(goalDate ? toDay(goalDate) : 0, toDay(days[days.length - 1].day));
    const byDay = new Map(days.map((d) => [d.day, d.chairs]));
    const out: { day: string; label: string; acumulado: number | null; trilho: number | null }[] = [];
    let acc = 0;
    const span = goalDate ? Math.max(1, (toDay(goalDate) - start) / DAY) : null;
    for (let t = start; t <= end; t += DAY) {
      const d = isoDay(t);
      acc += byDay.get(d) ?? 0;
      out.push({ day: d, label: dayBR(d), acumulado: t <= toDay(ref) ? acc : null, trilho: span ? Math.min(seatGoal, Math.round((seatGoal * (t - start)) / DAY / span)) : null });
    }
    return out;
  }, [days, goalDate, seatGoal, ref]);

  const forecast = (seats: number) => Math.round(seats * attendance * upsellRate);
  const mentoriasHoje = forecast(chairs);
  const mentoriasMeta = forecast(seatGoal);
  const roasTotalPrevisto = spendTotal > 0 ? (revenue + (realized ? realized.revenue : mentoriasHoje * upsellTicket)) / spendTotal : null;
  const roasIngresso = spendTotal > 0 ? revenue / spendTotal : null;

  const empty = chairs === 0 && spendTotal === 0;

  return (
    <>
      <Goals ed={ed} ws={ws} city={city} />

      {empty && <WarnNote>Esta edição ainda não tem mídia vinculada nem vendas. Vincule as campanhas {ed.le ? `${ed.le.code} e ` : ""}{ed.fp.code} em Funis · Cadastro.</WarnNote>}

      <Panel title="1. Ascensão para a Mentoria Imperium">
        {realized ? (
          <>
            <Note>
              Mentorias vendidas no evento desta edição (negócios ganhos na HubSpot com a campanha {ed.fp.code.replace("Fp", "Ep")}), até {dayBR(realized.last_day)}. A previsão pelas premissas
              fica ao lado para comparar.
            </Note>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <KpiCard label="Mentorias vendidas / previstas" value={`${int(realized.orders)} / ${int(mentoriasHoje)}`} sub={`${int(chairs)} cadeiras × ${pct(attendance, 0)} presença × ${pct(upsellRate, 0)} compram`} />
              <KpiCard label="Receita contratada" value={formatMoney(realized.revenue)} sub={`previsto ${formatMoney(mentoriasHoje * upsellTicket)} · na meta ${formatMoney(mentoriasMeta * upsellTicket)}`} />
              <KpiCard label="Entrada recebida" value={formatMoney(realized.paid_in)} sub={realized.revenue > 0 ? `${pct(realized.paid_in / realized.revenue, 0)} do contratado, pelos recebimentos da IULI ligados ao negócio` : undefined} />
              <KpiCard label="Retorno total" value={roasTotalPrevisto !== null ? `${dec(roasTotalPrevisto)}x` : "—"} sub="(ingressos + mentorias vendidas) ÷ mídia" />
            </div>
          </>
        ) : (
          <>
            <WarnNote>Ainda não há mentoria vendida no evento desta edição na HubSpot. Previsão pelas premissas abaixo, não é venda realizada.</WarnNote>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <KpiCard label="Mentorias previstas" value={int(mentoriasHoje)} sub={`${int(chairs)} cadeiras × ${pct(attendance, 0)} presença × ${pct(upsellRate, 0)} compram`} />
              <KpiCard label="Receita prevista" value={formatMoney(mentoriasHoje * upsellTicket)} sub={`${int(mentoriasHoje)} × ${formatMoney(upsellTicket)} · na meta: ${int(mentoriasMeta)} mentorias, ${formatMoney(mentoriasMeta * upsellTicket)}`} />
              <KpiCard label="Retorno total previsto" value={roasTotalPrevisto !== null ? `${dec(roasTotalPrevisto)}x` : "—"} sub="(ingressos + mentorias previstas) ÷ mídia" />
            </div>
          </>
        )}
      </Panel>

      <Panel title="2. Resultado da edição">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <KpiCard label="Cadeiras vendidas" value={`${int(chairs)} de ${int(seatGoal)}`} sub={needed !== null ? `precisa de ${dec(needed, 1)}/dia · ritmo de 7 dias ${dec(pace, 1)}/dia` : undefined} />
          <KpiCard label="Receita de ingressos" value={formatMoney(revenue)} sub="faturas pagas na Hubla" />
          <KpiCard label="Investimento em mídia" value={formatMoney(spendTotal)} sub={`Meteórico ${formatMoney(spendMeteorico)} · venda direta ${formatMoney(spendVd)}`} />
          <KpiCard label="ROAS dos ingressos" value={roasIngresso !== null ? `${dec(roasIngresso)}x` : "—"} sub={roasIngresso !== null && roasIngresso < 1 ? "mídia não se paga só com ingresso" : "mídia se paga"} tone={roasIngresso !== null && roasIngresso < 1 ? "warn" : "default"} />
          <KpiCard label="Custo por cadeira" value={chairs > 0 ? formatMoney(spendTotal / chairs) : "—"} sub={projection !== null ? `projeção até ${dayBR(goalDate)}: ${int(projection)} cadeiras` : "defina a data da meta nas premissas"} />
        </div>
      </Panel>

      <Panel title="3. Funil de ponta a ponta">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          <Stage n={1} title="Antecipação" when={ant ? `${dayBR(ant.first_day)} a ${dayBR(ant.last_day)}` : undefined} empty={!ant}>
            <Metric big={int(ant?.impressions)} label="impressões" />
            <Metric label="Investimento" value={formatMoney(spendAnt)} />
            <Metric label="Custo por mil" value={ant && ant.impressions > 0 ? formatMoney((spendAnt / ant.impressions) * 1000) : "—"} />
            <Note>aquecimento, sem lead</Note>
          </Stage>
          <Stage n={2} title="Captação do Meteórico" when={cap ? `${dayBR(cap.first_day)} a ${dayBR(cap.last_day)}` : undefined} empty={!cap}>
            <Metric big={int(cap?.leads)} label={g.lead_goal ? `leads · meta ${int(g.lead_goal)}` : "leads"} />
            <Metric label="Investimento" value={formatMoney(spendCap)} />
            <Metric label="CPL" value={cap && cap.leads > 0 ? formatMoney(spendCap / cap.leads) : "—"} />
            <Metric label="Página → lead" value={cap && cap.lpv > 0 ? pct(cap.leads / cap.lpv, 1) : "—"} />
            <Metric label="Lead → cadeira" value={cap && cap.leads > 0 && meteorico ? pct(meteorico.chairs / cap.leads, 1) : "—"} />
          </Stage>
          <Stage n={3} title="Vendas do Meteórico" when={meteorico?.first_day ? `abertura ${dayBR(meteorico.first_day)}` : undefined} empty={!meteorico}>
            <Metric big={int(meteorico?.chairs)} label={`cadeiras · ${int(meteorico?.orders)} vendas`} />
            <Metric label="Receita" value={formatMoney(meteorico?.revenue)} />
            <Metric label="ROAS do Meteórico" value={spendMeteorico > 0 && meteorico ? `${dec(meteorico.revenue / spendMeteorico)}x` : "—"} />
            <Metric label="Custo por cadeira" value={spendMeteorico > 0 && meteorico && meteorico.chairs > 0 ? formatMoney(spendMeteorico / meteorico.chairs) : "—"} />
          </Stage>
          <Stage n={4} title="Venda direta" when={vd ? `desde ${dayBR(vd.first_day)}` : undefined} empty={!vd}>
            <Metric big={int(anuncios?.chairs)} label={`cadeiras · ${int(anuncios?.orders)} vendas por anúncio`} />
            <Metric label="Investimento" value={formatMoney(spendVd)} />
            <Metric label="Custo por venda" value={anuncios && anuncios.orders > 0 ? formatMoney(spendVd / anuncios.orders) : "—"} />
            <Metric label="ROAS" value={spendVd > 0 && anuncios ? `${dec(anuncios.revenue / spendVd)}x` : "—"} />
            <Metric label="Visita → venda" value={vd && vd.lpv > 0 && anuncios ? pct(anuncios.orders / vd.lpv, 1) : "—"} />
          </Stage>
          <Stage n={5} title="Outros canais" when="disparo, bio, vendedores" empty={outrosCanais.chairs === 0}>
            <Metric big={int(outrosCanais.chairs)} label="cadeiras sem mídia paga" />
            <Metric label="Receita" value={formatMoney(outrosCanais.revenue)} />
            <Metric label="Disparo" value={`${int(front("disparo")?.chairs ?? 0)} cad.`} />
            <Metric label="Bio, vendedores, sem UTM" value={`${int(front("outros")?.chairs ?? 0)} cad.`} />
          </Stage>
          <Stage n={6} title="Evento" when={g.event_start ? `${dayBR(g.event_start)}${g.event_end ? ` a ${dayBR(g.event_end)}` : ""}` : undefined}>
            <Metric big={`${int(chairs)} / ${int(seatGoal)}`} label="cadeiras vendidas" />
            <Metric label="Presença prevista" value={int(Math.round(chairs * attendance))} />
            <Metric label="Faltam para a meta" value={int(Math.max(0, seatGoal - chairs))} />
            <Note>{pct(upsellRate, 0)} dos presentes compram mentoria (premissa)</Note>
          </Stage>
          <Stage n={7} title="Mentoria Imperium" when="no evento">
            <Metric big={`${realized ? int(realized.orders) : "—"} / ${int(mentoriasHoje)}`} label="realizado / previsto" />
            <Metric label={realized ? "Receita contratada" : "Receita prevista"} value={formatMoney(realized ? realized.revenue : mentoriasHoje * upsellTicket)} />
            <Note>{realized ? "negócios ganhos na HubSpot com a campanha do evento" : "sem mentoria vendida no evento ainda"}</Note>
          </Stage>
        </div>
      </Panel>

      <Panel title="Cadeiras por frente de venda">
        {ed.fronts.length === 0 ? (
          <EmptyState>Sem vendas pagas na Hubla para esta cidade.</EmptyState>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full min-w-[40rem] text-sm">
              <thead className="bg-muted/50 text-left text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Frente</th>
                  <th className="px-3 py-2 text-right font-medium">Investimento</th>
                  <th className="px-3 py-2 text-right font-medium">Cadeiras</th>
                  <th className="px-3 py-2 text-right font-medium">Receita</th>
                  <th className="px-3 py-2 text-right font-medium">Custo/cadeira</th>
                  <th className="px-3 py-2 text-right font-medium">ROAS</th>
                </tr>
              </thead>
              <tbody>
                {(["meteorico", "anuncios", "disparo", "outros", "upgrade"] as IplFront[]).map((k) => {
                  const f = front(k);
                  if (!f) return null;
                  const sp = k === "meteorico" ? spendMeteorico : k === "anuncios" ? spendVd : 0;
                  return (
                    <tr key={k} className="border-t border-border">
                      <td className="px-3 py-2">{FRONT_LABEL[k]}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{sp > 0 ? formatMoney(sp) : "—"}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{int(f.chairs)}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatMoney(f.revenue)}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{sp > 0 && f.chairs > 0 ? formatMoney(sp / f.chairs) : "—"}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{sp > 0 ? `${dec(f.revenue / sp)}x` : "—"}</td>
                    </tr>
                  );
                })}
                <tr className="border-t-2 border-border bg-muted/30 font-semibold">
                  <td className="px-3 py-2">Total</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatMoney(spendTotal)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{int(chairs)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatMoney(revenue)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{chairs > 0 ? formatMoney(spendTotal / chairs) : "—"}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{roasIngresso !== null ? `${dec(roasIngresso)}x` : "—"}</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          Frente pela oferta e pelo UTM na Hubla: Meteórico (oferta do Meteórico), anúncios (UTM {ed.fp.code}), disparo (oferta de disparo) e outros (o restante, incluindo vendas sem UTM). Cadeira é a
          soma de quantidade; o upgrade VIP entra na receita e não soma cadeira. Mídia da Meta com {pct(tax, 1)} de imposto; Meteórico = antecipação + captação ({ed.le?.code ?? "sem funil Le"}).
        </p>
      </Panel>

      <Panel title="Detalhamento das faturas por tipo de ingresso">
        {ed.tickets.length === 0 ? (
          <EmptyState>Sem faturas pagas na Hubla para esta cidade.</EmptyState>
        ) : (
          <div className="space-y-2">
            {(() => {
              const totalOrders = ed.tickets.reduce((s, t) => s + t.orders, 0);
              const totalRevenue = ed.tickets.reduce((s, t) => s + t.revenue, 0);
              const totalChairs = ed.tickets.reduce((s, t) => s + t.chairs, 0);
              return (
                <div className="overflow-x-auto rounded-lg border border-border">
                  <table className="w-full min-w-[40rem] text-sm">
                    <thead className="bg-muted/50 text-left text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 font-medium">Tipo</th>
                        <th className="px-3 py-2 text-right font-medium">Faturas</th>
                        <th className="px-3 py-2 text-right font-medium">% das faturas</th>
                        <th className="px-3 py-2 text-right font-medium">Cadeiras</th>
                        <th className="px-3 py-2 text-right font-medium">Receita</th>
                        <th className="px-3 py-2 text-right font-medium">Ticket médio</th>
                      </tr>
                    </thead>
                    <tbody>
                      {TICKET_KINDS.map(({ kind, label, hint }) => {
                        const t = ed.tickets.find((x) => x.kind === kind);
                        if (!t) return null;
                        return (
                          <tr key={kind} className="border-t border-border align-top">
                            <td className="px-3 py-2">
                              <details>
                                <summary className="cursor-pointer font-medium">{label}</summary>
                                <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
                                <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                                  {t.offers.map((o) => (
                                    <li key={o.offer}>
                                      {o.offer} — {int(o.orders)} fat. · {formatMoney(o.revenue)}
                                    </li>
                                  ))}
                                </ul>
                              </details>
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums">{int(t.orders)}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{totalOrders > 0 ? pct(t.orders / totalOrders, 1) : "—"}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{int(t.chairs)}</td>
                            <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatMoney(t.revenue)}</td>
                            <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{t.orders > 0 ? formatMoney(t.revenue / t.orders) : "—"}</td>
                          </tr>
                        );
                      })}
                      <tr className="border-t-2 border-border bg-muted/30 font-semibold">
                        <td className="px-3 py-2">Total</td>
                        <td className="px-3 py-2 text-right tabular-nums">{int(totalOrders)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{totalOrders > 0 ? pct(1, 1) : "—"}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{int(totalChairs)}</td>
                        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatMoney(totalRevenue)}</td>
                        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{totalOrders > 0 ? formatMoney(totalRevenue / totalOrders) : "—"}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              );
            })()}
            <p className="text-xs text-muted-foreground">
              Tipo pelo nome da oferta na Hubla (faturas pagas desta cidade). Clique no tipo para ver as ofertas dentro dele. Faturas e cadeiras são coisas diferentes: o upgrade VIP é uma fatura
              que não soma cadeira (o cliente já tinha o ingresso), então o total de faturas é maior que o de cadeiras. O total de cadeiras aqui é o mesmo do quadro das frentes.
            </p>
          </div>
        )}
      </Panel>

      {chart.length > 1 && (
        <Panel title="Ritmo de cadeiras até a meta">
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chart} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                <XAxis dataKey="label" {...axisProps} minTickGap={24} />
                <YAxis {...axisProps} width={44} domain={[0, Math.max(seatGoal, chairs)]} />
                <Tooltip {...tooltipStyle} />
                <ReferenceLine y={seatGoal} stroke="hsl(var(--muted-foreground))" strokeDasharray="4 4" label={{ value: `Meta ${seatGoal}`, fontSize: 11, fill: "hsl(var(--muted-foreground))", position: "insideTopLeft" }} />
                <Line type="monotone" dataKey="trilho" name="Trilho até a meta" stroke="hsl(var(--muted-foreground))" strokeDasharray="5 4" dot={false} />
                <Line type="monotone" dataKey="acumulado" name="Cadeiras acumuladas" stroke="hsl(var(--primary))" strokeWidth={2} dot={false} connectNulls={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Panel>
      )}
    </>
  );
}

function Stage({ n, title, when, empty, children }: { n: number; title: string; when?: string; empty?: boolean; children: ReactNode }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5 rounded-xl border border-border bg-card p-4", empty && "opacity-60")}>
      <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Etapa {n}</span>
      <h3 className="text-base font-semibold">{title}</h3>
      {when && <span className="text-xs text-muted-foreground">{when}</span>}
      {empty ? <p className="text-sm text-muted-foreground">Sem dados.</p> : children}
    </div>
  );
}

function Metric({ big, label, value }: { big?: string; label: string; value?: string }) {
  if (big !== undefined)
    return (
      <div className="mt-1 flex flex-col">
        <span className="text-2xl font-semibold tabular-nums">{big}</span>
        <span className="text-xs text-muted-foreground">{label}</span>
      </div>
    );
  return (
    <div className="flex items-baseline justify-between gap-2 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium tabular-nums">{value ?? "—"}</span>
    </div>
  );
}

const Note = ({ children }: { children: ReactNode }) => <p className="text-xs text-muted-foreground">{children}</p>;

/** Metas e premissas da edição (funnels.goals do funil Fp). Só owner/admin conseguem gravar. */
function Goals({ ed, ws, city }: { ed: IplEdition; ws: string | undefined; city: string | null }) {
  const save = useSaveFunnelGoals(ws, city);
  const g = ed.fp.goals;
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    setDraft({});
    setMsg(null);
  }, [ed.fp.id]);

  const field = (key: keyof IplGoals, fallback: string, scale = 1) => {
    const raw = g[key];
    return draft[key] ?? (raw === undefined || raw === null ? fallback : String(typeof raw === "number" ? +(raw * scale).toFixed(2) : raw));
  };
  const set = (key: string) => (e: ChangeEvent<HTMLInputElement>) => setDraft((d) => ({ ...d, [key]: e.target.value }));
  const num = (s: string) => Number(s.replace(",", "."));

  const submit = () => {
    const goals: IplGoals = {};
    const n = (k: keyof IplGoals, scale = 1) => {
      if (draft[k] !== undefined && draft[k].trim() !== "" && Number.isFinite(num(draft[k]))) (goals as Record<string, number>)[k] = num(draft[k]) / scale;
    };
    n("seat_goal"); n("lead_goal"); n("upsell_ticket"); n("attendance", 100); n("upsell_rate", 100);
    for (const k of ["goal_date", "event_start", "event_end"] as const) if (draft[k] !== undefined && draft[k] !== "") goals[k] = draft[k];
    if (Object.keys(goals).length === 0) return setMsg("Nada alterado.");
    save.mutate({ funnelId: ed.fp.id, goals }, { onSuccess: () => { setDraft({}); setMsg("Premissas salvas."); }, onError: (e) => setMsg(`Erro: ${(e as Error).message}`) });
  };

  const input = (label: string, key: keyof IplGoals, fallback: string, type = "text", scale = 1) => (
    <label className="flex flex-col gap-1 text-xs text-muted-foreground">
      {label}
      <Input type={type} inputMode={type === "text" ? "decimal" : undefined} value={field(key, fallback, scale)} onChange={set(key)} className="h-9 w-36" />
    </label>
  );

  return (
    <Panel title={`Metas e premissas · ${ed.fp.code}`}>
      <div className="flex flex-wrap items-end gap-3">
        {input("Meta de cadeiras", "seat_goal", String(DEFAULTS.seat_goal))}
        {input("Data da meta", "goal_date", "", "date")}
        {input("Início do evento", "event_start", "", "date")}
        {input("Fim do evento", "event_end", "", "date")}
        {input("Presença (%)", "attendance", String(DEFAULTS.attendance * 100), "text", 100)}
        {input("Compram mentoria (%)", "upsell_rate", String(DEFAULTS.upsell_rate * 100), "text", 100)}
        {input("Ticket da mentoria (R$)", "upsell_ticket", String(DEFAULTS.upsell_ticket))}
        {input("Meta de leads", "lead_goal", "")}
        <Button size="sm" onClick={submit} disabled={save.isPending}>Salvar</Button>
        {msg && <span className="text-sm text-muted-foreground">{msg}</span>}
      </div>
    </Panel>
  );
}
