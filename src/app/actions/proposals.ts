"use server";

import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { getCurrentProfile } from "@/lib/auth/dal";
import { createSupabaseAdminClient } from "@/lib/supabase/admin.server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type ProposalActionResult =
  | { ok: true; proposalId: string; token?: string; expiresAt?: string; message: string }
  | { ok: false; message: string };

export async function generateProposalAction(input: unknown): Promise<ProposalActionResult> {
  const parsed = z.string().uuid().safeParse(input);
  if (!parsed.success) return { ok: false, message: "Cotação inválida." };
  const profile = await getCurrentProfile();
  if (!profile) return { ok: false, message: "Sua sessão expirou ou seu usuário está inativo." };
  const supabase = await createSupabaseServerClient();
  const { data: quote, error: quoteError } = await supabase.from("quotes")
    .select("id,selected_plan_id,valid_until").eq("id", parsed.data).maybeSingle();
  if (quoteError || !quote) return { ok: false, message: "Cotação não encontrada ou fora do seu escopo." };
  const { data: snapshot, error: snapshotError } = await supabase.from("quote_snapshots")
    .select("payload").eq("quote_id", quote.id).maybeSingle();
  if (snapshotError || !snapshot?.payload) return { ok: false, message: "Snapshot da cotação indisponível." };
  const payload = snapshot.payload as Record<string, unknown>;
  const result = payload.result as { status?: string; planos?: Array<{ plano?: string; nome?: string; selecionado?: boolean }> } | undefined;
  const selected = result?.planos?.filter((plan) => plan.selecionado) ?? [];
  if (result?.status !== "ok" || selected.length !== 1 || selected[0]?.plano !== quote.selected_plan_id) {
    return { ok: false, message: "Só é possível publicar uma cotação válida com exatamente um plano escolhido no snapshot." };
  }
  const token = randomBytes(32).toString("hex");
  const tokenHash = createHash("sha256").update(token, "utf8").digest("hex");
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.rpc("publish_quote_proposal", {
    p_quote_id: quote.id,
    p_token_hash: `\\x${tokenHash}`,
    p_actor_id: profile.id,
  });
  if (error || !data?.[0]?.proposal_id) {
    console.error("Publicação de proposta recusada", error?.code ?? "sem código");
    if (error?.code === "22023") return { ok: false, message: "Esta cotação expirou e não pode mais ser publicada." };
    if (error?.code === "P0002") return { ok: false, message: "Não foi encontrada uma cotação válida com plano escolhido." };
    return { ok: false, message: "Não foi possível gerar a proposta. Confira o acesso à negociação." };
  }
  return { ok: true, proposalId: data[0].proposal_id, token, expiresAt: data[0].expires_at, message: "Proposta publicada. Copie o link agora; o token não poderá ser recuperado depois." };
}

export async function revokeProposalAction(input: unknown): Promise<ProposalActionResult> {
  const parsed = z.string().uuid().safeParse(input);
  if (!parsed.success) return { ok: false, message: "Proposta inválida." };
  const profile = await getCurrentProfile();
  if (!profile) return { ok: false, message: "Sua sessão expirou ou seu usuário está inativo." };
  const supabase = await createSupabaseServerClient();
  const { data: proposal, error: proposalError } = await supabase.from("public_proposals")
    .select("id,quote_id").eq("id", parsed.data).maybeSingle();
  if (proposalError || !proposal) return { ok: false, message: "Proposta não encontrada ou fora do seu escopo." };
  const admin = createSupabaseAdminClient();
  const { error } = await admin.rpc("revoke_public_proposal", {
    p_proposal_id: proposal.id,
    p_actor_id: profile.id,
  });
  if (error) return { ok: false, message: "Não foi possível revogar esta proposta." };
  return { ok: true, proposalId: proposal.id, message: "Link público revogado." };
}
