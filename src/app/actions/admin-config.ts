"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { assertActiveAdmin } from "@/lib/auth/dal";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type Section = "regionals" | "bases" | "services" | "additionals" | "plans" | "pricing";
function fail(section: Section, message: string): never { redirect(`/admin/config/${section}?error=${encodeURIComponent(message)}`); }
function done(section: Section): never { revalidatePath(`/admin/config/${section}`); redirect(`/admin/config/${section}?saved=1`); }
function value(form: FormData, key: string) { return String(form.get(key) ?? "").trim(); }
function ids(valueText: string) { return [...new Set(valueText.split(/[\n,;]+/).map((item) => item.trim()).filter(Boolean))]; }
function pairs(valueText: string): Array<[string, string]> | null {
  const lines = valueText.split(/[\n;]+/).map((line) => line.trim()).filter(Boolean);
  const result: Array<[string, string]> = [];
  for (const line of lines) {
    const index = line.indexOf("=");
    if (index <= 0 || index === line.length - 1) return null;
    result.push([line.slice(0, index).trim(), line.slice(index + 1).trim()]);
  }
  if (new Set(result.map(([key]) => key)).size !== result.length) return null;
  return result;
}
async function dbForAdmin() { await assertActiveAdmin(); return createSupabaseServerClient(); }
async function maximumPosition(db: Awaited<ReturnType<typeof createSupabaseServerClient>>, table: string, filters: Array<[string, string]> = []) {
  let query = db.from(table).select("position").order("position", { ascending: false }).limit(1);
  for (const [column, filter] of filters) query = query.eq(column, filter);
  const { data, error } = await query.maybeSingle();
  if (error) throw new Error("NÃ£o foi possÃ­vel determinar a prÃ³xima posiÃ§Ã£o da configuraÃ§Ã£o.");
  return (data?.position ?? -1) + 1;
}

const regionalSchema = z.object({ id: z.string().trim().min(1).max(80), name: z.string().trim().min(1).max(120), ufs: z.array(z.string().regex(/^[A-Z]{2}$/)).max(27), isActive: z.boolean() });
export async function saveRegionalAction(form: FormData): Promise<void> {
  const id = value(form, "id");
  const parsed = regionalSchema.safeParse({ id, name: value(form, "name"), ufs: ids(value(form, "ufs")).map((uf) => uf.toUpperCase()), isActive: form.has("is_active") });
  if (!parsed.success) fail("regionals", parsed.error.issues[0]?.message ?? "Dados da regional inválidos.");
  const { id: regionalId, name, ufs, isActive } = parsed.data;
  const db = await dbForAdmin();
  const { data: current, error: currentError } = await db.from("regionals").select("id,position").eq("id", regionalId).maybeSingle();
  if (currentError) fail("regionals", "Não foi possível verificar a regional.");
  if (ufs.length) {
    const { data: owners, error } = await db.from("regional_ufs").select("uf,regional_id").in("uf", ufs);
    if (error) fail("regionals", "Não foi possível validar a disponibilidade das UFs.");
    if ((owners ?? []).some((row) => row.regional_id !== regionalId)) fail("regionals", "Uma ou mais UFs já pertencem a outra regional.");
  }
  const write = current
    ? await db.from("regionals").update({ name, is_active: isActive }).eq("id", regionalId)
    : await db.from("regionals").insert({ id: regionalId, name, is_active: isActive, position: await maximumPosition(db, "regionals") });
  if (write.error) fail("regionals", "Não foi possível salvar a regional.");
  const { data: oldUfs, error: oldError } = await db.from("regional_ufs").select("uf,position").eq("regional_id", regionalId);
  if (oldError) fail("regionals", "Regional salva, mas não foi possível carregar as UFs existentes.");
  for (const row of oldUfs ?? []) if (!ufs.includes(row.uf)) {
    const { error } = await db.from("regional_ufs").delete().eq("uf", row.uf);
    if (error) fail("regionals", `A UF ${row.uf} está vinculada a dados existentes e não pôde ser removida.`);
  }
  let next = Math.max(-1, ...(oldUfs ?? []).filter((row) => ufs.includes(row.uf)).map((row) => row.position)) + 1;
  for (const uf of ufs) if (!(oldUfs ?? []).some((row) => row.uf === uf)) {
    const { error } = await db.from("regional_ufs").insert({ uf, regional_id: regionalId, position: next++ });
    if (error) fail("regionals", `Não foi possível associar a UF ${uf}; verifique se pertence a outra regional.`);
  }
  done("regionals");
}

const baseSchema = z.object({ id: z.string().trim().min(1).max(80), name: z.string().trim().min(1).max(120), audience: z.enum(["interno", "externo"]), regionalIds: z.array(z.string().min(1)).min(1), isActive: z.boolean() });
export async function saveBaseAction(form: FormData): Promise<void> {
  const parsed = baseSchema.safeParse({ id: value(form, "id"), name: value(form, "name"), audience: value(form, "audience"), regionalIds: ids(value(form, "regional_ids")), isActive: form.has("is_active") });
  if (!parsed.success) fail("bases", parsed.error.issues[0]?.message ?? "Dados da base inválidos.");
  const db = await dbForAdmin();
  const { data: current } = await db.from("sales_bases").select("id").eq("id", parsed.data.id).maybeSingle();
  const write = current
    ? await db.from("sales_bases").update({ name: parsed.data.name, audience: parsed.data.audience, is_active: parsed.data.isActive }).eq("id", parsed.data.id)
    : await db.from("sales_bases").insert({ id: parsed.data.id, name: parsed.data.name, audience: parsed.data.audience, is_active: parsed.data.isActive, position: await maximumPosition(db, "sales_bases") });
  if (write.error) fail("bases", "Não foi possível salvar a base.");
  const { error: removeError } = await db.from("base_regionals").delete().eq("base_id", parsed.data.id);
  if (removeError) fail("bases", "Base salva, mas não foi possível atualizar as regionais.");
  const mappings = parsed.data.regionalIds.map((regional_id, position) => ({ base_id: parsed.data.id, regional_id, position }));
  const { error } = await db.from("base_regionals").insert(mappings);
  if (error) fail("bases", "Não foi possível salvar a composição regional da base.");
  done("bases");
}

const serviceSchema = z.object({ id: z.string().trim().min(1).max(100), name: z.string().trim().min(1).max(160), description: z.string().max(1000), type: z.enum(["assistencia", "beneficio"]), isActive: z.boolean() });
export async function saveServiceAction(form: FormData): Promise<void> {
  const parsed = serviceSchema.safeParse({ id: value(form, "id"), name: value(form, "name"), description: value(form, "description"), type: value(form, "service_type"), isActive: form.has("is_active") });
  if (!parsed.success) fail("services", parsed.error.issues[0]?.message ?? "Dados do serviço inválidos.");
  const db = await dbForAdmin();
  const { data: current } = await db.from("services").select("id").eq("id", parsed.data.id).maybeSingle();
  const values = { name: parsed.data.name, description: parsed.data.description, service_type: parsed.data.type, is_active: parsed.data.isActive };
  const result = current ? await db.from("services").update(values).eq("id", parsed.data.id) : await db.from("services").insert({ id: parsed.data.id, ...values, position: await maximumPosition(db, "services") });
  if (result.error) fail("services", "Não foi possível salvar o serviço.");
  done("services");
}

const additionalSchema = z.object({ id: z.string().trim().min(1).max(120), name: z.string().trim().min(1).max(160), price: z.coerce.number().int().safe().nonnegative(), conflicts: z.array(z.string()).max(200), isActive: z.boolean() });
export async function saveAdditionalAction(form: FormData): Promise<void> {
  const parsed = additionalSchema.safeParse({ id: value(form, "id"), name: value(form, "name"), price: value(form, "price_cents"), conflicts: ids(value(form, "conflicts")), isActive: form.has("is_active") });
  if (!parsed.success) fail("additionals", parsed.error.issues[0]?.message ?? "Dados do adicional inválidos.");
  if (parsed.data.conflicts.includes(parsed.data.id)) fail("additionals", "Um adicional não pode conflitar consigo mesmo.");
  const db = await dbForAdmin();
  if (parsed.data.conflicts.length) {
    const { data, error } = await db.from("additionals").select("id").in("id", parsed.data.conflicts);
    if (error || data?.length !== parsed.data.conflicts.length) fail("additionals", "Há conflito com um adicional inexistente.");
  }
  const { data: current } = await db.from("additionals").select("id").eq("id", parsed.data.id).maybeSingle();
  const fields = { name: parsed.data.name, default_price_cents: parsed.data.price, is_active: parsed.data.isActive };
  const write = current ? await db.from("additionals").update(fields).eq("id", parsed.data.id) : await db.from("additionals").insert({ id: parsed.data.id, ...fields, position: await maximumPosition(db, "additionals") });
  if (write.error) fail("additionals", "Não foi possível salvar o adicional.");
  const { data: existingConflicts } = await db.from("additional_conflicts").select("additional_id,conflicting_additional_id").or(`additional_id.eq.${parsed.data.id},conflicting_additional_id.eq.${parsed.data.id}`);
  for (const conflict of existingConflicts ?? []) {
    const { error } = await db.from("additional_conflicts").delete().eq("additional_id", conflict.additional_id).eq("conflicting_additional_id", conflict.conflicting_additional_id);
    if (error) fail("additionals", "Adicional salvo, mas não foi possível atualizar os conflitos.");
  }
  for (const [position, other] of parsed.data.conflicts.entries()) {
    const [left, right] = parsed.data.id < other ? [parsed.data.id, other] : [other, parsed.data.id];
    const { error } = await db.from("additional_conflicts").insert({
      additional_id: left, conflicting_additional_id: right,
      position_additional: left === parsed.data.id ? position : null,
      position_conflicting_additional: right === parsed.data.id ? position : null,
    });
    if (error) fail("additionals", "Não foi possível salvar um conflito; confira a composição e as posições.");
  }
  done("additionals");
}

const planSchema = z.object({ id: z.string().trim().min(1).max(100), name: z.string().trim().min(1).max(160), description: z.string().max(1000), vehicleType: z.enum(["carro", "moto", "caminhao"]), order: z.coerce.number().int().safe(), regionalIds: z.array(z.string()).min(1), isActive: z.boolean() });
export async function savePlanAction(form: FormData): Promise<void> {
  const parsed = planSchema.safeParse({ id: value(form, "id"), name: value(form, "name"), description: value(form, "description"), vehicleType: value(form, "vehicle_type"), order: value(form, "display_order"), regionalIds: ids(value(form, "regional_ids")), isActive: form.has("is_active") });
  if (!parsed.success) fail("plans", parsed.error.issues[0]?.message ?? "Dados do plano inválidos.");
  const db = await dbForAdmin();
  const { data: current } = await db.from("plans").select("id").eq("id", parsed.data.id).maybeSingle();
  const fields = { name: parsed.data.name, description: parsed.data.description, vehicle_type: parsed.data.vehicleType, display_order: parsed.data.order, is_active: parsed.data.isActive };
  const write = current ? await db.from("plans").update(fields).eq("id", parsed.data.id) : await db.from("plans").insert({ id: parsed.data.id, ...fields, position: await maximumPosition(db, "plans") });
  if (write.error) fail("plans", "Não foi possível salvar o plano.");
  const { data: oldRegions, error: oldError } = await db.from("plan_regions").select("regional_id").eq("plan_id", parsed.data.id);
  if (oldError) fail("plans", "Plano salvo, mas não foi possível validar as regionais existentes.");
  for (const old of oldRegions ?? []) if (!parsed.data.regionalIds.includes(old.regional_id)) {
    await db.from("plan_services").delete().eq("plan_id", parsed.data.id).eq("regional_id", old.regional_id);
    await db.from("plan_additionals").delete().eq("plan_id", parsed.data.id).eq("regional_id", old.regional_id);
    const { error } = await db.from("plan_regions").delete().eq("plan_id", parsed.data.id).eq("regional_id", old.regional_id);
    if (error) fail("plans", `Não foi possível remover a composição de ${old.regional_id}.`);
  }
  const { data: allRegions, error: regionsError } = await db.from("regionals").select("id").in("id", parsed.data.regionalIds);
  if (regionsError || allRegions?.length !== parsed.data.regionalIds.length) fail("plans", "Uma regional selecionada não existe.");
  for (const regionalId of parsed.data.regionalIds) if (!(oldRegions ?? []).some((row) => row.regional_id === regionalId)) {
    const { error } = await db.from("plan_regions").insert({ plan_id: parsed.data.id, regional_id: regionalId, position: await maximumPosition(db, "plan_regions", [["plan_id", parsed.data.id]]) });
    if (error) fail("plans", `Não foi possível habilitar o plano para ${regionalId}.`);
  }
  done("plans");
}

const compositionSchema = z.object({ planId: z.string().min(1), regionalId: z.string().min(1), services: z.array(z.string()).max(300), additionalPrices: z.array(z.tuple([z.string().min(1), z.coerce.number().int().safe().nonnegative()])).max(200) });
export async function savePlanCompositionAction(form: FormData): Promise<void> {
  const pricePairs = pairs(value(form, "additional_prices"));
  if (!pricePairs) fail("plans", "Adicionais devem estar no formato id=centavos, uma entrada por linha.");
  const parsed = compositionSchema.safeParse({ planId: value(form, "plan_id"), regionalId: value(form, "regional_id"), services: ids(value(form, "service_ids")), additionalPrices: pricePairs });
  if (!parsed.success) fail("plans", parsed.error.issues[0]?.message ?? "Composição inválida.");
  const db = await dbForAdmin();
  const { data: planRegion, error: relationError } = await db.from("plan_regions").select("plan_id").eq("plan_id", parsed.data.planId).eq("regional_id", parsed.data.regionalId).maybeSingle();
  if (relationError || !planRegion) fail("plans", "O plano não está habilitado para essa regional.");
  if (parsed.data.services.length) {
    const { data, error } = await db.from("services").select("id").in("id", parsed.data.services);
    if (error || data?.length !== parsed.data.services.length) fail("plans", "Um serviço selecionado não existe.");
  }
  if (parsed.data.additionalPrices.length) {
    const { data, error } = await db.from("additionals").select("id").in("id", parsed.data.additionalPrices.map(([id]) => id));
    if (error || data?.length !== parsed.data.additionalPrices.length) fail("plans", "Um adicional selecionado não existe.");
  }
  const { error: serviceDeleteError } = await db.from("plan_services").delete().eq("plan_id", parsed.data.planId).eq("regional_id", parsed.data.regionalId);
  const { error: addDeleteError } = await db.from("plan_additionals").delete().eq("plan_id", parsed.data.planId).eq("regional_id", parsed.data.regionalId);
  if (serviceDeleteError || addDeleteError) fail("plans", "Não foi possível substituir a composição existente.");
  const serviceRows = parsed.data.services.map((service_id, position) => ({ plan_id: parsed.data.planId, regional_id: parsed.data.regionalId, position, service_id, detail: null }));
  const additionRows = parsed.data.additionalPrices.map(([additional_id, price_cents], position) => ({ plan_id: parsed.data.planId, regional_id: parsed.data.regionalId, position, additional_id, price_cents }));
  if (serviceRows.length) {
    const { error } = await db.from("plan_services").insert(serviceRows);
    if (error) fail("plans", "Não foi possível salvar os serviços da composição.");
  }
  if (additionRows.length) {
    const { error } = await db.from("plan_additionals").insert(additionRows);
    if (error) fail("plans", "Serviços salvos, mas não foi possível salvar os adicionais da composição.");
  }
  done("plans");
}

const tableSchema = z.object({ id: z.string().trim().min(1).max(120), regionalId: z.string().min(1), name: z.string().trim().min(1).max(160), from: z.iso.date(), until: z.union([z.iso.date(), z.literal("")]), defaultAdhesion: z.coerce.number().int().safe().nonnegative(), vehicleListId: z.string().min(1) });
export async function savePriceTableAction(form: FormData): Promise<void> {
  const parsed = tableSchema.safeParse({ id: value(form, "id"), regionalId: value(form, "regional_id"), name: value(form, "name"), from: value(form, "effective_from"), until: value(form, "effective_until"), defaultAdhesion: value(form, "default_adhesion_cents"), vehicleListId: value(form, "vehicle_list_id") });
  if (!parsed.success) fail("pricing", parsed.error.issues[0]?.message ?? "Tabela de preço inválida.");
  if (parsed.data.until && parsed.data.until < parsed.data.from) fail("pricing", "O fim da vigência deve ser igual ou posterior ao início.");
  const db = await dbForAdmin();
  const { data: current } = await db.from("price_tables").select("id").eq("id", parsed.data.id).maybeSingle();
  if (current) {
    const { data: used } = await db.from("quotes").select("id").eq("price_table_id", parsed.data.id).limit(1);
    if (used?.length) fail("pricing", "Tabela usada em cotações é imutável; crie uma nova versão.");
  }
  const fields = { regional_id: parsed.data.regionalId, name: parsed.data.name, effective_from: parsed.data.from, effective_until: parsed.data.until || null, default_adhesion_cents: parsed.data.defaultAdhesion, vehicle_list_id: parsed.data.vehicleListId };
  const write = current ? await db.from("price_tables").update(fields).eq("id", parsed.data.id) : await db.from("price_tables").insert({ id: parsed.data.id, ...fields, position: await maximumPosition(db, "price_tables") });
  if (write.error) fail("pricing", "Não foi possível salvar a tabela. Verifique as vigências e referências.");
  done("pricing");
}

const bandSchema = z.object({ tableId: z.string().min(1), categoryId: z.string().min(1), from: z.coerce.number().int().safe().nonnegative(), until: z.coerce.number().int().safe().nonnegative(), adhesion: z.union([z.coerce.number().int().safe().nonnegative(), z.literal("").transform(() => null)]), participationType: z.enum(["fixa", "percentual"]), participationValue: z.coerce.number().int().safe().nonnegative(), tracker: z.boolean(), planPrices: z.array(z.tuple([z.string().min(1), z.coerce.number().int().safe().nonnegative()])).min(1) });
export async function createPriceBandAction(form: FormData): Promise<void> {
  const pricePairs = pairs(value(form, "plan_prices"));
  if (!pricePairs) fail("pricing", "Preços dos planos devem estar no formato plano=centavos, uma entrada por linha.");
  const type = value(form, "participation_type");
  const parsed = bandSchema.safeParse({ tableId: value(form, "price_table_id"), categoryId: value(form, "category_id"), from: value(form, "fipe_from_cents"), until: value(form, "fipe_until_cents"), adhesion: value(form, "adhesion_cents"), participationType: type, participationValue: value(form, "participation_value"), tracker: form.has("tracker_required"), planPrices: pricePairs });
  if (!parsed.success) fail("pricing", parsed.error.issues[0]?.message ?? "Faixa de preço inválida.");
  if (parsed.data.until < parsed.data.from) fail("pricing", "O final da faixa deve ser maior ou igual ao início.");
  if (new Set(parsed.data.planPrices.map(([id]) => id)).size !== parsed.data.planPrices.length) fail("pricing", "Há planos duplicados nos preços da faixa.");
  const db = await dbForAdmin();
  const { data: used } = await db.from("quotes").select("id").eq("price_table_id", parsed.data.tableId).limit(1);
  if (used?.length) fail("pricing", "Esta tabela já foi usada e suas faixas são imutáveis; crie uma nova versão.");
  const { data: bandPosition } = await db.from("price_bands").select("position").eq("price_table_id", parsed.data.tableId).eq("category_id", parsed.data.categoryId).order("position", { ascending: false }).limit(1).maybeSingle();
  const participation = parsed.data.participationType === "fixa"
    ? { participation_fixed_cents: parsed.data.participationValue, participation_bps: null }
    : { participation_fixed_cents: null, participation_bps: parsed.data.participationValue };
  const { data: band, error } = await db.from("price_bands").insert({
    price_table_id: parsed.data.tableId, category_id: parsed.data.categoryId,
    fipe_from_cents: parsed.data.from, fipe_until_cents: parsed.data.until,
    adhesion_cents: parsed.data.adhesion, participation_type: parsed.data.participationType,
    ...participation, tracker_required: parsed.data.tracker, position: (bandPosition?.position ?? -1) + 1,
  }).select("id").single();
  if (error || !band) fail("pricing", "Não foi possível criar a faixa. Verifique sobreposições inclusivas e categoria.");
  const planPrices = parsed.data.planPrices.map(([plan_id, monthly_cents], position) => ({ price_band_id: band.id, price_table_id: parsed.data.tableId, plan_id, monthly_cents, position }));
  const { error: pricesError } = await db.from("price_band_plan_prices").insert(planPrices);
  if (pricesError) {
    await db.from("price_bands").delete().eq("id", band.id);
    fail("pricing", "A faixa não foi concluída: verifique se todos os planos atendem à regional da tabela.");
  }
  done("pricing");
}

export async function updatePriceBandAction(form: FormData): Promise<void> {
  const parsed = z.object({
    bandId: z.coerce.number().int().positive(), from: z.coerce.number().int().safe().nonnegative(),
    until: z.coerce.number().int().safe().nonnegative(),
    adhesion: z.union([z.coerce.number().int().safe().nonnegative(), z.literal("").transform(() => null)]),
    participationType: z.enum(["fixa", "percentual"]),
    participationValue: z.coerce.number().int().safe().nonnegative(), tracker: z.boolean(),
  }).safeParse({
    bandId: value(form, "price_band_id"), from: value(form, "fipe_from_cents"),
    until: value(form, "fipe_until_cents"), adhesion: value(form, "adhesion_cents"),
    participationType: value(form, "participation_type"), participationValue: value(form, "participation_value"),
    tracker: form.has("tracker_required"),
  });
  if (!parsed.success) fail("pricing", parsed.error.issues[0]?.message ?? "Faixa FIPE invÃ¡lida.");
  if (parsed.data.until < parsed.data.from) fail("pricing", "O final da faixa deve ser maior ou igual ao inÃ­cio.");
  const db = await dbForAdmin();
  const { data: band, error: bandError } = await db.from("price_bands").select("price_table_id").eq("id", parsed.data.bandId).maybeSingle();
  if (bandError || !band) fail("pricing", "Faixa FIPE nÃ£o encontrada.");
  const { data: used, error: usedError } = await db.from("quotes").select("id").eq("price_table_id", band.price_table_id).limit(1);
  if (usedError) fail("pricing", "NÃ£o foi possÃ­vel verificar o histÃ³rico da tabela.");
  if (used?.length) fail("pricing", "Faixa de tabela utilizada Ã© imutÃ¡vel; crie nova tabela e vigÃªncia.");
  const participation = parsed.data.participationType === "fixa"
    ? { participation_fixed_cents: parsed.data.participationValue, participation_bps: null }
    : { participation_fixed_cents: null, participation_bps: parsed.data.participationValue };
  const { error } = await db.from("price_bands").update({
    fipe_from_cents: parsed.data.from, fipe_until_cents: parsed.data.until,
    adhesion_cents: parsed.data.adhesion, participation_type: parsed.data.participationType,
    ...participation, tracker_required: parsed.data.tracker,
  }).eq("id", parsed.data.bandId);
  if (error) fail("pricing", "NÃ£o foi possÃ­vel atualizar a faixa; confira limites inclusivos e sobreposiÃ§Ã£o.");
  done("pricing");
}

export async function setPriceBandPlanPriceAction(form: FormData): Promise<void> {
  const parsed = z.object({ bandId: z.coerce.number().int().positive(), planId: z.string().min(1), price: z.coerce.number().int().safe().nonnegative() }).safeParse({ bandId: value(form, "price_band_id"), planId: value(form, "plan_id"), price: value(form, "monthly_cents") });
  if (!parsed.success) fail("pricing", "Informe um preço inteiro em centavos.");
  const db = await dbForAdmin();
  const { data: band } = await db.from("price_bands").select("price_table_id").eq("id", parsed.data.bandId).maybeSingle();
  if (!band) fail("pricing", "Faixa não encontrada.");
  const { data: used } = await db.from("quotes").select("id").eq("price_table_id", band.price_table_id).limit(1);
  if (used?.length) fail("pricing", "Preço de tabela já utilizada é imutável; crie uma nova versão.");
  const { error } = await db.from("price_band_plan_prices").upsert({ price_band_id: parsed.data.bandId, price_table_id: band.price_table_id, plan_id: parsed.data.planId, monthly_cents: parsed.data.price, position: await maximumPosition(db, "price_band_plan_prices", [["price_band_id", String(parsed.data.bandId)]]) }, { onConflict: "price_band_id,plan_id" });
  if (error) fail("pricing", "Não foi possível salvar o preço do plano.");
  done("pricing");
}

export async function saveCategoryCeilingAction(form: FormData): Promise<void> {
  const parsed = z.object({ tableId: z.string().min(1), categoryId: z.string().min(1), cents: z.coerce.number().int().safe().nonnegative() }).safeParse({ tableId: value(form, "price_table_id"), categoryId: value(form, "category_id"), cents: value(form, "ceiling_cents") });
  if (!parsed.success) fail("pricing", "Teto deve ser informado em centavos inteiros.");
  const db = await dbForAdmin();
  const { data: used } = await db.from("quotes").select("id").eq("price_table_id", parsed.data.tableId).limit(1);
  if (used?.length) fail("pricing", "Teto de tabela utilizada é imutável; crie uma nova versão.");
  const { error } = await db.from("price_table_category_ceilings").upsert({ price_table_id: parsed.data.tableId, category_id: parsed.data.categoryId, ceiling_cents: parsed.data.cents, position: await maximumPosition(db, "price_table_category_ceilings", [["price_table_id", parsed.data.tableId]]) }, { onConflict: "price_table_id,category_id" });
  if (error) fail("pricing", "Não foi possível salvar o teto por categoria.");
  done("pricing");
}
