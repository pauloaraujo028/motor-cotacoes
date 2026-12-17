"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { calculatePersonalizedQuoteAction, previewQuoteAction, saveQuoteAction } from "@/app/actions/commercial";
import type { QuoteResult } from "@/lib/quote-engine/types.ts";
import { parseBRLToCents } from "@/lib/commercial/schemas";
import { formatBRLFromCents } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

const outsideLabels: Record<string, string> = {
  nao_coberto: "Veículo não encontrado na lista de cobertura da tabela.",
  ano_nao_coberto: "Ano modelo fora do limite de cobertura.",
  sem_faixa: "Não existe faixa de preço para o veículo.",
  acima_do_teto: "Valor FIPE acima do teto da categoria.",
};

export function QuoteComposer({ negotiationId }: { negotiationId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [baseResult, setBaseResult] = useState<QuoteResult | null>(null);
  const [currentResult, setCurrentResult] = useState<QuoteResult | null>(null);
  const [planId, setPlanId] = useState("");
  const [coupon, setCoupon] = useState(0);
  const [additions, setAdditions] = useState<Record<string, string[]>>({});
  const [adhesions, setAdhesions] = useState<Record<string, number>>({});
  const [message, setMessage] = useState("");

  const availablePlans = useMemo(() => baseResult?.status === "ok" ? baseResult.planos : [], [baseResult]);
  const personalized = currentResult?.status === "ok" ? currentResult : null;

  function calculateInitial() {
    setMessage("");
    startTransition(async () => {
      const response = await previewQuoteAction(negotiationId);
      if (!response.ok) { setMessage(response.message); return; }
      setBaseResult(response.result);
      setCurrentResult(response.result);
      if (response.result.status === "ok") {
        const firstPlan = response.result.planos[0];
        setPlanId(firstPlan?.plano ?? "");
        setAdditions({});
        setAdhesions(Object.fromEntries(response.result.planos.map((plan) => [plan.plano, plan.adesao_original_centavos])));
      }
    });
  }

  function recalculate() {
    setMessage("");
    startTransition(async () => {
      const response = await calculatePersonalizedQuoteAction({
        negotiationId, planId, couponPercent: coupon, adhesionCents: adhesions, additionalIds: additions,
      });
      if (!response.ok) { setMessage(response.message); return; }
      setCurrentResult(response.result);
      if (response.result.status === "erro") setMessage(response.result.mensagem);
    });
  }

  function save() {
    setMessage("");
    startTransition(async () => {
      const response = await saveQuoteAction({
        negotiationId, planId: currentResult?.status === "ok" ? planId : "",
        couponPercent: currentResult?.status === "ok" ? coupon : 0,
        adhesionCents: currentResult?.status === "ok" ? adhesions : {},
        additionalIds: currentResult?.status === "ok" ? additions : {},
      });
      if (!response.ok) { setMessage(response.message); return; }
      router.refresh();
      setMessage(response.message ?? "Cotação salva.");
    });
  }

  const currentPlanMap = new Map(personalized?.planos.map((plan) => [plan.plano, plan]) ?? []);

  return (
    <Card><CardContent className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div><h2 className="font-semibold text-slate-900">Nova cotação</h2><p className="mt-1 text-sm text-slate-500">Os preços são carregados da configuração vigente e calculados no servidor.</p></div>
        {!baseResult && <Button disabled={pending} onClick={calculateInitial}>{pending ? "Calculando…" : "Calcular planos disponíveis"}</Button>}
      </div>

      {baseResult?.status === "fora_da_tabela" && <div className="rounded-lg border border-amber-200 bg-amber-50 p-4"><Badge tone="warning">Fora da tabela</Badge><p className="mt-2 font-medium text-amber-950">{outsideLabels[baseResult.motivo] ?? baseResult.motivo}</p><p className="mt-1 text-sm text-amber-900">Regional: {baseResult.regional} · Tabela: {baseResult.tabela}{baseResult.teto_centavos !== null ? ` · Teto ${formatBRLFromCents(baseResult.teto_centavos)}` : ""}{baseResult.cobre_desde !== null ? ` · Cobertura a partir de ${baseResult.cobre_desde}` : ""}</p><Button className="mt-4" disabled={pending} onClick={save}>{pending ? "Salvando…" : "Salvar cotação fora da tabela"}</Button></div>}
      {baseResult?.status === "erro" && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{baseResult.mensagem}</p>}

      {availablePlans.length > 0 && <>
        <div className="grid gap-4 xl:grid-cols-3">
          {availablePlans.map((available) => {
            const plan = currentPlanMap.get(available.plano) ?? available;
            return <div key={plan.plano} className={`block rounded-xl border p-4 transition ${planId === plan.plano ? "border-brand bg-teal-50/50 ring-2 ring-brand/20" : "border-slate-200 bg-white hover:border-slate-300"}`}>
              <div className="flex items-start gap-3"><input aria-label={`Escolher plano ${plan.nome}`} type="radio" name="selectedPlan" value={plan.plano} checked={planId === plan.plano} onChange={() => { setPlanId(plan.plano); setCurrentResult(null); }} className="mt-1 accent-teal-700" /><span className="min-w-0 flex-1"><span className="flex items-center justify-between gap-2 font-semibold text-slate-900">{plan.nome}{planId === plan.plano && <Badge tone="success">Escolhido</Badge>}</span><span className="mt-3 block text-xs text-slate-500">Mensalidade original</span><span className="text-xl font-bold text-slate-950">{formatBRLFromCents(plan.mensalidade_original_centavos)}</span><span className="mt-3 grid grid-cols-2 gap-3 text-sm"><span><span className="block text-xs text-slate-500">Adesão</span>{formatBRLFromCents(adhesions[plan.plano] ?? plan.adesao_original_centavos)}</span><span><span className="block text-xs text-slate-500">Participação</span>{formatBRLFromCents(personalized?.participacao.valor_centavos ?? (baseResult?.status === "ok" ? baseResult.participacao.valor_centavos : 0))}</span></span></span></div>
              <div className="mt-4 border-t border-slate-200 pt-3"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Serviços inclusos</p><ul className="mt-2 space-y-1 text-sm text-slate-700">{plan.servicos.map((service, index) => <li key={`${service.servico}-${index}`}>{service.texto}</li>)}</ul>{(personalized?.cobra_rastreador ?? (baseResult?.status === "ok" && baseResult.cobra_rastreador)) && <p className="mt-2 text-sm font-medium text-amber-800">Requer rastreador</p>}</div>
              <div className="mt-4 space-y-3 border-t border-slate-200 pt-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Adicionais deste plano</p>
                {plan.adicionais.length ? plan.adicionais.map((additional) => <label key={additional.adicional} className="flex cursor-pointer items-center gap-2 text-sm"><input type="checkbox" aria-label={`${additional.nome} para ${plan.nome}`} checked={additions[plan.plano]?.includes(additional.adicional) ?? false} onChange={(event) => { setAdditions((old) => ({ ...old, [plan.plano]: event.target.checked ? [...(old[plan.plano] ?? []), additional.adicional] : (old[plan.plano] ?? []).filter((id) => id !== additional.adicional) })); setCurrentResult(null); }} className="accent-teal-700" /><span className="flex-1">{additional.nome}</span><span>{formatBRLFromCents(additional.preco_centavos)}</span></label>) : <p className="text-sm text-slate-500">Sem adicionais nesta composição.</p>}
                <div><FieldLabel htmlFor={`adhesion-${plan.plano}`}>Adesão combinada (R$)</FieldLabel><Input id={`adhesion-${plan.plano}`} type="number" min="0" step="0.01" value={((adhesions[plan.plano] ?? plan.adesao_original_centavos) / 100).toFixed(2)} onChange={(event) => { const cents = parseBRLToCents(event.target.value); if (cents !== null) setAdhesions((old) => ({ ...old, [plan.plano]: cents })); setCurrentResult(null); }} /></div>
                <p className="text-xs text-slate-500">Mensalidade final após adicionais e cupom: <strong className="text-slate-800">{formatBRLFromCents(plan.mensalidade_final_centavos)}</strong></p>
              </div>
            </div>;
          })}
        </div>
        <div className="flex flex-col gap-4 rounded-lg bg-slate-50 p-4 sm:flex-row sm:items-end">
          <div className="max-w-xs flex-1"><FieldLabel htmlFor="coupon">Cupom aplicado a todos os planos</FieldLabel><select id="coupon" value={coupon} onChange={(event) => { setCoupon(Number(event.target.value)); setCurrentResult(null); }} className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"><option value={0}>Sem cupom</option><option value={5}>5%</option><option value={10}>10%</option><option value={15}>15%</option></select></div>
          <p className="flex-1 text-xs text-slate-500">O desconto incide somente na mensalidade com adicionais. A adesão e a participação não mudam.</p>
          <Button variant="secondary" disabled={pending} onClick={recalculate}>{pending ? "Recalculando…" : "Recalcular valores"}</Button>
        </div>
        {personalized && <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-4"><div><p className="font-semibold text-emerald-900">Valores recalculados no servidor.</p><p className="mt-1 text-sm text-emerald-800">Participação: {personalized.participacao.tipo === "percentual" ? `${(personalized.participacao.bps ?? 0) / 100}%` : "fixa"} · {formatBRLFromCents(personalized.participacao.valor_centavos)} · Válida até {personalized.valida_ate}</p></div><Button disabled={pending} onClick={save}>{pending ? "Salvando…" : "Salvar snapshot da cotação"}</Button></div>}
      </>}
      {message && <p role="status" className="rounded-lg bg-slate-100 p-3 text-sm text-slate-700">{message}</p>}
    </CardContent></Card>
  );
}
