import Link from "next/link";
import { requireProfile } from "@/lib/auth/dal";
import { getNegotiations } from "@/lib/commercial/data.server";
import type { NegotiationStage } from "@/lib/dashboard/data.server";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

const columns: Array<{ id: NegotiationStage; name: string; tone: "neutral" | "success" | "warning" | "danger" }> = [
  { id: "novo_lead", name: "Novo lead", tone: "neutral" }, { id: "cotacao", name: "Cotação", tone: "warning" },
  { id: "em_negociacao", name: "Em negociação", tone: "warning" }, { id: "venda", name: "Venda", tone: "success" }, { id: "perdida", name: "Perdida", tone: "danger" },
];

export default async function FunnelPage() {
  await requireProfile();
  const rows = await getNegotiations();
  return <><PageHeader title="Funil comercial" description="Acompanhe as oportunidades por etapa e abra uma negociação para avançá-la." /><div className="grid gap-4 xl:grid-cols-5">{columns.map((column) => <section key={column.id} className="min-w-0"><div className="mb-3 flex items-center justify-between"><h2 className="font-semibold text-slate-800">{column.name}</h2><Badge>{rows.filter((row) => row.stage === column.id).length}</Badge></div><div className="space-y-3">{rows.filter((row) => row.stage === column.id).map((row) => <Link key={row.id} href={`/negotiations/${row.id}`}><Card className="p-4 transition hover:border-brand"><p className="font-semibold text-slate-900">{row.clientName}</p><p className="mt-1 text-sm text-slate-600">{row.make} {row.model}</p><p className="mt-1 text-xs text-slate-500">{row.plate} · {row.ownerName}</p><Badge tone={column.tone} className="mt-3">{column.name}</Badge></Card></Link>)}</div></section>)}</div></>;
}
