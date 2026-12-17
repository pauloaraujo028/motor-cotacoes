"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { changeNegotiationStageAction } from "@/app/actions/commercial";
import { Button } from "@/components/ui/button";

const stageLabels = { novo_lead: "Novo lead", cotacao: "Cotação", em_negociacao: "Em negociação", venda: "Venda", perdida: "Perdida" } as const;

export function StageEditor({ negotiationId, currentStage }: { negotiationId: string; currentStage: keyof typeof stageLabels }) {
  const router = useRouter();
  const [stage, setStage] = useState(currentStage);
  const [lostReason, setLostReason] = useState("");
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  function submit() {
    setMessage("");
    startTransition(async () => {
      const result = await changeNegotiationStageAction({ negotiationId, stage, lostReason });
      setMessage(result.message ?? (result.ok ? "Etapa atualizada." : "Não foi possível atualizar a etapa."));
      if (result.ok) router.refresh();
    });
  }
  return <div className="flex flex-col gap-3 sm:flex-row sm:items-end"><label className="flex-1"><span className="mb-1.5 block text-sm font-medium text-slate-700">Etapa comercial</span><select className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm" value={stage} onChange={(event) => setStage(event.target.value as typeof stage)}>{Object.entries(stageLabels).map(([id, name]) => <option value={id} key={id}>{name}</option>)}</select></label>{stage === "perdida" && <label className="flex-[2]"><span className="mb-1.5 block text-sm font-medium text-slate-700">Motivo da perda</span><input value={lostReason} onChange={(event) => setLostReason(event.target.value)} maxLength={500} className="h-11 w-full rounded-lg border border-slate-200 px-3 text-sm" required /></label>}<Button variant="secondary" onClick={submit} disabled={pending}>{pending ? "Salvando…" : "Atualizar etapa"}</Button>{message && <span role="status" className="text-sm text-slate-600">{message}</span>}</div>;
}
