import { Suspense } from "react";
import Link from "next/link";
import { Activity, CircleDollarSign, Handshake, TrendingUp } from "lucide-react";
import { requireProfile } from "@/lib/auth/dal";
import { getDashboardData, type NegotiationStage } from "@/lib/dashboard/data.server";
import { formatDateBR } from "@/lib/format";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingState } from "@/components/ui/loading-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const stageLabels: Record<NegotiationStage, { label: string; tone: "neutral" | "success" | "warning" | "danger" }> = {
  novo_lead: { label: "Novo lead", tone: "neutral" },
  cotacao: { label: "Cotação", tone: "warning" },
  em_negociacao: { label: "Em negociação", tone: "warning" },
  venda: { label: "Venda", tone: "success" },
  perdida: { label: "Perdida", tone: "danger" },
};

export default function DashboardPage() {
  return <Suspense fallback={<LoadingState label="Carregando indicadores comerciais" />}><DashboardContent /></Suspense>;
}

async function DashboardContent() {
  const profile = await requireProfile();
  const data = await getDashboardData();
  const rolePhrase = profile.role === "admin" ? "consolidada de toda a operação" : "das suas negociações";

  return (
    <>
      <PageHeader title={`Olá, ${profile.displayName.split(" ")[0]}`} description={`Acompanhe a visão ${rolePhrase}. Os indicadores são atualizados a partir dos registros do sistema.`} />
      <section aria-label="Indicadores comerciais" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard title="Negociações" value={String(data.total)} caption="Total no seu escopo de acesso" icon={Handshake} tone="blue" />
        <StatCard title="Em andamento" value={String(data.inProgress)} caption="Leads, cotações e negociações" icon={Activity} tone="amber" />
        <StatCard title="Vendas realizadas" value={String(data.sales)} caption="Negociações na etapa de venda" icon={CircleDollarSign} tone="green" />
        <StatCard title="Taxa de conversão" value={`${data.conversion.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`} caption="Vendas sobre o total de negociações" icon={TrendingUp} />
      </section>

      <section className="mt-8">
        <div className="mb-4 flex items-end justify-between"><div><h2 className="text-lg font-semibold text-slate-900">Negociações recentes</h2><p className="mt-1 text-sm text-slate-500">Últimas atualizações no seu escopo de acesso.</p></div></div>
        <Card className="overflow-hidden">
          {data.recent.length === 0 ? <EmptyState title="Nenhuma negociação por enquanto" description="Quando uma negociação for cadastrada, ela aparecerá aqui junto com seu status atual." /> : (
            <Table className="min-w-[680px]">
                <TableHeader><tr><TableHead>Cliente</TableHead><TableHead>Veículo</TableHead><TableHead>Etapa</TableHead><TableHead>Atualizada em</TableHead></tr></TableHeader>
                <TableBody>
                  {data.recent.map((item) => {
                    const stage = stageLabels[item.stage];
                    return <TableRow key={item.id}><TableCell className="font-medium text-slate-900"><Link className="hover:text-brand hover:underline" href={`/negotiations/${item.id}`}>{item.clientName}</Link></TableCell><TableCell className="text-slate-600">{item.vehicleName}</TableCell><TableCell><Badge tone={stage.tone}>{stage.label}</Badge></TableCell><TableCell className="text-slate-500">{formatDateBR(item.updatedAt)}</TableCell></TableRow>;
                  })}
                </TableBody>
            </Table>
          )}
        </Card>
      </section>
    </>
  );
}
