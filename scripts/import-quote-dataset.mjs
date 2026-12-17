import { readFile } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import { createClient } from "@supabase/supabase-js";
import { quoteDatasetSchema } from "../src/lib/quote-engine/schema.ts";
import { normalizeVehicleText } from "../src/lib/quote-engine/vehicle.ts";
import { loadQuoteDataset } from "../src/lib/supabase/quote-dataset.server.ts";
import { describeDatasetDifferences } from "./quote-dataset-diff.mjs";

const BATCH_SIZE = 250;
const PAGE_SIZE = 1000;
const DATASET_KEYS = [
  "versao", "moeda", "notas", "regionais", "bases", "categorias", "servicos",
  "adicionais", "planos", "tabelas", "listas_de_veiculos",
];
const CONFLICT_KEYS = {
  quote_dataset_metadata: "singleton",
  regionals: "id",
  regional_ufs: "uf",
  sales_bases: "id",
  base_regionals: "base_id,regional_id",
  vehicle_categories: "id",
  services: "id",
  additionals: "id",
  additional_conflicts: "additional_id,conflicting_additional_id",
  plans: "id",
  plan_regions: "plan_id,regional_id",
  plan_services: "plan_id,regional_id,position",
  plan_additionals: "plan_id,regional_id,position",
  vehicle_lists: "id",
  vehicle_list_entries: "vehicle_list_id,category_id,position",
  vehicle_families: "vehicle_list_entry_id,position",
  vehicle_versions: "vehicle_list_entry_id,position",
  price_tables: "id",
  price_table_category_ceilings: "price_table_id,category_id",
  price_bands: "price_table_id,category_id,fipe_from_cents",
  price_band_plan_prices: "price_band_id,plan_id",
};

function fail(message) {
  console.error(`Importação não concluída: ${message}`);
  process.exitCode = 1;
}

function orderedRecords(records) {
  return records.map((record, position) => ({ ...record, position }));
}

function buildRows(dataset) {
  const rows = {
    quote_dataset_metadata: [{ singleton: true, dataset_version: dataset.versao, currency: dataset.moeda, notes: dataset.notas }],
    regionals: [], regional_ufs: [], sales_bases: [], base_regionals: [],
    vehicle_categories: [], services: [], additionals: [], additional_conflicts: [],
    plans: [], plan_regions: [], plan_services: [], plan_additionals: [],
    vehicle_lists: [], vehicle_list_entries: [], vehicle_families: [], vehicle_versions: [],
    price_tables: [], price_table_category_ceilings: [], price_bands: [], price_band_plan_prices: [],
  };

  rows.regionals = orderedRecords(dataset.regionais.map((item) => ({ id: item.id, name: item.nome, is_active: true })));
  rows.regional_ufs = dataset.regionais.flatMap((regional) => regional.ufs.map((uf, position) => ({ uf, regional_id: regional.id, position })));
  rows.sales_bases = orderedRecords(dataset.bases.map((item) => ({ id: item.id, name: item.nome, audience: item.publico, is_active: true })));
  rows.base_regionals = dataset.bases.flatMap((base) => base.regionais.map((regional_id, position) => ({ base_id: base.id, regional_id, position })));
  rows.vehicle_categories = orderedRecords(dataset.categorias.map((item) => ({
    id: item.id, name: item.nome, vehicle_type: item.tipo_veiculo,
    tie_break_order: item.desempate, is_active: true,
  })));
  rows.services = orderedRecords(dataset.servicos.map((item) => ({
    id: item.id, name: item.nome, service_type: item.tipo,
    description: item.descricao ?? null, is_active: true,
  })));
  rows.additionals = orderedRecords(dataset.adicionais.map((item) => ({
    id: item.id, name: item.nome, default_price_cents: item.preco_centavos, is_active: true,
  })));

  const conflicts = new Map();
  for (const additional of dataset.adicionais) {
    additional.conflita_com.forEach((conflictingId, position) => {
      const [first, second] = [additional.id, conflictingId].sort();
      const key = `${first}\u0000${second}`;
      const pair = conflicts.get(key) ?? {
        additional_id: first,
        conflicting_additional_id: second,
        position_additional: null,
        position_conflicting_additional: null,
      };
      if (additional.id === first) pair.position_additional = position;
      else pair.position_conflicting_additional = position;
      conflicts.set(key, pair);
    });
  }
  rows.additional_conflicts = [...conflicts.values()];

  rows.plans = orderedRecords(dataset.planos.map((item) => ({
    id: item.id, name: item.nome, description: item.descricao,
    vehicle_type: item.tipo_veiculo, display_order: item.ordem, is_active: true,
  })));
  rows.plan_regions = dataset.planos.flatMap((plan) => plan.regionais.map((regional_id, position) => ({ plan_id: plan.id, regional_id, position })));
  for (const plan of dataset.planos) {
    for (const [regionalId, composition] of Object.entries(plan.composicao)) {
      rows.plan_services.push(...composition.servicos.map((service, position) => ({
        plan_id: plan.id, regional_id: regionalId, position,
        service_id: service.servico, detail: service.detalhe ?? null,
      })));
      rows.plan_additionals.push(...composition.adicionais.map((additional, position) => ({
        plan_id: plan.id, regional_id: regionalId, position,
        additional_id: additional.adicional, price_cents: additional.preco_centavos,
      })));
    }
  }

  const entryKeyBySource = new Map();
  const listIds = Object.keys(dataset.listas_de_veiculos);
  rows.vehicle_lists = listIds.map((id, position) => ({ id, position }));
  for (const [listId, list] of Object.entries(dataset.listas_de_veiculos)) {
    for (const [categoryId, brands] of Object.entries(list)) {
      brands.forEach((brand, position) => {
        const key = `${listId}\u0000${categoryId}\u0000${position}`;
        entryKeyBySource.set(key, { listId, categoryId, position, brand });
        rows.vehicle_list_entries.push({
          vehicle_list_id: listId,
          category_id: categoryId,
          position,
          brand_name: brand.marca,
          normalized_brand: normalizeVehicleText(brand.marca),
          minimum_model_year: brand.ano_minimo,
        });
      });
    }
  }

  rows.price_tables = orderedRecords(dataset.tabelas.map((table) => ({
    id: table.id, regional_id: table.regional, name: table.nome,
    effective_from: table.vigente_de, effective_until: table.vigente_ate,
    default_adhesion_cents: table.adesao_padrao_centavos,
    vehicle_list_id: table.lista_de_veiculos,
  })));
  for (const table of dataset.tabelas) {
    rows.price_table_category_ceilings.push(...Object.entries(table.teto_centavos).map(([category_id, ceiling_cents], position) => ({
      price_table_id: table.id, category_id, ceiling_cents, position,
    })));
    table.faixas.forEach((band, position) => {
      rows.price_bands.push({
        price_table_id: table.id, category_id: band.categoria, position,
        fipe_from_cents: band.fipe_de_centavos, fipe_until_cents: band.fipe_ate_centavos,
        adhesion_cents: band.adesao_centavos,
        participation_type: band.participacao.tipo,
        participation_fixed_cents: band.participacao.tipo === "fixa" ? band.participacao.centavos : null,
        participation_bps: band.participacao.tipo === "percentual" ? band.participacao.bps : null,
        tracker_required: band.cobra_rastreador,
      });
    });
  }
  return { rows, entryKeyBySource };
}

function countRows(rows) {
  return Object.fromEntries(Object.entries(rows).map(([table, items]) => [table, items.length]));
}

function expectedCounts(dataset, rows) {
  const counts = countRows(rows);
  const allBrands = Object.values(dataset.listas_de_veiculos)
    .flatMap((list) => Object.values(list)).flat();
  counts.vehicle_families = allBrands.reduce((sum, brand) => sum + brand.familias.length, 0);
  counts.vehicle_versions = allBrands.reduce((sum, brand) => sum + brand.versoes.length, 0);
  counts.price_band_plan_prices = dataset.tabelas.reduce((sum, table) =>
    sum + table.faixas.reduce((bands, band) => bands + Object.keys(band.mensalidades).length, 0), 0);
  return counts;
}

async function readAll(client, table, orderBy) {
  const records = [];
  for (let start = 0; ; start += PAGE_SIZE) {
    let query = client.from(table).select("*");
    for (const column of orderBy) query = query.order(column, { ascending: true });
    const { data, error } = await query.range(start, start + PAGE_SIZE - 1);
    if (error) throw new Error(`Falha ao ler ${table}: ${error.message}`);
    records.push(...(data ?? []));
    if ((data ?? []).length < PAGE_SIZE) return records;
  }
}

async function upsertRows(client, table, rows) {
  const conflict = CONFLICT_KEYS[table];
  if (!conflict) throw new Error(`Chave de idempotência ausente para ${table}`);
  for (let start = 0; start < rows.length; start += BATCH_SIZE) {
    const batch = rows.slice(start, start + BATCH_SIZE);
    const { error } = await client.from(table).upsert(batch, {
      onConflict: conflict,
      ignoreDuplicates: true,
    });
    if (error) throw new Error(`Falha no lote ${Math.floor(start / BATCH_SIZE) + 1} de ${table}: ${error.message}`);
  }
}

async function insertDependentVehicleRows(client, source) {
  const dbEntries = await readAll(client, "vehicle_list_entries", ["vehicle_list_id", "category_id", "position"]);
  const entryIds = new Map(dbEntries.map((row) => [`${row.vehicle_list_id}\u0000${row.category_id}\u0000${row.position}`, row.id]));
  const familyRows = [];
  const versionRows = [];
  for (const [key, item] of source.entryKeyBySource) {
    const entryId = entryIds.get(key);
    if (entryId === undefined) throw new Error(`Importação incompleta: registro de veículo ausente (${item.listId}/${item.categoryId}/${item.position}).`);
    item.brand.familias.forEach((family_name, position) => familyRows.push({
      vehicle_list_entry_id: entryId, position, family_name,
      normalized_family: normalizeVehicleText(family_name),
    }));
    item.brand.versoes.forEach((version_name, position) => versionRows.push({
      vehicle_list_entry_id: entryId, position, version_name,
      normalized_version: normalizeVehicleText(version_name),
    }));
  }
  await upsertRows(client, "vehicle_families", familyRows);
  await upsertRows(client, "vehicle_versions", versionRows);
}

async function insertDependentPrices(client, dataset) {
  const bands = await readAll(client, "price_bands", ["price_table_id", "category_id", "position"]);
  const bandIds = new Map(bands.map((row) => [
    `${row.price_table_id}\u0000${row.category_id}\u0000${row.fipe_from_cents}`,
    row.id,
  ]));
  const prices = [];
  for (const table of dataset.tabelas) {
    for (const band of table.faixas) {
      const key = `${table.id}\u0000${band.categoria}\u0000${band.fipe_de_centavos}`;
      const priceBandId = bandIds.get(key);
      if (priceBandId === undefined) throw new Error(`Importação incompleta: faixa ausente (${table.id}/${band.categoria}/${band.fipe_de_centavos}).`);
      Object.entries(band.mensalidades).forEach(([plan_id, monthly_cents], position) => {
        prices.push({ price_band_id: priceBandId, price_table_id: table.id, plan_id, monthly_cents, position });
      });
    }
  }
  await upsertRows(client, "price_band_plan_prices", prices);
}

async function runApply(dataset, source, confirmedProjectRef) {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY
      || (!process.env.SUPABASE_URL && !process.env.NEXT_PUBLIC_SUPABASE_URL)) {
    try { process.loadEnvFile(".env.local"); } catch { /* CI may provide the variables directly. */ }
  }
  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Defina NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY para --apply.");
  let targetHost;
  try { targetHost = new URL(url).hostname; } catch { throw new Error("URL do Supabase inválida."); }
  if (targetHost !== `${confirmedProjectRef}.supabase.co`) {
    throw new Error("A URL de Supabase não corresponde à ref confirmada; nenhuma conexão foi aberta.");
  }
  const client = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });

  const tableOrder = [
    "quote_dataset_metadata", "regionals", "regional_ufs", "sales_bases", "base_regionals",
    "vehicle_categories", "services", "additionals", "additional_conflicts", "plans",
    "plan_regions", "plan_services", "plan_additionals", "vehicle_lists",
    "vehicle_list_entries", "price_tables", "price_table_category_ceilings", "price_bands",
  ];
  for (const table of tableOrder) await upsertRows(client, table, source.rows[table]);
  await insertDependentVehicleRows(client, source);
  await insertDependentPrices(client, dataset);

  const rebuilt = await loadQuoteDataset(client);
  const official = Object.fromEntries(DATASET_KEYS.map((key) => [key, dataset[key]]));
  if (!isDeepStrictEqual(rebuilt, official)) {
    const differences = describeDatasetDifferences(rebuilt, official);
    throw new Error(`Verificação pós-importação divergiu do QuoteDataset oficial:\n${differences.join("\n")}\nNenhuma linha foi apagada ou sobrescrita.`);
  }
  console.log("Importação validada: QuoteDataset remoto equivalente ao arquivo oficial.");
  console.log(JSON.stringify(expectedCounts(dataset, source.rows), null, 2));
}

async function main() {
  const mode = process.argv.slice(2);
  if (!mode.length || !["--dry-run", "--apply"].includes(mode[0])) {
    throw new Error("Escolha explicitamente --dry-run ou --apply.");
  }
  if (mode[0] === "--dry-run" && mode.length !== 1) {
    throw new Error("--dry-run não aceita opções adicionais.");
  }
  let confirmedProjectRef = null;
  if (mode[0] === "--apply") {
    const projectOption = mode[1] ?? "";
    const prefix = "--confirm-project-ref=";
    confirmedProjectRef = projectOption.startsWith(prefix) ? projectOption.slice(prefix.length) : null;
    if (mode.length !== 2 || !/^[a-z0-9]{20}$/.test(confirmedProjectRef ?? "")) {
      throw new Error("--apply exige --confirm-project-ref=<ref> para confirmar o projeto remoto de destino.");
    }
  }
  const raw = JSON.parse(await readFile(new URL("../dados.json", import.meta.url), "utf8"));
  const parsed = quoteDatasetSchema.safeParse(raw);
  if (!parsed.success) {
    const details = parsed.error.issues.slice(0, 20).map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("\n");
    throw new Error(`dados.json inválido:\n${details}`);
  }
  const dataset = Object.fromEntries(DATASET_KEYS.map((key) => [key, parsed.data[key]]));
  const source = buildRows(dataset);
  const counts = expectedCounts(dataset, source.rows);
  const vehicleTotal = counts.vehicle_list_entries + counts.vehicle_families + counts.vehicle_versions;

  if (mode[0] === "--dry-run") {
    console.log("DRY-RUN: dados validados e transformados; nenhuma conexão ou gravação foi feita.");
    console.log(`Casos oficiais preservados para testes: ${raw.casos_de_conferencia?.casos?.length ?? 0}`);
    console.log(`Registros de veículos (marcas + famílias + versões): ${vehicleTotal}`);
    console.log(JSON.stringify(counts, null, 2));
    return;
  }
  console.log("Aplicando lotes idempotentes no Supabase; não remova nem substitua configurações existentes.");
  await runApply(dataset, source, confirmedProjectRef);
}

main().catch((error) => fail(error instanceof Error ? error.message : "erro desconhecido"));
