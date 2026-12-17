import "server-only";

import { createSupabaseServerClient } from "@/lib/supabase/server";

export type ConfigSection = "regionals" | "bases" | "services" | "additionals" | "plans" | "pricing";

const sections = new Set<ConfigSection>(["regionals", "bases", "services", "additionals", "plans", "pricing"]);

export function isConfigSection(value: string): value is ConfigSection {
  return sections.has(value as ConfigSection);
}

export async function getAdminConfigData(section: ConfigSection) {
  const db = await createSupabaseServerClient();
  if (section === "regionals") {
    const [regionals, ufs] = await Promise.all([
      db.from("regionals").select("id,name,is_active,position").order("position"),
      db.from("regional_ufs").select("uf,regional_id,position").order("regional_id").order("position"),
    ]);
    if (regionals.error || ufs.error) throw new Error("Não foi possível carregar regionais e UFs.");
    return { regionals: regionals.data ?? [], ufs: ufs.data ?? [] };
  }
  if (section === "bases") {
    const [bases, mappings, regionals] = await Promise.all([
      db.from("sales_bases").select("id,name,audience,is_active,position").order("position"),
      db.from("base_regionals").select("base_id,regional_id,position").order("base_id").order("position"),
      db.from("regionals").select("id,name,is_active").order("position"),
    ]);
    if (bases.error || mappings.error || regionals.error) throw new Error("Não foi possível carregar bases e regionais.");
    return { bases: bases.data ?? [], mappings: mappings.data ?? [], regionals: regionals.data ?? [] };
  }
  if (section === "services") {
    const { data, error } = await db.from("services").select("id,name,description,service_type,is_active,position").order("position");
    if (error) throw new Error("Não foi possível carregar os serviços.");
    return { services: data ?? [] };
  }
  if (section === "additionals") {
    const [additionals, conflicts] = await Promise.all([
      db.from("additionals").select("id,name,default_price_cents,is_active,position").order("position"),
      db.from("additional_conflicts").select("additional_id,conflicting_additional_id,position_additional,position_conflicting_additional"),
    ]);
    if (additionals.error || conflicts.error) throw new Error("Não foi possível carregar os adicionais.");
    return { additionals: additionals.data ?? [], conflicts: conflicts.data ?? [] };
  }
  if (section === "plans") {
    const [plans, regions, services, additionals, planServices, planAdditionals] = await Promise.all([
      db.from("plans").select("id,name,description,vehicle_type,display_order,is_active,position").order("position"),
      db.from("plan_regions").select("plan_id,regional_id,position").order("plan_id").order("position"),
      db.from("services").select("id,name,is_active").order("position"),
      db.from("additionals").select("id,name,is_active").order("position"),
      db.from("plan_services").select("plan_id,regional_id,position,service_id,detail").order("plan_id").order("regional_id").order("position"),
      db.from("plan_additionals").select("plan_id,regional_id,position,additional_id,price_cents").order("plan_id").order("regional_id").order("position"),
    ]);
    if ([plans, regions, services, additionals, planServices, planAdditionals].some((result) => result.error)) throw new Error("Não foi possível carregar planos e composições.");
    return { plans: plans.data ?? [], regions: regions.data ?? [], services: services.data ?? [], additionals: additionals.data ?? [], planServices: planServices.data ?? [], planAdditionals: planAdditionals.data ?? [] };
  }
  const [tables, regionals, categories, plans, lists, ceilings, bands, planPrices, used] = await Promise.all([
    db.from("price_tables").select("id,regional_id,name,effective_from,effective_until,default_adhesion_cents,vehicle_list_id,position").order("regional_id").order("effective_from", { ascending: false }),
    db.from("regionals").select("id,name,is_active").order("position"),
    db.from("vehicle_categories").select("id,name,is_active").order("position"),
    db.from("plans").select("id,name,is_active").order("display_order"),
    db.from("vehicle_lists").select("id").order("position"),
    db.from("price_table_category_ceilings").select("price_table_id,category_id,ceiling_cents,position").order("price_table_id").order("position"),
    db.from("price_bands").select("id,price_table_id,category_id,fipe_from_cents,fipe_until_cents,adhesion_cents,participation_type,participation_fixed_cents,participation_bps,tracker_required,position").order("price_table_id").order("category_id").order("position"),
    db.from("price_band_plan_prices").select("price_band_id,plan_id,monthly_cents,position").order("price_band_id").order("position"),
    db.from("quotes").select("price_table_id"),
  ]);
  if ([tables, regionals, categories, plans, lists, ceilings, bands, planPrices, used].some((result) => result.error)) throw new Error("Não foi possível carregar as tabelas de preço.");
  const usedIds = new Set((used.data ?? []).map((quote) => quote.price_table_id));
  return { tables: tables.data ?? [], regionals: regionals.data ?? [], categories: categories.data ?? [], plans: plans.data ?? [], lists: lists.data ?? [], ceilings: ceilings.data ?? [], bands: bands.data ?? [], planPrices: planPrices.data ?? [], usedIds: [...usedIds] };
}
