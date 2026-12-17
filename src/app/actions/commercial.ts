"use server";

import { z } from "zod";
import { getCurrentProfile } from "@/lib/auth/dal";
import { calculateQuote } from "@/lib/quote-engine/calculate.ts";
import type { QuoteInput, QuoteResult } from "@/lib/quote-engine/types.ts";
import { loadQuoteDataset } from "@/lib/supabase/quote-dataset.server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin.server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { negotiationFormSchema, parseBRLToCents, quoteSelectionSchema, stageSchema } from "@/lib/commercial/schemas";
import { normalizeVehicleText } from "@/lib/quote-engine/vehicle.ts";

export type ActionResult = { ok: true; id?: string; message?: string } | { ok: false; message: string };
const ENGINE_VERSION = "1.0.0";

export async function getVehicleCatalogSuggestionsAction(input: unknown): Promise<string[]> {
  if (!await getCurrentProfile()) return [];
  const parsed = z.object({ type: z.enum(["carro", "moto", "caminhao"]), make: z.string().trim().min(1).max(100) }).safeParse(input);
  if (!parsed.success) return [];
  const dataset = await loadQuoteDataset();
  const allowed = parsed.data.type === "moto" ? ["moto"] : parsed.data.type === "caminhao" ? ["caminhao"] : ["carro", "importado", "caminhonete_especial", "van"];
  const brand = normalizeVehicleText(parsed.data.make);
  const suggestions = Object.values(dataset.listas_de_veiculos).flatMap((list) => allowed.flatMap((category) =>
    (list[category] ?? []).filter((record) => normalizeVehicleText(record.marca) === brand)
      .flatMap((record) => [...record.versoes, ...record.familias]),
  ));
  return [...new Set(suggestions)].sort((a, b) => a.localeCompare(b, "pt-BR")).slice(0, 500);
}

export async function createNegotiationAction(input: unknown): Promise<ActionResult> {
  const parsed = negotiationFormSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Confira os dados informados." };
  const profile = await getCurrentProfile();
  if (!profile) return { ok: false, message: "Sua sessão expirou ou o usuário está inativo." };
  const supabase = await createSupabaseServerClient();
  const form = parsed.data;
  const fipeCents = parseBRLToCents(form.fipeValue);
  if (fipeCents === null) return { ok: false, message: "Informe um valor FIPE válido." };
  const [{ data: base, error: baseError }, { data: uf, error: ufError }] = await Promise.all([
    supabase.from("sales_bases").select("id").eq("id", form.baseId).eq("is_active", true).maybeSingle(),
    supabase.from("regional_ufs").select("uf").eq("uf", form.uf.toUpperCase()).maybeSingle(),
  ]);
  if (baseError || !base) return { ok: false, message: "A base selecionada não está disponível." };
  if (ufError || !uf) return { ok: false, message: "A UF informada não consta na configuração comercial." };

  let clientId = form.existingClientId || null;
  let ownerId = profile.id;
  let createdClientId: string | null = null;
  let vehicleId: string | null = null;
  let negotiationId: string | null = null;
  if (clientId) {
    const { data: existing, error } = await supabase.from("clients").select("id,owner_id").eq("id", clientId).maybeSingle();
    if (error || !existing) return { ok: false, message: "O cliente selecionado não está no seu escopo de acesso." };
    ownerId = existing.owner_id;
    if (profile.role !== "admin" && ownerId !== profile.id) return { ok: false, message: "O cliente selecionado não pertence ao seu escopo." };
  } else {
    const { data: customer, error } = await supabase.from("clients").insert({
      owner_id: profile.id, full_name: form.clientName, phone: form.clientPhone, email: form.clientEmail,
    }).select("id").single();
    if (error || !customer) return { ok: false, message: "Não foi possível salvar os dados do cliente." };
    clientId = customer.id;
    createdClientId = customer.id;
  }

  try {
    const { data: vehicle, error: vehicleError } = await supabase.from("client_vehicles").insert({
      client_id: clientId, owner_id: ownerId, plate: form.plate.toUpperCase().replace(/\s/g, ""),
      vehicle_type: form.vehicleType, make: form.make.trim(), model: form.model.trim(),
      vehicle_version: form.model.trim(), model_year: form.modelYear || null,
      fipe_value_cents: fipeCents, fipe_code: form.fipeCode?.trim() || null, circulation_uf: form.uf.toUpperCase(),
    }).select("id").single();
    if (vehicleError || !vehicle) throw new Error("Não foi possível salvar o veículo.");
    vehicleId = vehicle.id;

    const { data: negotiation, error: negotiationError } = await supabase.from("negotiations").insert({
      owner_id: ownerId, client_id: clientId, client_vehicle_id: vehicle.id, base_id: base.id,
      stage: "novo_lead",
    }).select("id").single();
    if (negotiationError || !negotiation) throw new Error("Não foi possível criar a negociação.");
    negotiationId = negotiation.id;

    const { error: eventError } = await supabase.from("negotiation_events").insert({
      negotiation_id: negotiation.id, actor_id: profile.id, event_type: "negociacao_criada",
      note: "Cliente e veículo cadastrados.", metadata: { client_id: clientId, vehicle_id: vehicle.id },
    });
    if (eventError) throw new Error("A negociação foi criada, mas não foi possível registrar o evento inicial.");
    return { ok: true, id: negotiation.id };
  } catch (error) {
    let cleanupFailed = false;
    if (negotiationId && (await supabase.from("negotiations").delete().eq("id", negotiationId)).error) cleanupFailed = true;
    if (vehicleId && (await supabase.from("client_vehicles").delete().eq("id", vehicleId)).error) cleanupFailed = true;
    if (createdClientId && (await supabase.from("clients").delete().eq("id", createdClientId)).error) cleanupFailed = true;
    return { ok: false, message: cleanupFailed
      ? "Falha ao criar a negociação e a limpeza compensatória não foi confirmada. Avise o administrador para conferir os registros."
      : error instanceof Error ? error.message : "Falha ao criar negociação." };
  }
}

async function quoteContext(negotiationId: string) {
  const profile = await getCurrentProfile();
  if (!profile) throw new Error("Sua sessão expirou ou o usuário está inativo.");
  const supabase = await createSupabaseServerClient();
  const { data: negotiation, error } = await supabase.from("negotiations")
    .select("id,owner_id,client_id,client_vehicle_id,base_id,stage")
    .eq("id", negotiationId).maybeSingle();
  if (error || !negotiation) throw new Error("Negociação não encontrada ou fora do seu escopo.");
  if (profile.role !== "admin" && negotiation.owner_id !== profile.id) throw new Error("Acesso não autorizado.");
  if (!negotiation.base_id) throw new Error("Defina uma base comercial para esta negociação.");
  const { data: vehicle, error: vehicleError } = await supabase.from("client_vehicles")
    .select("id,vehicle_type,make,model,vehicle_version,model_year,fipe_value_cents,circulation_uf")
    .eq("id", negotiation.client_vehicle_id).maybeSingle();
  if (vehicleError || !vehicle) throw new Error("Veículo da negociação não encontrado.");
  const dataset = await loadQuoteDataset();
  const input: QuoteInput = {
    data: brazilToday(), base: negotiation.base_id, uf: vehicle.circulation_uf ?? undefined,
    tipo: vehicle.vehicle_type, marca: vehicle.make, modelo: vehicle.model,
    ...(vehicle.model_year ? { ano_modelo: vehicle.model_year } : {}),
    valor_fipe_centavos: Number(vehicle.fipe_value_cents),
  };
  if (!Number.isSafeInteger(input.valor_fipe_centavos)) throw new Error("Valor FIPE fora do intervalo seguro do motor.");
  return { profile, supabase, negotiation, vehicle, dataset, input };
}

function brazilToday() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export type QuotePreview = { ok: true; result: QuoteResult; date: string } | { ok: false; message: string };

export async function previewQuoteAction(negotiationId: unknown): Promise<QuotePreview> {
  const parsed = z.string().uuid().safeParse(negotiationId);
  if (!parsed.success) return { ok: false, message: "Negociação inválida." };
  try {
    const context = await quoteContext(parsed.data);
    return { ok: true, result: calculateQuote(context.input, context.dataset), date: context.input.data };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Não foi possível calcular a cotação." };
  }
}

export async function calculatePersonalizedQuoteAction(input: unknown): Promise<QuotePreview> {
  const parsed = quoteSelectionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Confira a personalização." };
  try {
    const context = await quoteContext(parsed.data.negotiationId);
    const result = calculateQuote({
      ...context.input,
      ...(parsed.data.planId ? { plano: parsed.data.planId } : {}),
      ...(parsed.data.couponPercent ? { cupom_pct: parsed.data.couponPercent } : {}),
      adicionais: parsed.data.additionalIds,
      adesoes: parsed.data.adhesionCents,
    }, context.dataset);
    const invalidSelection = validateSelection(result, parsed.data);
    if (invalidSelection) return { ok: true, result: { status: "erro", codigo: "entrada_invalida", mensagem: invalidSelection }, date: context.input.data };
    return { ok: true, result, date: context.input.data };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Não foi possível recalcular a cotação." };
  }
}

export async function saveQuoteAction(input: unknown): Promise<ActionResult> {
  const parsed = quoteSelectionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Confira a personalização da cotação." };
  try {
    const selection = parsed.data;
    const context = await quoteContext(selection.negotiationId);
    const quoteInput: QuoteInput = {
      ...context.input,
      ...(selection.planId ? { plano: selection.planId } : {}),
      ...(selection.couponPercent ? { cupom_pct: selection.couponPercent } : {}),
      adicionais: selection.additionalIds,
      adesoes: selection.adhesionCents,
    };
    const result = calculateQuote(quoteInput, context.dataset);
    if (result.status === "erro") return { ok: false, message: result.mensagem };
    const invalidSelection = validateSelection(result, selection);
    if (invalidSelection) return { ok: false, message: invalidSelection };
    const admin = createSupabaseAdminClient();
    const { data, error } = await admin.rpc("persist_quote_snapshot", {
      p_negotiation_id: selection.negotiationId,
      p_created_by: context.profile.id,
      p_engine_version: ENGINE_VERSION,
      p_document: { input: quoteInput, result },
    });
    if (error || !data?.[0]) {
      console.error("Persistência da cotação recusada pelo banco", error?.code ?? "sem código");
      return { ok: false, message: "O cálculo foi concluído, mas o banco não aceitou salvar a cotação. Nenhuma mensalidade foi editada." };
    }
    let message = "Cotação calculada e snapshot salvo.";
    if (context.negotiation.stage === "novo_lead") {
      const { error: stageError } = await context.supabase.from("negotiations").update({ stage: "cotacao" })
        .eq("id", selection.negotiationId);
      if (stageError) message = "Cotação salva; atualize a etapa comercial manualmente.";
      else {
        const { error: eventError } = await context.supabase.from("negotiation_events").insert({
          negotiation_id: selection.negotiationId, actor_id: context.profile.id,
          event_type: "etapa_alterada", from_stage: "novo_lead", to_stage: "cotacao",
          note: "Primeira cotação registrada.", metadata: { quote_number: data[0].quote_number },
        });
        if (eventError) {
          const { error: rollbackError } = await context.supabase.from("negotiations").update({ stage: "novo_lead" })
            .eq("id", selection.negotiationId);
          message = rollbackError
            ? "Cotação salva; a atualização da etapa e o registro do evento precisam de revisão administrativa."
            : "Cotação salva; a etapa anterior foi restaurada porque o evento não foi registrado.";
        }
      }
    }
    return { ok: true, id: data[0].quote_id, message };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "Não foi possível salvar a cotação." };
  }
}

function validateSelection(result: QuoteResult, selection: z.infer<typeof quoteSelectionSchema>): string | null {
  if (result.status === "erro") return result.mensagem;
  if (result.status === "fora_da_tabela") {
    if (selection.planId || selection.couponPercent || Object.keys(selection.adhesionCents).length || Object.values(selection.additionalIds).some((ids) => ids.length > 0)) {
      return "Uma cotação fora da tabela não aceita plano nem adicionais.";
    }
    return null;
  }
  if (!result.planos.some((plan) => plan.plano === selection.planId && plan.selecionado)) {
    return "Selecione um plano disponível para esta cotação.";
  }
  const plans = new Map(result.planos.map((plan) => [plan.plano, plan]));
  for (const [planId, ids] of Object.entries(selection.additionalIds)) {
    const plan = plans.get(planId);
    if (!plan || ids.some((id) => !plan.adicionais.some((additional) => additional.adicional === id))) {
      return "Um dos adicionais selecionados não está disponível para o plano ou regional.";
    }
  }
  if (Object.keys(selection.adhesionCents).some((planId) => !plans.has(planId))) {
    return "A adesão informada pertence a um plano indisponível.";
  }
  return null;
}

export async function changeNegotiationStageAction(input: unknown): Promise<ActionResult> {
  const parsed = stageSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Etapa inválida." };
  const profile = await getCurrentProfile();
  if (!profile) return { ok: false, message: "Sua sessão expirou ou o usuário está inativo." };
  const { negotiationId, stage, lostReason } = parsed.data;
  if (stage === "perdida" && !lostReason?.trim()) return { ok: false, message: "Informe o motivo da perda." };
  const supabase = await createSupabaseServerClient();
  const { data: current, error: loadError } = await supabase.from("negotiations")
    .select("id,stage,lost_reason").eq("id", negotiationId).maybeSingle();
  if (loadError || !current) return { ok: false, message: "Negociação não encontrada ou fora do seu escopo." };
  const { error } = await supabase.from("negotiations").update({
    stage, lost_reason: stage === "perdida" ? lostReason?.trim() : null,
  }).eq("id", negotiationId);
  if (error) return { ok: false, message: "Não foi possível atualizar a etapa." };
  const { error: eventError } = await supabase.from("negotiation_events").insert({
    negotiation_id: negotiationId, actor_id: profile.id, event_type: "etapa_alterada",
    from_stage: current.stage, to_stage: stage,
    note: stage === "perdida" ? lostReason?.trim() : null,
    metadata: {},
  });
  if (eventError) {
    const { error: rollbackError } = await supabase.from("negotiations").update({
      stage: current.stage, lost_reason: current.lost_reason,
    }).eq("id", negotiationId);
    return { ok: false, message: rollbackError
      ? "Etapa alterada, mas o evento falhou e a reversão também. Avise o administrador para revisar o histórico."
      : "Não foi possível registrar o evento; a etapa anterior foi restaurada." };
  }
  return { ok: true, message: "Etapa atualizada." };
}
