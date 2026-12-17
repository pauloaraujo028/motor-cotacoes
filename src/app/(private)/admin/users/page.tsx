import { Suspense } from "react";
import { ShieldCheck, Users } from "lucide-react";
import { requireAdminProfile } from "@/lib/auth/dal";
import { getAdminUsers } from "@/lib/admin/users.server";
import { formatDateBR } from "@/lib/format";
import { PageHeader } from "@/components/page-header";
import { CreateSellerForm } from "@/components/admin/create-seller-form";
import { ProfileAccessEditor } from "@/components/admin/profile-access-editor";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingState } from "@/components/ui/loading-state";

export default function AdminUsersPage() {
  return <Suspense fallback={<LoadingState label="Carregando usuários" />}><AdminUsersContent /></Suspense>;
}

async function AdminUsersContent() {
  const currentProfile = await requireAdminProfile();
  const users = await getAdminUsers();

  return (
    <>
      <PageHeader title="Usuários" description="Gerencie os acessos à operação Vértice." />
      <div className="mb-7"><CreateSellerForm /></div>
      <section>
        <div className="mb-4 flex items-center gap-2"><Users size={19} className="text-slate-500" /><h2 className="text-lg font-semibold text-slate-900">Contas cadastradas</h2><Badge>{users.length}</Badge></div>
        <Card className="overflow-hidden">
          {users.length === 0 ? <EmptyState title="Nenhum usuário cadastrado" description="As contas autorizadas aparecerão nesta lista." icon={<Users size={20} />} /> : (
            <div className="divide-y divide-slate-100">
              {users.map((user) => {
                const isSelf = currentProfile.id === user.id;
                return (
                  <article key={user.id} className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                    <div className="flex min-w-0 items-start gap-3">
                      <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-slate-100 text-sm font-semibold text-slate-600">{user.displayName.slice(0, 1).toUpperCase()}</div>
                      <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><p className="truncate text-sm font-semibold text-slate-900">{user.displayName}</p>{isSelf && <Badge>Você</Badge>}{!user.isActive && <Badge tone="danger">Inativo</Badge>}</div><p className="mt-0.5 truncate text-sm text-slate-500">{user.email}</p><p className="mt-1 text-xs text-slate-400">WhatsApp comercial: {user.businessWhatsapp} · Desde {formatDateBR(user.createdAt)}</p></div>
                    </div>
                    <div className="flex items-center justify-between gap-3 sm:justify-end"><Badge tone={user.role === "admin" ? "success" : "neutral"}>{user.role === "admin" ? <><ShieldCheck size={13} className="mr-1" />Administrador</> : "Vendedor"}</Badge><ProfileAccessEditor user={user} isSelf={isSelf} /></div>
                  </article>
                );
              })}
            </div>
          )}
        </Card>
        <p className="mt-3 text-xs text-slate-500">Seu próprio perfil e status não podem ser alterados por esta tela.</p>
      </section>
    </>
  );
}
