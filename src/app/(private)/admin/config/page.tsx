import Link from "next/link";
import { requireAdminProfile } from "@/lib/auth/dal";

const sections = [
  ["regionals", "Regionais e UFs", "Áreas atendidas e distribuição por estado"],
  ["bases", "Bases comerciais", "Bases e regionais vinculadas"],
  ["services", "Serviços", "Catálogo de serviços e descrições"],
  ["additionals", "Adicionais", "Preços padrão e conflitos"],
  ["plans", "Planos", "Composição de serviços e adicionais por regional"],
  ["pricing", "Tabelas de preços", "Vigências, faixas FIPE e valores em centavos"],
];

export default async function AdminConfigIndex() {
  await requireAdminProfile();
  return <div className="space-y-5"><div><h1 className="text-2xl font-bold text-slate-900">Configurações comerciais</h1><p className="mt-1 text-sm text-slate-600">Gerencie os catálogos usados nas próximas cotações.</p></div><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{sections.map(([id, title, description]) => <Link key={id} href={`/admin/config/${id}`} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-teal-500"><h2 className="font-semibold text-slate-900">{title}</h2><p className="mt-1 text-sm text-slate-600">{description}</p><span className="mt-4 inline-block text-sm font-semibold text-teal-800">Abrir →</span></Link>)}</div></div>;
}
