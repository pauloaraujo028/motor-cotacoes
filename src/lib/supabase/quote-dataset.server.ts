import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { normalizeVehicleText } from "../quote-engine/vehicle.ts";
import { quoteDatasetSchema } from "../quote-engine/schema.ts";
import type { QuoteDataset } from "../quote-engine/types.ts";

type Row = Record<string, unknown>;
type TableName =
  | "quote_dataset_metadata"
  | "regionals"
  | "regional_ufs"
  | "sales_bases"
  | "base_regionals"
  | "vehicle_categories"
  | "services"
  | "additionals"
  | "additional_conflicts"
  | "plans"
  | "plan_regions"
  | "plan_services"
  | "plan_additionals"
  | "vehicle_lists"
  | "vehicle_list_entries"
  | "vehicle_families"
  | "vehicle_versions"
  | "price_tables"
  | "price_table_category_ceilings"
  | "price_bands"
  | "price_band_plan_prices";

const PAGE_SIZE = 1000;

const TABLES: ReadonlyArray<readonly [TableName, readonly string[]]> = [
  ["quote_dataset_metadata", ["singleton"]],
  ["regionals", ["position"]],
  ["regional_ufs", ["regional_id", "position"]],
  ["sales_bases", ["position"]],
  ["base_regionals", ["base_id", "position"]],
  ["vehicle_categories", ["position"]],
  ["services", ["position"]],
  ["additionals", ["position"]],
  ["additional_conflicts", ["additional_id", "conflicting_additional_id"]],
  ["plans", ["position"]],
  ["plan_regions", ["plan_id", "position"]],
  ["plan_services", ["plan_id", "regional_id", "position"]],
  ["plan_additionals", ["plan_id", "regional_id", "position"]],
  ["vehicle_lists", ["position"]],
  ["vehicle_list_entries", ["vehicle_list_id", "category_id", "position"]],
  ["vehicle_families", ["vehicle_list_entry_id", "position"]],
  ["vehicle_versions", ["vehicle_list_entry_id", "position"]],
  ["price_tables", ["position"]],
  ["price_table_category_ceilings", ["price_table_id", "position"]],
  ["price_bands", ["price_table_id", "category_id", "position"]],
  ["price_band_plan_prices", ["price_band_id", "position"]],
];

function createServiceClient(): SupabaseClient {
  if (typeof window !== "undefined") {
    throw new Error("O dataset de cotações só pode ser carregado no servidor.");
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error("Configuração server-side do Supabase ausente.");
  }
  return createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

async function readTable(client: SupabaseClient, table: TableName, order: readonly string[]): Promise<Row[]> {
  const rows: Row[] = [];
  for (let start = 0; ; start += PAGE_SIZE) {
    let query = client.from(table).select("*");
    for (const column of order) query = query.order(column, { ascending: true });
    const { data, error } = await query.range(start, start + PAGE_SIZE - 1);
    if (error) throw new Error(`Falha ao consultar ${table}: ${error.message}`);
    const page = (data ?? []) as unknown as Row[];
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return rows;
}

function text(row: Row, key: string): string {
  const value = row[key];
  if (typeof value !== "string") throw new Error(`Campo textual inválido: ${key}`);
  return value;
}

function integer(row: Row, key: string): number {
  const value = row[key];
  if (typeof value !== "number" && typeof value !== "string") {
    throw new Error(`Campo inteiro inválido: ${key}`);
  }
  if (typeof value === "string" && !/^-?\d+$/.test(value)) {
    throw new Error(`BIGINT inválido: ${key}`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) throw new Error(`Inteiro fora do intervalo seguro: ${key}`);
  return parsed;
}

function optionalInteger(row: Row, key: string): number | null {
  return row[key] === null || row[key] === undefined ? null : integer(row, key);
}

function isActive(row: Row): boolean {
  return row.is_active === true;
}

function group<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const result = new Map<string, T[]>();
  for (const item of items) {
    const itemKey = key(item);
    const list = result.get(itemKey) ?? [];
    list.push(item);
    result.set(itemKey, list);
  }
  return result;
}

/** Fetches all configuration rows in paged, per-table queries and validates the rebuilt dataset. */
export async function loadQuoteDataset(client: SupabaseClient = createServiceClient()): Promise<QuoteDataset> {
  const fetched: Array<readonly [TableName, Row[]]> = [];
  for (let index = 0; index < TABLES.length; index += 5) {
    const batch = await Promise.all(
      TABLES.slice(index, index + 5)
        .map(async ([table, order]) => [table, await readTable(client, table, order)] as const),
    );
    fetched.push(...batch);
  }
  const tables = new Map<TableName, Row[]>(fetched);
  const rows = (name: TableName) => tables.get(name) ?? [];

  const metadataRows = rows("quote_dataset_metadata");
  if (metadataRows.length !== 1) {
    throw new Error(`Esperado um registro em quote_dataset_metadata; encontrados ${metadataRows.length}.`);
  }
  const metadata = metadataRows[0];
  const regionRows = rows("regionals").filter(isActive);
  const regionalIds = new Set(regionRows.map((row) => text(row, "id")));
  const categoryRows = rows("vehicle_categories").filter(isActive);
  const categoryIds = new Set(categoryRows.map((row) => text(row, "id")));
  const categoryOrder = new Map(categoryRows.map((row, index) => [text(row, "id"), index]));
  const serviceRows = rows("services").filter(isActive);
  const serviceIds = new Set(serviceRows.map((row) => text(row, "id")));
  const additionalRows = rows("additionals").filter(isActive);
  const additionalIds = new Set(additionalRows.map((row) => text(row, "id")));
  const planRows = rows("plans").filter(isActive);
  const planIds = new Set(planRows.map((row) => text(row, "id")));

  const ufsByRegional = group(
    rows("regional_ufs").filter((row) => regionalIds.has(text(row, "regional_id"))),
    (row) => text(row, "regional_id"),
  );
  const regionals = regionRows.map((row) => ({
    id: text(row, "id"),
    nome: text(row, "name"),
    ufs: (ufsByRegional.get(text(row, "id")) ?? []).map((item) => text(item, "uf")),
  }));

  const baseRegions = group(
    rows("base_regionals").filter((row) => regionalIds.has(text(row, "regional_id"))),
    (row) => text(row, "base_id"),
  );
  const bases = rows("sales_bases").filter(isActive).map((row) => ({
    id: text(row, "id"),
    nome: text(row, "name"),
    publico: text(row, "audience"),
    regionais: (baseRegions.get(text(row, "id")) ?? []).map((item) => text(item, "regional_id")),
  }));

  const categorias = categoryRows.map((row) => ({
    id: text(row, "id"), nome: text(row, "name"), tipo_veiculo: text(row, "vehicle_type"),
    desempate: integer(row, "tie_break_order"),
  }));
  const servicos = serviceRows.map((row) => ({
    id: text(row, "id"), nome: text(row, "name"), tipo: text(row, "service_type"),
    ...(row.description === null || row.description === undefined
      ? {} : { descricao: text(row, "description") }),
  }));

  const conflictsByAdditional = new Map<string, Array<{ position: number; id: string }>>();
  for (const row of rows("additional_conflicts")) {
    const firstId = text(row, "additional_id");
    const secondId = text(row, "conflicting_additional_id");
    if (!additionalIds.has(firstId) || !additionalIds.has(secondId)) continue;
    if (row.position_additional !== null) {
      conflictsByAdditional.set(firstId, [...(conflictsByAdditional.get(firstId) ?? []), {
        position: integer(row, "position_additional"), id: secondId,
      }]);
    }
    if (row.position_conflicting_additional !== null) {
      conflictsByAdditional.set(secondId, [...(conflictsByAdditional.get(secondId) ?? []), {
        position: integer(row, "position_conflicting_additional"), id: firstId,
      }]);
    }
  }
  const adicionais = additionalRows.map((row) => ({
    id: text(row, "id"), nome: text(row, "name"), preco_centavos: integer(row, "default_price_cents"),
    conflita_com: (conflictsByAdditional.get(text(row, "id")) ?? [])
      .sort((a, b) => a.position - b.position).map((conflict) => conflict.id),
  }));

  const regionsByPlan = group(
    rows("plan_regions").filter((row) => regionalIds.has(text(row, "regional_id"))),
    (row) => text(row, "plan_id"),
  );
  const servicesByComposition = group(
    rows("plan_services").filter((row) => serviceIds.has(text(row, "service_id"))),
    (row) => `${text(row, "plan_id")}\u0000${text(row, "regional_id")}`,
  );
  const additionsByComposition = group(
    rows("plan_additionals").filter((row) => additionalIds.has(text(row, "additional_id"))),
    (row) => `${text(row, "plan_id")}\u0000${text(row, "regional_id")}`,
  );
  const planos = planRows.map((row) => {
    const id = text(row, "id");
    const regionais = (regionsByPlan.get(id) ?? []).map((item) => text(item, "regional_id"));
    const composicao: Record<string, { servicos: Array<{ servico: string; detalhe?: string }>; adicionais: Array<{ adicional: string; preco_centavos: number }> }> = {};
    for (const regional of regionais) {
      const key = `${id}\u0000${regional}`;
      composicao[regional] = {
        servicos: (servicesByComposition.get(key) ?? []).map((item) => ({
          servico: text(item, "service_id"),
          ...(item.detail === null ? {} : { detalhe: text(item, "detail") }),
        })),
        adicionais: (additionsByComposition.get(key) ?? []).map((item) => ({
          adicional: text(item, "additional_id"), preco_centavos: integer(item, "price_cents"),
        })),
      };
    }
    return {
      id, nome: text(row, "name"), descricao: text(row, "description"),
      tipo_veiculo: text(row, "vehicle_type"), ordem: integer(row, "display_order"),
      regionais, composicao,
    };
  });

  const entries = rows("vehicle_list_entries").filter((row) => categoryIds.has(text(row, "category_id")));
  const familiesByEntry = group(rows("vehicle_families"), (row) => String(row.vehicle_list_entry_id));
  const versionsByEntry = group(rows("vehicle_versions"), (row) => String(row.vehicle_list_entry_id));
  const entriesByListCategory = group(entries, (row) => `${text(row, "vehicle_list_id")}\u0000${text(row, "category_id")}`);
  const listas_de_veiculos: QuoteDataset["listas_de_veiculos"] = {};
  for (const list of rows("vehicle_lists")) {
    const listId = text(list, "id");
    const vehicleList: QuoteDataset["listas_de_veiculos"][string] = {};
    for (const category of categorias) {
      const key = `${listId}\u0000${category.id}`;
      const brands = entriesByListCategory.get(key) ?? [];
      if (brands.length === 0) continue;
      vehicleList[category.id] = brands.map((entry) => {
        const id = String(entry.id);
        return {
          marca: text(entry, "brand_name"),
          ano_minimo: optionalInteger(entry, "minimum_model_year"),
          familias: (familiesByEntry.get(id) ?? []).map((family) => text(family, "family_name")),
          versoes: (versionsByEntry.get(id) ?? []).map((version) => text(version, "version_name")),
        };
      });
    }
    listas_de_veiculos[listId] = vehicleList;
  }

  const ceilingsByTable = group(
    rows("price_table_category_ceilings").filter((row) => categoryIds.has(text(row, "category_id"))),
    (row) => text(row, "price_table_id"),
  );
  const bandsByTable = group(rows("price_bands").filter((row) => categoryIds.has(text(row, "category_id"))),
    (row) => text(row, "price_table_id"));
  const bandPricesById = group(
    rows("price_band_plan_prices").filter((row) => planIds.has(text(row, "plan_id"))),
    (row) => String(row.price_band_id),
  );
  const tabelas = rows("price_tables")
    .filter((row) => regionalIds.has(text(row, "regional_id")))
    .map((row) => {
      const id = text(row, "id");
      const teto_centavos: Record<string, number> = {};
      for (const ceiling of ceilingsByTable.get(id) ?? []) {
        teto_centavos[text(ceiling, "category_id")] = integer(ceiling, "ceiling_cents");
      }
      const faixas = [...(bandsByTable.get(id) ?? [])]
        .sort((left, right) => (categoryOrder.get(text(left, "category_id")) ?? Number.MAX_SAFE_INTEGER)
          - (categoryOrder.get(text(right, "category_id")) ?? Number.MAX_SAFE_INTEGER)
          || integer(left, "position") - integer(right, "position"))
        .map((band) => {
        const prices: Record<string, number> = {};
        for (const price of bandPricesById.get(String(band.id)) ?? []) {
          prices[text(price, "plan_id")] = integer(price, "monthly_cents");
        }
        const participation = text(band, "participation_type");
        return {
          categoria: text(band, "category_id"),
          fipe_de_centavos: integer(band, "fipe_from_cents"),
          fipe_ate_centavos: integer(band, "fipe_until_cents"),
          adesao_centavos: optionalInteger(band, "adhesion_cents"),
          participacao: participation === "fixa"
            ? { tipo: "fixa", centavos: integer(band, "participation_fixed_cents") }
            : { tipo: "percentual", bps: integer(band, "participation_bps") },
          cobra_rastreador: band.tracker_required === true,
          mensalidades: prices,
        };
        });
      return {
        id, regional: text(row, "regional_id"), nome: text(row, "name"),
        vigente_de: text(row, "effective_from"), vigente_ate: row.effective_until === null ? null : text(row, "effective_until"),
        adesao_padrao_centavos: integer(row, "default_adhesion_cents"),
        lista_de_veiculos: text(row, "vehicle_list_id"), teto_centavos, faixas,
      };
    });

  const candidate = {
    versao: text(metadata, "dataset_version"),
    moeda: text(metadata, "currency"),
    notas: metadata.notes,
    regionais: regionals, bases, categorias, servicos, adicionais, planos, tabelas, listas_de_veiculos,
  };
  const parsed = quoteDatasetSchema.safeParse(candidate);
  if (!parsed.success) {
    const details = parsed.error.issues.slice(0, 20)
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("\n");
    throw new Error(`QuoteDataset reconstruído inválido:\n${details}`);
  }
  return parsed.data;
}

export { normalizeVehicleText };
