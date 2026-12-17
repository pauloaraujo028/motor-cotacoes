import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createClient } from "@supabase/supabase-js";
import { calculateQuote } from "../src/lib/quote-engine/calculate.ts";
import { loadQuoteDataset } from "../src/lib/supabase/quote-dataset.server.ts";

const require = createRequire(import.meta.url);
const officialData = require("../dados.json");
const allowWrite = process.argv.includes("--apply");
const required = (name) => {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Variável obrigatória ausente: ${name}`);
  return value;
};
const config = {
  url: required("NEXT_PUBLIC_SUPABASE_URL"),
  anon: required("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
  service: required("SUPABASE_SERVICE_ROLE_KEY"),
  adminEmail: required("AUTH_TEST_ADMIN_EMAIL"),
  adminPassword: required("AUTH_TEST_ADMIN_PASSWORD"),
  sellerEmail: required("AUTH_TEST_SELLER_EMAIL"),
  sellerPassword: required("AUTH_TEST_SELLER_PASSWORD"),
};

function resultSummary(result) {
  if (result.status === "fora_da_tabela") return {
    status: result.status, regional: result.regional, tabela: result.tabela,
    categoria: result.categoria, motivo: result.motivo,
    teto_centavos: result.teto_centavos, cobre_desde: result.cobre_desde,
  };
  return {
    status: result.status, regional: result.regional, tabela: result.tabela,
    categoria: result.categoria, faixa: result.faixa, participacao: result.participacao,
    cobra_rastreador: result.cobra_rastreador,
    adesao_final_centavos: result.adesao_final_centavos,
    planos: result.planos.map((plan) => ({
      plano: plan.plano, selecionado: plan.selecionado, qtd_servicos: plan.servicos.length,
      adicionais_marcados: plan.adicionais.filter((item) => item.marcado).map((item) => item.adicional).sort(),
      mensalidade_original_centavos: plan.mensalidade_original_centavos,
      adicionais_centavos: plan.adicionais_centavos,
      mensalidade_final_centavos: plan.mensalidade_final_centavos,
      adesao_original_centavos: plan.adesao_original_centavos,
      adesao_final_centavos: plan.adesao_final_centavos,
    })),
    valida_ate: result.valida_ate,
  };
}

async function signIn(email, password) {
  const client = createClient(config.url, config.anon, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.user) throw new Error("Não foi possível autenticar a conta de teste.");
  return { client, user: data.user };
}

async function createDemoNegotiation(client, ownerId, officialCase, label, stamp, writeEvent = true) {
  const input = officialCase.entrada;
  const marker = `DEMONSTRAÇÃO PANCORE ${officialCase.id} ${stamp}`;
  const { data: customer, error: customerError } = await client.from("clients").insert({
    owner_id: ownerId, full_name: marker, phone: "0000000000", email: `demo-${stamp}-${label.toLowerCase()}@example.invalid`,
  }).select("id").single();
  if (customerError || !customer) throw new Error("Falha ao criar cliente de demonstração.");
  let vehicleId;
  let negotiationId;
  try {
  const { data: vehicle, error: vehicleError } = await client.from("client_vehicles").insert({
    client_id: customer.id, owner_id: ownerId,
    plate: `DM${stamp.slice(-6)}${label.slice(0, 2).toUpperCase()}`,
    vehicle_type: input.tipo, make: input.marca, model: input.modelo, vehicle_version: input.modelo,
    model_year: input.ano_modelo ?? null, fipe_value_cents: input.valor_fipe_centavos,
    circulation_uf: input.uf ?? null,
  }).select("id").single();
  if (vehicleError || !vehicle) throw new Error("Falha ao criar veículo de demonstração.");
  vehicleId = vehicle.id;
  const { data: negotiation, error: negotiationError } = await client.from("negotiations").insert({
    owner_id: ownerId, client_id: customer.id, client_vehicle_id: vehicle.id, base_id: input.base, stage: "novo_lead",
  }).select("id").single();
  if (negotiationError || !negotiation) throw new Error("Falha ao criar negociação de demonstração.");
  negotiationId = negotiation.id;
  if (writeEvent) {
    const { error: eventError } = await client.from("negotiation_events").insert({
      negotiation_id: negotiation.id, actor_id: ownerId, event_type: "negociacao_criada",
      note: marker, metadata: { demonstration: true, official_case: officialCase.id },
    });
    if (eventError) throw new Error("Falha ao registrar evento da demonstração.");
  }
  const record = { customerId: customer.id, vehicleId, negotiationId, marker };
  console.log(`Registro demonstração criado: ${marker} | negociação ${negotiationId}`);
  return record;
  } catch (error) {
    if (negotiationId) await client.from("negotiations").delete().eq("id", negotiationId);
    if (vehicleId) await client.from("client_vehicles").delete().eq("id", vehicleId);
    await client.from("clients").delete().eq("id", customer.id);
    throw error;
  }
}

async function persistDemoQuote(service, actorId, negotiationId, input, dataset) {
  const result = calculateQuote(input, dataset);
  assert.notEqual(result.status, "erro", "motor recusou o caso de demonstração");
  const { data, error } = await service.rpc("persist_quote_snapshot", {
    p_negotiation_id: negotiationId, p_created_by: actorId,
    p_engine_version: "1.0.0", p_document: { input, result },
  });
  if (error || !data?.[0]) throw new Error(`Falha ao persistir a cotação de demonstração (RPC ${error?.code ?? "sem código"}).`);
  return { result, quoteId: data[0].quote_id, quoteNumber: Number(data[0].quote_number) };
}

async function main() {
  if (!allowWrite) {
    console.log("DRY-RUN: nenhum registro será criado. Para criar registros identificados de demonstração no projeto autorizado, use --apply.");
    return;
  }
  const host = new URL(config.url).hostname;
  if (host !== "hungameadajteekprdvr.supabase.co") throw new Error("O alvo não corresponde ao projeto motor-cotacoes autorizado.");
  const cases = officialData.casos_de_conferencia.casos;
  const dataset = await loadQuoteDataset();
  const p01 = cases.find((item) => item.id === "P01");
  const p07 = cases.find((item) => item.id === "P07");
  const p06 = cases.find((item) => item.id === "P06");
  if (!p01 || !p07 || !p06) throw new Error("Um dos casos oficiais P01, P06 ou P07 está ausente.");
  const p01Result = calculateQuote(p01.entrada, dataset);
  assert.deepEqual(resultSummary(p01Result), p01.esperado, "P01 pré-validação");
  const customP01 = { ...p01.entrada, cupom_pct: 5, adesoes: { [p01.entrada.plano]: 0 } };
  const customP01Result = calculateQuote(customP01, dataset);
  assert.ok(customP01Result.status === "ok" && customP01Result.planos.find((plan) => plan.selecionado)?.cupom_pct === 5);
  assert.ok(customP01Result.status === "ok" && customP01Result.planos.find((plan) => plan.selecionado)?.adesao_final_centavos === 0);
  const p07Input = { ...p07.entrada, cupom_pct: 5, adesoes: { [p07.entrada.plano]: 12_345 } };
  const p07Result = calculateQuote(p07Input, dataset);
  assert.ok(p07Result.status === "ok" && p07Result.planos.some((plan) => plan.adicionais.some((item) => item.marcado)));
  assert.ok(p07Result.status === "ok" && p07Result.planos.find((plan) => plan.selecionado)?.mensalidade_final_centavos < p07Result.planos.find((plan) => plan.selecionado)?.mensalidade_original_centavos + p07Result.planos.find((plan) => plan.selecionado)?.adicionais_centavos);
  const p06Result = calculateQuote(p06.entrada, dataset);
  assert.deepEqual(resultSummary(p06Result), p06.esperado, "P06 pré-validação");
  const { client: sellerClient, user: seller } = await signIn(config.sellerEmail, config.sellerPassword);
  const { client: adminClient, user: admin } = await signIn(config.adminEmail, config.adminPassword);
  const service = createClient(config.url, config.service, { auth: { autoRefreshToken: false, persistSession: false } });
  for (const [user, role] of [[seller, "vendedor"], [admin, "admin"]]) {
    const { data, error } = await (user.id === seller.id ? sellerClient : adminClient).from("profiles")
      .select("role,is_active").eq("id", user.id).single();
    if (error || !data?.is_active || data.role !== role) throw new Error(`Perfil de demonstração ${role} precisa estar ativo e correto.`);
  }

  const stamp = `${Date.now()}`;
  const demoRecords = [];
  const p01Record = await createDemoNegotiation(sellerClient, seller.id, p01, "P01", stamp);
  demoRecords.push(p01Record);
  const firstQuote = await persistDemoQuote(service, seller.id, p01Record.negotiationId, p01.entrada, dataset);
  assert.deepEqual(resultSummary(firstQuote.result), p01.esperado, "P01 persistido deve preservar os valores oficiais");
  const { data: firstSnapshot, error: snapshotError } = await sellerClient.from("quote_snapshots")
    .select("payload").eq("quote_id", firstQuote.quoteId).single();
  if (snapshotError || !firstSnapshot) throw new Error("Snapshot P01 não ficou visível ao vendedor autorizado.");
  assert.deepEqual(firstSnapshot.payload.result, firstQuote.result);
  const [{ data: p01Projection, error: p01ProjectionError }, { data: p01Plans, error: p01PlansError }] = await Promise.all([
    sellerClient.from("quotes").select("fipe_value_cents,participation_cents,adhesion_original_cents,adhesion_final_cents,status")
      .eq("id", firstQuote.quoteId).single(),
    sellerClient.from("quote_plan_snapshots").select("plan_id,selected,monthly_original_cents,monthly_final_cents,adhesion_original_cents,adhesion_final_cents")
      .eq("quote_id", firstQuote.quoteId).order("position"),
  ]);
  if (p01ProjectionError || p01PlansError) throw new Error("Projeções relacionais de P01 não foram legíveis pelo vendedor autorizado.");
  assert.equal(Number(p01Projection.fipe_value_cents), p01.entrada.valor_fipe_centavos);
  assert.equal(Number(p01Projection.participation_cents), p01.esperado.participacao.valor_centavos);
  assert.deepEqual(p01Plans.map((plan) => ({
    plan: plan.plan_id, selected: plan.selected, original: Number(plan.monthly_original_cents),
    final: Number(plan.monthly_final_cents), adhesionOriginal: Number(plan.adhesion_original_cents),
    adhesionFinal: Number(plan.adhesion_final_cents),
  })), p01.esperado.planos.map((plan) => ({
    plan: plan.plano, selected: plan.selecionado, original: plan.mensalidade_original_centavos,
    final: plan.mensalidade_final_centavos, adhesionOriginal: plan.adesao_original_centavos,
    adhesionFinal: plan.adesao_final_centavos,
  })));

  const adjustedQuote = await persistDemoQuote(service, seller.id, p01Record.negotiationId, customP01, dataset);
  assert.equal(adjustedQuote.result.status, "ok");
  assert.equal(adjustedQuote.result.planos.find((plan) => plan.selecionado)?.cupom_pct, 5);
  assert.equal(adjustedQuote.result.planos.find((plan) => plan.selecionado)?.adesao_final_centavos, 0);
  const { data: firstSnapshotAgain, error: firstSnapshotAgainError } = await sellerClient.from("quote_snapshots")
    .select("payload").eq("quote_id", firstQuote.quoteId).single();
  if (firstSnapshotAgainError) throw new Error("Não foi possível reler o primeiro snapshot após a nova cotação.");
  assert.deepEqual(firstSnapshotAgain.payload, firstSnapshot.payload, "Nova cotação não pode mudar snapshot anterior");

  const p07Record = await createDemoNegotiation(sellerClient, seller.id, p07, "P07", stamp);
  demoRecords.push(p07Record);
  const p07Quote = await persistDemoQuote(service, seller.id, p07Record.negotiationId, p07Input, dataset);
  assert.ok(p07Quote.result.status === "ok" && p07Quote.result.planos.some((plan) => plan.adicionais.some((item) => item.marcado)));
  assert.ok(p07Quote.result.status === "ok" && p07Quote.result.planos.find((plan) => plan.selecionado)?.adicionais_centavos > 0);
  assert.ok(p07Quote.result.status === "ok" && p07Quote.result.planos.find((plan) => plan.selecionado)?.mensalidade_final_centavos < p07Quote.result.planos.find((plan) => plan.selecionado)?.mensalidade_original_centavos + p07Quote.result.planos.find((plan) => plan.selecionado)?.adicionais_centavos);

  const p06Record = await createDemoNegotiation(sellerClient, seller.id, p06, "P06", stamp);
  demoRecords.push(p06Record);
  const p06Quote = await persistDemoQuote(service, seller.id, p06Record.negotiationId, p06.entrada, dataset);
  assert.deepEqual(resultSummary(p06Quote.result), p06.esperado, "P06 deve preservar o motivo oficial de não cobertura");
  const { data: outsideQuote, error: outsideError } = await sellerClient.from("quotes")
    .select("status,outside_reason,selected_plan_id").eq("id", p06Quote.quoteId).single();
  if (outsideError) throw new Error("Cotação P06 fora da tabela não ficou persistida.");
  assert.deepEqual(outsideQuote, { status: "fora_da_tabela", outside_reason: "acima_do_teto", selected_plan_id: null });

  const expectedNumbers = [firstQuote.quoteNumber, adjustedQuote.quoteNumber, p07Quote.quoteNumber, p06Quote.quoteNumber].sort((a, b) => a - b);
  assert.equal(new Set(expectedNumbers).size, expectedNumbers.length, "Números de cotação devem ser únicos");
  assert.ok(firstQuote.quoteNumber < adjustedQuote.quoteNumber && adjustedQuote.quoteNumber < p07Quote.quoteNumber && p07Quote.quoteNumber < p06Quote.quoteNumber, "Numeração deve seguir a ordem das emissões.");
  for (const quote of [firstQuote, adjustedQuote, p07Quote, p06Quote]) {
    const { data, error } = await sellerClient.from("quotes").select("quote_number").eq("id", quote.quoteId).single();
    if (error || Number(data?.quote_number) !== quote.quoteNumber) throw new Error("Número sequencial persistido divergiu.");
  }

  const { error: immutableError } = await sellerClient.from("quote_snapshots")
    .update({ payload: { test_mutation: true } }).eq("quote_id", firstQuote.quoteId);
  assert.ok(immutableError, "Vendedor não pode alterar snapshot diretamente");

  const { data: currentNegotiation, error: loadNegotiationError } = await sellerClient.from("negotiations")
    .select("stage").eq("id", p01Record.negotiationId).single();
  if (loadNegotiationError) throw new Error("Não foi possível ler a etapa da negociação de demonstração.");
  const { error: stageUpdateError } = await sellerClient.from("negotiations")
    .update({ stage: "em_negociacao" }).eq("id", p01Record.negotiationId);
  if (stageUpdateError) throw new Error("Não foi possível atualizar a etapa comercial.");
  const { error: stageEventError } = await sellerClient.from("negotiation_events").insert({
    negotiation_id: p01Record.negotiationId, actor_id: seller.id, event_type: "etapa_alterada",
    from_stage: currentNegotiation.stage, to_stage: "em_negociacao", note: "Demonstração Pancore",
    metadata: { demonstration: true },
  });
  if (stageEventError) throw new Error("Não foi possível salvar o evento comercial.");

  const temporary = await createDemoNegotiation(adminClient, admin.id, p01, "ISO", stamp, false);
  const { data: sellerCanSeeAdminRow, error: isolationError } = await sellerClient.from("negotiations")
    .select("id").eq("id", temporary.negotiationId).maybeSingle();
  if (isolationError || sellerCanSeeAdminRow) throw new Error("Falha no isolamento de proprietário.");
  const { error: deleteNegotiationError } = await adminClient.from("negotiations").delete().eq("id", temporary.negotiationId);
  const { error: deleteVehicleError } = await adminClient.from("client_vehicles").delete().eq("id", temporary.vehicleId);
  const { error: deleteClientError } = await adminClient.from("clients").delete().eq("id", temporary.customerId);
  if (deleteNegotiationError || deleteVehicleError || deleteClientError) throw new Error("A linha temporária de isolamento não foi removida após o teste.");

  console.log("PASS: P01 validado ao centavo; cupom/adesão e adicionais testados; P06 fora da tabela persistido.");
  console.log("PASS: números únicos, snapshot imutável, segunda cotação preservou a primeira, etapa e isolamento validados.");
  console.log("Registros de demonstração (cliente, veículo, negociação):");
  for (const item of demoRecords) console.log(`${item.marker} | ${item.negotiationId}`);
  console.log(`Cotações: P01 #${firstQuote.quoteNumber}, P01 ajustada #${adjustedQuote.quoteNumber}, P07 #${p07Quote.quoteNumber}, P06 #${p06Quote.quoteNumber}.`);
}

main().catch((error) => {
  console.error(`Fluxo comercial de demonstração falhou: ${error instanceof Error ? error.message : "erro desconhecido"}`);
  process.exitCode = 1;
});
