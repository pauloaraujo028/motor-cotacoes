import Link from "next/link";
import { notFound } from "next/navigation";
import { requireProfile } from "@/lib/auth/dal";
import { getNegotiationDetail } from "@/lib/commercial/data.server";
import { formatBRLFromCents, formatDateBR } from "@/lib/format";
import { PageHeader } from "@/components/page-header";
import { QuoteComposer } from "@/components/commercial/quote-composer";
import { StageEditor } from "@/components/commercial/stage-editor";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import type { QuoteResult } from "@/lib/quote-engine/types.ts";
import { ProposalControls } from "@/components/commercial/proposal-controls";

const stageLabels = { novo_lead: "Novo lead", cotacao: "Cotação", em_negociacao: "Em negociação", venda: "Venda", perdida: "Perdida" } as const;
const outsideLabels: Record<string, string> = { nao_coberto: "Não coberto", ano_nao_coberto: "Ano não coberto", sem_faixa: "Sem faixa de preço", acima_do_teto: "Acima do teto da categoria" };

export default async function NegotiationDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await requireProfile();
  const { id } = await params;
  const detail = await getNegotiationDetail(id);
  if (!detail?.client || !detail.vehicle) notFound();
  const { client, vehicle, negotiation } = detail;
  return <>
    <PageHeader title={client.full_name} description={`${vehicle.make} ${vehicle.model} · ${vehicle.plate}`} action={<Link className="text-sm font-medium text-brand hover:underline" href="/negotiations">← Voltar às negociações</Link>} />
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1.25fr)_minmax(330px,0.75fr)]">
      <div className="space-y-5">
        <Card><CardContent className="grid gap-5 sm:grid-cols-2">
          <section><h2 className="font-semibold text-slate-900">Cliente</h2><p className="mt-3 text-sm text-slate-700">{client.full_name}</p><p className="text-sm text-slate-600">{client.phone}</p><p className="text-sm text-slate-600">{client.email}</p></section>
          <section><h2 className="font-semibold text-slate-900">Veículo</h2><p className="mt-3 text-sm text-slate-700">{vehicle.make} {vehicle.model}</p><p className="text-sm text-slate-600">Versão: {vehicle.vehicle_version}</p><p className="text-sm text-slate-600">{vehicle.plate} · {vehicle.vehicle_type} · {vehicle.model_year ?? "Ano não informado"} · {vehicle.circulation_uf ?? "UF não informada"}</p><p className="mt-1 text-sm font-medium text-slate-800">FIPE {formatBRLFromCents(Number(vehicle.fipe_value_cents))}{vehicle.fipe_code ? ` · código ${vehicle.fipe_code}` : ""}</p></section>
          <section><h2 className="font-semibold text-slate-900">Comercial</h2><p className="mt-3 text-sm text-slate-600">Base: {detail.base?.name ?? "—"}</p><p className="text-sm text-slate-600">Responsável: {detail.owner?.display_name ?? "—"}</p><p className="text-sm text-slate-600">Criada em {formatDateBR(negotiation.created_at)}</p></section>
          <section><h2 className="font-semibold text-slate-900">Status</h2><Badge className="mt-3">{stageLabels[negotiation.stage as keyof typeof stageLabels]}</Badge>{negotiation.lost_reason && <p className="mt-2 text-sm text-red-700">Motivo: {negotiation.lost_reason}</p>}</section>
        </CardContent></Card>
        <QuoteComposer negotiationId={id} />
      </div>
      <aside className="space-y-5">
        <Card><CardContent><h2 className="mb-4 font-semibold text-slate-900">Mover no funil</h2><StageEditor negotiationId={id} currentStage={negotiation.stage as keyof typeof stageLabels} /></CardContent></Card>
        <Card><CardContent><h2 className="mb-4 font-semibold text-slate-900">Histórico comercial</h2>{detail.events.length === 0 ? <p className="text-sm text-slate-500">Nenhum evento registrado.</p> : <ol className="space-y-4">{detail.events.map((event) => <li key={event.id} className="border-l-2 border-teal-200 pl-3"><p className="text-sm font-medium text-slate-800">{event.event_type.replaceAll("_", " ")}</p>{event.note && <p className="mt-1 text-sm text-slate-600">{event.note}</p>}<time className="mt-1 block text-xs text-slate-500">{formatDateBR(event.occurred_at)}</time></li>)}</ol>}</CardContent></Card>
      </aside>
    </div>
    <section className="mt-8"><div className="mb-4 flex items-end justify-between"><div><h2 className="text-xl font-semibold text-slate-900">Histórico de cotações</h2><p className="mt-1 text-sm text-slate-500">Cada cotação é lida de seu snapshot imutável.</p></div></div>
      {detail.quotes.length === 0 ? <Card className="p-6 text-sm text-slate-500">Ainda não há cotações nesta negociação.</Card> : <div className="space-y-4">{detail.quotes.map((quote) => <QuoteSnapshotCard key={quote.id} quote={quote} />)}</div>}
    </section>
  </>;
}

type SnapshotPayload = {
  schema_version: number;
  engine_version: string;
  created_at: string;
  price_table?: { id?: string; name?: string; effective_from?: string; effective_until?: string | null };
  regional?: { id?: string; name?: string };
  vehicle?: { circulation_uf?: string };
  seller?: { display_name?: string; business_whatsapp?: string };
  result: QuoteResult;
};

type SnapshotPlan = Extract<QuoteResult, { status: "ok" }>["planos"][number];

function QuoteSnapshotCard({ quote }: { quote: { id: string; quote_number: number; quote_date: string; valid_until: string; status: string; outside_reason: string | null; created_at: string; engine_version: string; snapshot: unknown; proposals: Array<{ id: string; expires_at: string; revoked_at: string | null }> } }) {
  const snapshot = quote.snapshot as SnapshotPayload | null;
  const result = snapshot?.result;
  return <Card><CardContent className="space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="text-lg font-semibold text-slate-900">Cotação #{quote.quote_number}</h3><p className="text-sm text-slate-500">{formatDateBR(quote.quote_date)} · válida até {formatDateBR(quote.valid_until)}</p></div><Badge tone={quote.status === "ok" ? "success" : "warning"}>{quote.status === "ok" ? "Com cobertura" : "Fora da tabela"}</Badge></div>
    {snapshot && <>
      <div className="grid gap-3 rounded-lg bg-slate-50 p-4 text-sm sm:grid-cols-2 lg:grid-cols-4"><p><span className="block text-xs text-slate-500">Tabela</span>{snapshot.price_table?.name ?? snapshot.price_table?.id}</p><p><span className="block text-xs text-slate-500">Regional / UF</span>{snapshot.regional?.name ?? snapshot.regional?.id} / {snapshot.vehicle?.circulation_uf ?? "—"}</p><p><span className="block text-xs text-slate-500">Vigência</span>{snapshot.price_table?.effective_from} – {snapshot.price_table?.effective_until ?? "atual"}</p><p><span className="block text-xs text-slate-500">Responsável</span>{snapshot.seller?.display_name} · {snapshot.seller?.business_whatsapp}</p></div>
      {result?.status === "fora_da_tabela" ? <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm"><p className="font-semibold text-amber-900">{outsideLabels[result.motivo] ?? result.motivo}</p><p className="mt-1 text-amber-800">Motivo preservado no snapshot · Teto {result.teto_centavos === null ? "—" : formatBRLFromCents(result.teto_centavos)} · Cobre desde {result.cobre_desde ?? "—"}</p></div> : result?.status === "ok" ? <>
        <div className="flex flex-wrap gap-4 text-sm text-slate-700"><span>Categoria: {result.categoria}</span><span>Faixa FIPE: {result.faixa.map((value) => formatBRLFromCents(value)).join(" a ")}</span><span>Participação: {formatBRLFromCents(result.participacao.valor_centavos)}</span><span>Adesão da tabela: {formatBRLFromCents(result.adesao_original_centavos)}</span>{result.cobra_rastreador && <Badge tone="warning">Rastreador exigido</Badge>}</div>
        <div className="grid gap-3 lg:grid-cols-3">{result.planos.map((plan: SnapshotPlan) => <div key={plan.plano} className={`rounded-lg border p-4 ${plan.selecionado ? "border-brand bg-teal-50/40" : "border-slate-200"}`}><div className="flex items-center justify-between"><h4 className="font-semibold text-slate-900">{plan.nome}</h4>{plan.selecionado && <Badge tone="success">Escolhido</Badge>}</div><p className="mt-3 text-sm">Mensalidade original: {formatBRLFromCents(plan.mensalidade_original_centavos)}</p><p className="text-sm">Adicionais: {formatBRLFromCents(plan.adicionais_centavos)}</p><p className="text-sm">Cupom: {plan.cupom_pct}%</p><p className="text-base font-bold text-slate-950">Mensalidade final: {formatBRLFromCents(plan.mensalidade_final_centavos)}</p><p className="mt-2 text-sm">Adesão: {formatBRLFromCents(plan.adesao_original_centavos)} → {formatBRLFromCents(plan.adesao_final_centavos)}</p><ul className="mt-3 space-y-1 text-xs text-slate-600">{plan.servicos.map((service, index) => <li key={`${service.servico}-${index}`}>{service.texto}</li>)}{plan.adicionais.filter((item) => item.marcado).map((item) => <li key={item.adicional}>Adicional: {item.nome} · {formatBRLFromCents(item.preco_centavos)}</li>)}</ul></div>)}</div>
      </> : null}
      <p className="text-xs text-slate-400">Snapshot v{snapshot.schema_version} · motor {snapshot.engine_version} · emitida {formatDateBR(snapshot.created_at)}</p>
      {quote.status === "ok" && <ProposalControls quoteId={quote.id} proposals={quote.proposals.map((proposal) => ({ id: proposal.id, expiresAt: proposal.expires_at, revokedAt: proposal.revoked_at, active: !proposal.revoked_at && new Date(proposal.expires_at).getTime() > new Date().getTime() }))} />}
    </>}
  </CardContent></Card>;
}
