import Link from "next/link";
import { Plus, Search } from "lucide-react";
import { requireProfile } from "@/lib/auth/dal";
import { getNegotiations, getNegotiationOwners } from "@/lib/commercial/data.server";
import { formatDateBR } from "@/lib/format";
import type { NegotiationStage } from "@/lib/dashboard/data.server";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

const stages: Record<NegotiationStage, { name: string; tone: "neutral" | "success" | "warning" | "danger" }> = {
  novo_lead: { name: "Novo lead", tone: "neutral" }, cotacao: { name: "Cotação", tone: "warning" },
  em_negociacao: { name: "Em negociação", tone: "warning" }, venda: { name: "Venda", tone: "success" }, perdida: { name: "Perdida", tone: "danger" },
};

export default async function NegotiationsPage({ searchParams }: { searchParams: Promise<{ q?: string; stage?: string; owner?: string; from?: string; to?: string }> }) {
  await requireProfile();
  const params = await searchParams;
  const [rows, owners] = await Promise.all([
    getNegotiations({ search: params.q, stage: params.stage, ownerId: params.owner, createdFrom: params.from, createdTo: params.to }),
    getNegotiationOwners(),
  ]);
  return <>
    <PageHeader title="Negociações" description="Pesquise clientes, veículos e acompanhe cada oportunidade no seu escopo autorizado." action={<Link href="/negotiations/new"><Button><Plus size={17} />Nova negociação</Button></Link>} />
    <form className="mb-5 grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 xl:grid-cols-[1.5fr_190px_170px_170px_220px_auto]">
      <label className="relative"><span className="sr-only">Pesquisar cliente, placa ou veículo</span><Search size={17} className="absolute left-3 top-3 text-slate-400" /><input name="q" defaultValue={params.q} placeholder="Cliente, placa, marca ou modelo" className="h-11 w-full rounded-lg border border-slate-200 pl-10 pr-3 text-sm outline-none focus:border-brand" /></label>
      <label><span className="sr-only">Filtrar por etapa</span><select name="stage" defaultValue={params.stage ?? ""} className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"><option value="">Todas as etapas</option>{Object.entries(stages).map(([id, stage]) => <option key={id} value={id}>{stage.name}</option>)}</select></label>
      <label><span className="sr-only">Criada a partir de</span><input aria-label="Criada a partir de" type="date" name="from" defaultValue={params.from} className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm" /></label>
      <label><span className="sr-only">Criada até</span><input aria-label="Criada até" type="date" name="to" defaultValue={params.to} className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm" /></label>
      <label><span className="sr-only">Vendedor responsável</span><select name="owner" defaultValue={params.owner ?? ""} className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"><option value="">Todos os responsáveis</option>{owners.map((owner) => <option key={owner.id} value={owner.id}>{owner.display_name}</option>)}</select></label>
      <Button type="submit" variant="secondary">Filtrar</Button>
    </form>
    {rows.length === 0 ? <Card className="p-8 text-center"><p className="font-medium text-slate-900">Nenhuma negociação encontrada</p><p className="mt-1 text-sm text-slate-500">Ajuste a pesquisa ou crie uma negociação.</p></Card> : <div className="overflow-hidden rounded-xl border border-slate-200 bg-white"><div className="hidden grid-cols-[1.2fr_1.3fr_1fr_1fr_140px] gap-3 border-b border-slate-100 px-5 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500 md:grid"><span>Cliente</span><span>Veículo</span><span>Responsável</span><span>Criada em</span><span>Etapa</span></div><div className="divide-y divide-slate-100">{rows.map((row) => <Link key={row.id} href={`/negotiations/${row.id}`} className="grid gap-2 px-5 py-4 transition hover:bg-slate-50 md:grid-cols-[1.2fr_1.3fr_1fr_1fr_140px] md:items-center md:gap-3"><span><span className="block font-semibold text-slate-900">{row.clientName}</span><span className="text-xs text-slate-500">{row.phone}</span></span><span><span className="block font-medium text-slate-800">{row.make} {row.model}</span><span className="text-xs text-slate-500">{row.version} · {row.plate}</span></span><span className="text-sm text-slate-600">{row.ownerName}</span><span className="text-sm text-slate-600">{formatDateBR(row.createdAt)}</span><span><Badge tone={stages[row.stage].tone}>{stages[row.stage].name}</Badge></span></Link>)}</div></div>}
  </>;
}
