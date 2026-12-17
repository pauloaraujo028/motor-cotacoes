"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle, Save } from "lucide-react";
import { toast } from "sonner";
import { updateProfileAccessAction } from "@/app/actions/users";
import type { ProfileAccessInput } from "@/lib/auth/schemas";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

export function ProfileAccessEditor({ user, isSelf }: { user: { id: string; role: "admin" | "vendedor"; isActive: boolean }; isSelf: boolean }) {
  const router = useRouter();
  const [role, setRole] = useState(user.role);
  const [isActive, setIsActive] = useState(user.isActive);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const changed = role !== user.role || isActive !== user.isActive;

  function save() {
    const input: ProfileAccessInput = { profileId: user.id, role, isActive };
    startTransition(async () => {
      const result = await updateProfileAccessAction(input);
      setConfirmOpen(false);
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      toast.success("Permissões atualizadas.");
      router.refresh();
    });
  }

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <label className="sr-only" htmlFor={`role-${user.id}`}>Perfil</label>
      <select id={`role-${user.id}`} value={role} disabled={isSelf || pending} onChange={(event) => setRole(event.target.value as typeof role)} className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-700 disabled:bg-slate-100">
        <option value="vendedor">Vendedor</option><option value="admin">Administrador</option>
      </select>
      <label className={`flex h-9 items-center gap-2 rounded-lg border border-slate-200 px-2.5 text-xs font-medium ${isSelf ? "text-slate-400" : "text-slate-600"}`}>
        <input type="checkbox" checked={isActive} disabled={isSelf || pending} onChange={(event) => setIsActive(event.target.checked)} className="size-4 accent-teal-700" />Ativo
      </label>
      <Button variant="outline" size="sm" disabled={isSelf || !changed || pending} onClick={() => setConfirmOpen(true)}>
        {pending ? <LoaderCircle size={15} className="animate-spin" /> : <Save size={15} />}<span className="sr-only sm:not-sr-only">Salvar</span>
      </Button>
      <ConfirmDialog
        open={confirmOpen}
        title="Confirmar alteração de acesso"
        description={`O usuário ficará ${isActive ? "ativo" : "inativo"} e terá o perfil ${role === "admin" ? "administrador" : "vendedor"}.`}
        confirmLabel="Salvar acesso"
        pending={pending}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={save}
      />
    </div>
  );
}
