import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import { createRequire } from "node:module";
import { createClient } from "@supabase/supabase-js";
import { calculateQuote } from "../src/lib/quote-engine/calculate.ts";
import { loadQuoteDataset } from "../src/lib/supabase/quote-dataset.server.ts";

const official = createRequire(import.meta.url)("../dados.json");
const env = (key) => { const v = process.env[key]?.trim(); if (!v) throw new Error(`Defina ${key} no .env.local.`); return v; };
const url = env("NEXT_PUBLIC_SUPABASE_URL");
if (new URL(url).hostname !== "hungameadajteekprdvr.supabase.co") throw new Error("Projeto remoto fora do escopo autorizado.");
const anonKey = env("NEXT_PUBLIC_SUPABASE_ANON_KEY");
const serviceKey = env("SUPABASE_SERVICE_ROLE_KEY");
const adminAuth = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
const sellerAuth = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
const anonymous = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
const service = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
async function login(client, prefix) {
  const { data, error } = await client.auth.signInWithPassword({ email: env(`${prefix}_EMAIL`), password: env(`${prefix}_PASSWORD`) });
  if (error || !data.user) throw new Error(`Falha de autenticação do perfil ${prefix}.`);
  return data.user;
}
async function must(query, label) {
  const { data, error } = await query;
  if (error) throw new Error(`${label} falhou (${error.code ?? "sem código"}).`);
  return data;
}

const [admin, seller] = await Promise.all([login(adminAuth, "AUTH_TEST_ADMIN"), login(sellerAuth, "AUTH_TEST_SELLER")]);
const p01 = official.casos_de_conferencia.casos.find((c) => c.id === "P01");
const p01Clients = await must(sellerAuth.from("clients").select("id,full_name").ilike("full_name", "DEMONSTRAÇÃO PANCORE P01 %").order("created_at", { ascending: false }).limit(1), "buscar cliente P01 de demonstração");
assert.ok(p01Clients?.[0], "E2E base P01 deve existir");
const negotiationRows = await must(sellerAuth.from("negotiations").select("id,client_id,client_vehicle_id,base_id,stage").eq("client_id", p01Clients[0].id).limit(1), "buscar negociação de demonstração");
const negotiation = negotiationRows?.[0];
assert.ok(negotiation, "negociação P01 deve existir");
const validQuote = await must(sellerAuth.from("quotes").select("id,quote_number,selected_plan_id").eq("negotiation_id", negotiation.id).eq("status", "ok").order("quote_number").limit(1), "buscar cotação P01");
assert.ok(validQuote?.[0]?.selected_plan_id, "P01 deve ter plano selecionado");

// RLS rejects attempts to attribute the seller's event to the administrator.
const spoof = await sellerAuth.from("negotiation_events").insert({
  negotiation_id: negotiation.id, actor_id: admin.id, event_type: "etapa_alterada",
  from_stage: "novo_lead", to_stage: "em_negociacao", metadata: { demonstration: true },
}).select("id");
assert.ok(spoof.error || !spoof.data?.length, "vendedor não pode falsificar autor do evento");

// An authenticated seller cannot create events on another owner's negotiation.
const stamp = Date.now().toString();
const customer = await must(adminAuth.from("clients").insert({ owner_id: admin.id, full_name: `DEMONSTRAÇÃO PANCORE isolamento ${stamp}`, phone: "0000000000", email: `isolamento-${stamp}@example.invalid` }).select("id").single(), "criar cliente temporário admin");
let tempVehicleId;
let tempNegotiationId;
try {
  const vehicle = await must(adminAuth.from("client_vehicles").insert({ owner_id: admin.id, client_id: customer.id, plate: `DM${stamp.slice(-8)}`, vehicle_type: p01.entrada.tipo, make: p01.entrada.marca, model: p01.entrada.modelo, vehicle_version: p01.entrada.modelo, model_year: p01.entrada.ano_modelo, fipe_value_cents: p01.entrada.valor_fipe_centavos, circulation_uf: p01.entrada.uf }).select("id").single(), "criar veículo temporário admin");
  tempVehicleId = vehicle.id;
  const other = await must(adminAuth.from("negotiations").insert({ owner_id: admin.id, client_id: customer.id, client_vehicle_id: vehicle.id, base_id: p01.entrada.base, stage: "novo_lead" }).select("id").single(), "criar negociação temporária admin");
  tempNegotiationId = other.id;
  const foreignEvent = await sellerAuth.from("negotiation_events").insert({ negotiation_id: other.id, actor_id: seller.id, event_type: "etapa_alterada", metadata: { demonstration: true } }).select("id");
  assert.ok(foreignEvent.error || !foreignEvent.data?.length, "vendedor não pode inserir eventos em negociação alheia");
} finally {
  if (tempNegotiationId) await adminAuth.from("negotiations").delete().eq("id", tempNegotiationId);
  if (tempVehicleId) await adminAuth.from("client_vehicles").delete().eq("id", tempVehicleId);
  await adminAuth.from("clients").delete().eq("id", customer.id);
}
console.log("PASS: migration 010 mantém RLS de propriedade e autoria contra eventos forjados.");

// A seller's attempt to update a catalog row is filtered by RLS (no rows returned).
const serviceRow = (await must(sellerAuth.from("services").select("id,name").limit(1), "ler catálogo como vendedor"))?.[0];
assert.ok(serviceRow, "catálogo de serviços deve estar disponível para leitura");
const deniedAdminWrite = await sellerAuth.from("services").update({ name: serviceRow.name }).eq("id", serviceRow.id).select("id");
assert.ok(deniedAdminWrite.error || !deniedAdminWrite.data?.length, "vendedor não pode editar catálogo administrativo");
console.log("PASS: vendedor não consegue alterar configurações administrativas.");

// Generate a bearer token through the same privileged RPC used by the app.
const bearer = randomBytes(32).toString("hex");
const digest = createHash("sha256").update(bearer).digest("hex");
const published = await must(service.rpc("publish_quote_proposal", { p_quote_id: validQuote[0].id, p_token_hash: `\\x${digest}`, p_actor_id: seller.id }), "publicar proposta pelo snapshot");
const proposalId = published?.[0]?.proposal_id;
assert.ok(proposalId, "RPC deve publicar proposta para cotação válida");
const publicPayload = await must(anonymous.rpc("get_public_proposal", { p_token: bearer }), "ler proposta anonimamente");
assert.ok(publicPayload, "token válido deve retornar proposta anonimamente");
assert.equal(publicPayload.quote_number, Number(validQuote[0].quote_number));
assert.equal(publicPayload.vehicle.plate, undefined, "placa não pode ser exposta");
assert.equal(publicPayload.vehicle.fipe_code, undefined, "código FIPE não pode ser exposto");
assert.equal(publicPayload.customer_phone, undefined);
assert.equal(publicPayload.customer_email, undefined);
assert.equal(publicPayload.customer_id, undefined);
assert.equal(publicPayload.quote_id, undefined);
assert.equal(publicPayload.plans.filter((plan) => plan.selected).length, 1);
console.log("PASS: proposta válida, token anônimo, projeção explícita e sem placa/código FIPE/IDs internos.");

const revoke = await service.rpc("revoke_public_proposal", { p_proposal_id: proposalId, p_actor_id: seller.id });
assert.equal(revoke.error, null, "proprietário deve conseguir revogar proposta pelo serviço autorizado");
const afterRevoke = await must(anonymous.rpc("get_public_proposal", { p_token: bearer }), "confirmar revogação anônima");
assert.equal(afterRevoke, null, "link revogado deve deixar de funcionar");
console.log("PASS: revogação torna a proposta indisponível para anon.");

// Create a future, isolated price table so the official historical configuration remains untouched.
const existingConfigFixtures = await must(adminAuth.from("price_tables").select("id,name,effective_from").like("id", "demo_admin_%"), "procurar fixture de configuraÃ§Ã£o existente");
if (existingConfigFixtures.length) {
  assert.equal(existingConfigFixtures.length, 1, "somente uma tabela E2E futura pode permanecer");
  const fixture = existingConfigFixtures[0];
  assert.ok(fixture.name.startsWith("DEMONSTRA"));
  assert.equal(fixture.effective_from, "2200-01-01");
  const fixtureInput = { ...p01.entrada, data: "2200-01-02" };
  const sourceFixture = official.tabelas.find((table) => table.id === p01.esperado.tabela);
  const baselineFixture = { ...structuredClone(sourceFixture), id: fixture.id, nome: fixture.name, vigente_de: "2200-01-01", vigente_ate: null };
  const originalFixtureResult = calculateQuote(fixtureInput, { ...official, tabelas: [...official.tabelas, baselineFixture] });
  const currentFixtureResult = calculateQuote(fixtureInput, await loadQuoteDataset());
  assert.equal(currentFixtureResult.status, "ok");
  assert.equal(currentFixtureResult.tabela, fixture.id);
  assert.equal(currentFixtureResult.planos.find((plan) => plan.selecionado).mensalidade_original_centavos,
    originalFixtureResult.planos.find((plan) => plan.selecionado).mensalidade_original_centavos + 1);
  const fixtureQuotes = await must(sellerAuth.from("quotes").select("id,quote_number").eq("price_table_id", fixture.id).order("quote_number"), "buscar cotaÃ§Ã£o histÃ³rica do fixture");
  assert.ok(fixtureQuotes.length);
  const fixtureSnapshot = await must(sellerAuth.from("quote_snapshots").select("payload").eq("quote_id", fixtureQuotes[0].id).single(), "conferir snapshot da configuraÃ§Ã£o futura");
  assert.equal(fixtureSnapshot.payload.result.planos.find((plan) => plan.selecionado).mensalidade_original_centavos,
    currentFixtureResult.planos.find((plan) => plan.selecionado).mensalidade_original_centavos);
  console.log(`PASS: fixture de nova vigÃªncia e mensalidade +1 centavo verificado na cotaÃ§Ã£o histÃ³rica #${fixtureQuotes[0].quote_number}.`);
  process.exit(0);
}
const sourceId = p01.esperado.tabela;
const source = await must(adminAuth.from("price_tables").select("regional_id,name,default_adhesion_cents,vehicle_list_id").eq("id", sourceId).single(), "ler tabela de origem");
const maxPositionRows = await must(adminAuth.from("price_tables").select("position").order("position", { ascending: false }).limit(1), "ler posição de tabela");
const testTableId = `demo_admin_${stamp}`;
await must(adminAuth.from("price_tables").insert({ id: testTableId, regional_id: source.regional_id, name: `DEMONSTRAÇÃO PANCORE ${stamp}`, effective_from: "2200-01-01", effective_until: null, default_adhesion_cents: source.default_adhesion_cents, vehicle_list_id: source.vehicle_list_id, position: (maxPositionRows?.[0]?.position ?? -1) + 1 }), "criar nova vigência isolada");
const [ceilings, bands] = await Promise.all([
  must(adminAuth.from("price_table_category_ceilings").select("category_id,ceiling_cents,position").eq("price_table_id", sourceId), "ler tetos de origem"),
  must(adminAuth.from("price_bands").select("id,category_id,fipe_from_cents,fipe_until_cents,adhesion_cents,participation_type,participation_fixed_cents,participation_bps,tracker_required,position").eq("price_table_id", sourceId).order("position"), "ler faixas de origem"),
]);
if (ceilings.length) await must(adminAuth.from("price_table_category_ceilings").insert(ceilings.map(({ category_id, ceiling_cents, position }) => ({ price_table_id: testTableId, category_id, ceiling_cents, position }))), "copiar tetos para nova tabela");
const newBandIds = new Map();
for (const band of bands) {
  const created = await must(adminAuth.from("price_bands").insert({ price_table_id: testTableId, category_id: band.category_id, fipe_from_cents: band.fipe_from_cents, fipe_until_cents: band.fipe_until_cents, adhesion_cents: band.adhesion_cents, participation_type: band.participation_type, participation_fixed_cents: band.participation_fixed_cents, participation_bps: band.participation_bps, tracker_required: band.tracker_required, position: band.position }).select("id").single(), "copiar faixa para nova tabela");
  newBandIds.set(band.id, created.id);
  const prices = await must(adminAuth.from("price_band_plan_prices").select("plan_id,monthly_cents,position").eq("price_band_id", band.id), "ler preços da faixa de origem");
  if (prices.length) await must(adminAuth.from("price_band_plan_prices").insert(prices.map((price) => ({ ...price, price_band_id: created.id, price_table_id: testTableId }))), "copiar preços para nova faixa");
}
const configInput = { ...p01.entrada, data: "2200-01-02" };
const beforeConfigEdit = calculateQuote(configInput, await loadQuoteDataset());
assert.equal(beforeConfigEdit.status, "ok");
const selectedPlan = beforeConfigEdit.planos.find((plan) => plan.selecionado);
assert.ok(selectedPlan);
const matchedBand = bands.find((band) => band.category_id === beforeConfigEdit.categoria && band.fipe_from_cents <= configInput.valor_fipe_centavos && band.fipe_until_cents >= configInput.valor_fipe_centavos);
assert.ok(matchedBand, "faixa P01 deve ser copiada para a nova vigência");
const targetPrice = await must(adminAuth.from("price_band_plan_prices").select("monthly_cents").eq("price_band_id", newBandIds.get(matchedBand.id)).eq("plan_id", selectedPlan.plano).single(), "ler mensalidade clonada");
await must(adminAuth.from("price_band_plan_prices").update({ monthly_cents: Number(targetPrice.monthly_cents) + 1 }).eq("price_band_id", newBandIds.get(matchedBand.id)).eq("plan_id", selectedPlan.plano), "alterar mensalidade na tabela de demonstração");
const afterConfigEdit = calculateQuote(configInput, await loadQuoteDataset());
assert.equal(afterConfigEdit.status, "ok");
const selectedAfter = afterConfigEdit.planos.find((plan) => plan.selecionado);
assert.equal(selectedAfter.mensalidade_original_centavos, selectedPlan.mensalidade_original_centavos + 1, "nova cotação deve refletir alteração de um centavo");
assert.equal(afterConfigEdit.tabela, testTableId, "a nova vigência deve ser selecionada na nova data");

const futureCustomer = await must(sellerAuth.from("clients").insert({ owner_id: seller.id, full_name: `DEMONSTRAÇÃO PANCORE preço ${stamp}`, phone: "0000000000", email: `preco-${stamp}@example.invalid` }).select("id").single(), "criar cliente da configuração");
const futureVehicle = await must(sellerAuth.from("client_vehicles").insert({ owner_id: seller.id, client_id: futureCustomer.id, plate: `PX${stamp.slice(-8)}`, vehicle_type: configInput.tipo, make: configInput.marca, model: configInput.modelo, vehicle_version: configInput.modelo, model_year: configInput.ano_modelo, fipe_value_cents: configInput.valor_fipe_centavos, circulation_uf: configInput.uf }).select("id").single(), "criar veículo da configuração");
const futureNegotiation = await must(sellerAuth.from("negotiations").insert({ owner_id: seller.id, client_id: futureCustomer.id, client_vehicle_id: futureVehicle.id, base_id: configInput.base, stage: "novo_lead" }).select("id").single(), "criar negociação da configuração");
const futureQuote = await must(service.rpc("persist_quote_snapshot", { p_negotiation_id: futureNegotiation.id, p_created_by: seller.id, p_engine_version: "1.0.0", p_document: { input: configInput, result: afterConfigEdit } }), "persistir nova cotação com configuração alterada");
assert.ok(futureQuote?.[0]?.quote_id);
console.log(`PASS: nova tabela de vigência e preço +1 centavo refletidos em cotação #${futureQuote[0].quote_number}; tabelas oficiais e snapshots anteriores preservados.`);
console.log(`DEMONSTRAÇÃO: tabela ${testTableId}; negociação ${futureNegotiation.id}; cotação ${futureQuote[0].quote_number}.`);
