"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { generateProposalAction, revokeProposalAction } from "@/app/actions/proposals";
import { formatDateBR } from "@/lib/format";
import { Button } from "@/components/ui/button";

type ExistingProposal = { id: string; expiresAt: string; revokedAt: string | null; active?: boolean };

export function ProposalControls({ quoteId, proposals }: { quoteId: string; proposals: ExistingProposal[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [created, setCreated] = useState<ExistingProposal & { token: string } | null>(null);
  const [message, setMessage] = useState("");
  const [copied, setCopied] = useState(false);
  const activeFromDatabase = proposals.find((proposal) => proposal.active);
  const active = created ?? activeFromDatabase;
  const link = active && "token" in active && typeof window !== "undefined" ? `${window.location.origin}/propostas/${active.token}` : "";

  function generate() {
    setMessage("");
    startTransition(async () => {
      const result = await generateProposalAction(quoteId);
      if (!result.ok) { setMessage(result.message); return; }
      if (result.token && result.expiresAt) setCreated({ id: result.proposalId, expiresAt: result.expiresAt, revokedAt: null, token: result.token });
      setMessage(result.message);
    });
  }

  function revoke() {
    if (!active) return;
    setMessage("");
    startTransition(async () => {
      const result = await revokeProposalAction(active.id);
      setMessage(result.message);
      if (result.ok) { setCreated(null); router.refresh(); }
    });
  }

  async function copyLink() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setMessage("Link copiado.");
    } catch {
      setMessage("Não foi possível copiar automaticamente. Selecione e copie o link exibido.");
    }
  }

  return <div className="mt-4 border-t border-slate-200 pt-3">
    {active ? <div className="space-y-2"><p className="text-sm font-medium text-emerald-800">Proposta publicada · válida até {formatDateBR(active.expiresAt)}</p>{link ? <><input aria-label="Link público da proposta" readOnly value={link} onFocus={(event) => event.currentTarget.select()} className="h-10 w-full rounded-md border border-slate-200 px-2 text-xs" /><div className="flex flex-wrap gap-2"><Button size="sm" variant="secondary" onClick={copyLink}>{copied ? "Copiado" : "Copiar link"}</Button><a href={link} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50">Visualizar proposta</a></div></> : <p className="text-xs text-slate-500">O token só é exibido na criação; esta página pode revogar o link, mas não recuperá-lo após recarregar.</p>}<Button size="sm" variant="danger" onClick={revoke} disabled={pending}>{pending ? "Revogando…" : "Revogar link"}</Button></div> : <Button size="sm" variant="outline" onClick={generate} disabled={pending}>{pending ? "Gerando…" : "Gerar proposta pública"}</Button>}
    {message && <p role="status" className="mt-2 text-xs text-slate-600">{message}</p>}
  </div>;
}
