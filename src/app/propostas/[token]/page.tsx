import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { getPublicProposal } from "@/lib/proposals/public.server";
import { formatBRLFromCents } from "@/lib/format";
import { ProposalPrintButton } from "@/components/commercial/proposal-print-button";

export const metadata: Metadata = {
  title: "Proposta comercial | Vértice Proteção Veicular",
  robots: { index: false, follow: false },
};

function formatDate(value: string) {
  const [year, month, day] = value.split("-");
  return `${day}/${month}/${year}`;
}

const vehicleTypes: Record<string, string> = { carro: "Carro", moto: "Motocicleta", caminhao: "Caminhão" };

export default function PublicProposalPage({ params }: { params: Promise<{ token: string }> }) {
  return <Suspense fallback={<main className="min-h-screen bg-slate-100 p-8 text-center text-slate-600">Carregando proposta…</main>}><ProposalContent params={params} /></Suspense>;
}

async function ProposalContent({ params }: { params: Promise<{ token: string }> }) {
  // Proposal validity and the Supabase client are evaluated per request.
  await connection();
  const { token } = await params;
  const proposal = await getPublicProposal(token);
  if (!proposal) return <UnavailableProposal />;
  const whatsapp = proposal.seller.business_whatsapp.replace(/\D/g, "");

  return <main className="min-h-screen bg-slate-100 px-3 py-5 text-slate-900 sm:px-6 sm:py-10 print:bg-white print:p-0">
    <article className="proposal-sheet mx-auto max-w-5xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl print:max-w-none print:rounded-none print:border-0 print:shadow-none">
      <header className="bg-slate-950 px-5 py-7 text-white sm:px-10 sm:py-9 print:bg-white print:text-slate-950">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div><p className="text-xs font-bold uppercase tracking-[0.22em] text-teal-300 print:text-teal-800">Vértice</p><h1 className="mt-1 text-2xl font-semibold sm:text-3xl">Proteção Veicular</h1><p className="mt-2 text-sm text-slate-300 print:text-slate-600">Proposta comercial personalizada</p></div>
          <div className="sm:text-right"><p className="text-xs uppercase tracking-wide text-slate-400 print:text-slate-500">Cotação</p><p className="text-2xl font-bold">#{proposal.quote_number}</p><p className="mt-1 text-sm text-slate-300 print:text-slate-600">Emitida em {formatDate(proposal.quote_date)}</p></div>
        </div>
      </header>

      <div className="space-y-7 px-5 py-6 sm:px-10 sm:py-9">
        <section className="grid gap-5 rounded-xl bg-slate-50 p-4 sm:grid-cols-2 sm:p-5">
          <div><h2 className="text-xs font-bold uppercase tracking-wide text-slate-500">Cliente</h2><p className="mt-2 text-lg font-semibold">{proposal.customer_name}</p></div>
          <div><h2 className="text-xs font-bold uppercase tracking-wide text-slate-500">Veículo cotado</h2><p className="mt-2 font-semibold">{proposal.vehicle.make} {proposal.vehicle.model}</p><p className="text-sm text-slate-600">{proposal.vehicle.version}{proposal.vehicle.model_year ? ` · ${proposal.vehicle.model_year}` : ""}</p><p className="mt-1 text-sm text-slate-600">{vehicleTypes[proposal.vehicle.type] ?? proposal.vehicle.type} · {proposal.vehicle.circulation_uf ?? proposal.uf ?? "UF não informada"}</p><p className="mt-2 text-lg font-bold">FIPE {formatBRLFromCents(proposal.fipe_value_cents)}</p></div>
        </section>

        <section>
          <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between"><div><h2 className="text-xl font-semibold">Planos disponíveis</h2><p className="text-sm text-slate-500">Compare as opções calculadas para este veículo e região.</p></div><p className="text-sm font-medium text-slate-700">Regional {proposal.regional}</p></div>
          <div className="grid gap-4 lg:grid-cols-3">
            {proposal.plans.map((plan, index) => <section key={`${plan.name}-${index}`} className={`flex flex-col rounded-xl border p-4 sm:p-5 print:break-inside-avoid ${plan.selected ? "border-teal-700 bg-teal-50/50 ring-1 ring-teal-700" : "border-slate-200 bg-white"}`}>
              <div className="flex min-h-12 items-start justify-between gap-2"><h3 className="text-lg font-semibold">{plan.name}</h3>{plan.selected && <span className="rounded-full bg-teal-800 px-2.5 py-1 text-xs font-bold text-white">Escolhido</span>}</div>
              <div className="mt-4 space-y-2 border-y border-slate-200 py-4">
                <p className="text-xs text-slate-500">Mensalidade original</p><p className="text-xl font-bold">{formatBRLFromCents(plan.monthly_original_cents)}</p>
                <p className="text-sm font-semibold text-teal-800">Mensalidade final: {formatBRLFromCents(plan.monthly_final_cents)}</p>
                {(plan.additionals_cents > 0 || plan.coupon_percent > 0) && <p className="text-xs text-slate-500">Adicionais: {formatBRLFromCents(plan.additionals_cents)} · cupom: {plan.coupon_percent}%</p>}
              </div>
              <div className="grid grid-cols-2 gap-3 py-4 text-sm"><div><p className="text-xs text-slate-500">Adesão</p><p className="font-semibold">{formatBRLFromCents(plan.adhesion_final_cents)}</p>{plan.adhesion_original_cents !== plan.adhesion_final_cents && <p className="text-xs text-slate-500">Original {formatBRLFromCents(plan.adhesion_original_cents)}</p>}</div><div><p className="text-xs text-slate-500">Participação</p><p className="font-semibold">{formatBRLFromCents(proposal.participation.valor_centavos)}</p><p className="text-xs text-slate-500">{proposal.participation.tipo === "percentual" ? `${(proposal.participation.bps ?? 0) / 100}% da FIPE` : "Valor fixo"}</p></div></div>
              <div className="flex-1 border-t border-slate-200 pt-4"><h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">Serviços inclusos</h4><ul className="mt-2 space-y-1.5 text-sm text-slate-700">{plan.services.map((service, serviceIndex) => <li key={`${service.name}-${serviceIndex}`}>{service.text}</li>)}</ul>{plan.additionals.some((additional) => additional.selected) && <><h4 className="mt-4 text-xs font-bold uppercase tracking-wide text-slate-500">Adicionais selecionados</h4><ul className="mt-2 space-y-1.5 text-sm text-slate-700">{plan.additionals.filter((additional) => additional.selected).map((additional, additionalIndex) => <li key={`${additional.name}-${additionalIndex}`} className="flex justify-between gap-2"><span>{additional.name}</span><span>{formatBRLFromCents(additional.price_cents)}</span></li>)}</ul></>}</div>
            </section>)}
          </div>
          {proposal.tracker_required && <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm font-medium text-amber-900">Esta faixa de cobertura exige rastreador.</p>}
        </section>

        <section className="grid gap-4 rounded-xl border border-slate-200 p-4 sm:grid-cols-2 sm:p-5"><div><h2 className="text-xs font-bold uppercase tracking-wide text-slate-500">Validade da proposta</h2><p className="mt-2 text-lg font-semibold">Até {formatDate(proposal.valid_until)}</p><p className="mt-1 text-xs text-slate-500">Tabela: {proposal.price_table.name}</p></div><div><h2 className="text-xs font-bold uppercase tracking-wide text-slate-500">Consultor responsável</h2><p className="mt-2 font-semibold">{proposal.seller.display_name}</p>{whatsapp ? <a className="mt-1 inline-block text-sm font-semibold text-teal-800 underline print:text-slate-900" href={`https://wa.me/${whatsapp}`}>WhatsApp comercial: {proposal.seller.business_whatsapp}</a> : <p className="mt-1 text-sm">{proposal.seller.business_whatsapp}</p>}</div></section>
        <footer className="flex flex-col gap-3 border-t border-slate-200 pt-5 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between"><p>Esta proposta reflete os valores registrados na cotação indicada. Condições válidas até {formatDate(proposal.valid_until)}.</p><ProposalPrintButton /></footer>
      </div>
    </article>
  </main>;
}

function UnavailableProposal() {
  return <main className="flex min-h-screen items-center justify-center bg-slate-100 p-5"><section className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-lg"><p className="text-xs font-bold uppercase tracking-[0.2em] text-teal-700">Vértice Proteção Veicular</p><h1 className="mt-4 text-2xl font-semibold text-slate-900">Proposta indisponível</h1><p className="mt-2 text-sm text-slate-600">Este link é inválido, expirou ou foi revogado. Solicite ao consultor um novo link de proposta.</p></section></main>;
}
