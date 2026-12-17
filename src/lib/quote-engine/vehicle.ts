import type {
  QuoteDataset,
  QuoteInput,
  VehicleBrandRecord,
  VehicleCategory,
  VehicleType,
} from "./types.ts";

const categoryIdsByType: Record<VehicleType, string[]> = {
  carro: ["carro", "importado", "caminhonete_especial", "van"],
  moto: ["moto"],
  caminhao: ["caminhao"],
};

export function normalizeVehicleText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

export interface VehicleMatch {
  category: VehicleCategory;
  brand: VehicleBrandRecord | null;
}

export function identifyVehicleCategory(
  input: QuoteInput,
  vehicleListId: string,
  dataset: QuoteDataset,
): VehicleMatch | undefined {
  const directTruck = input.tipo === "caminhao";
  if (directTruck) {
    const category = dataset.categorias.find((item) => item.id === "caminhao");
    return category ? { category, brand: null } : undefined;
  }

  const list = dataset.listas_de_veiculos[vehicleListId];
  if (!list) return undefined;
  const allowed = new Set(categoryIdsByType[input.tipo]);
  const normalizedBrand = normalizeVehicleText(input.marca);
  const normalizedModel = normalizeVehicleText(input.modelo);
  const candidates: Array<{
    category: VehicleCategory;
    brand: VehicleBrandRecord;
    exact: boolean;
    familyLength: number;
  }> = [];

  for (const [categoryId, records] of Object.entries(list)) {
    if (!allowed.has(categoryId)) continue;
    const category = dataset.categorias.find((item) => item.id === categoryId);
    if (!category) continue;
    for (const record of records) {
      if (normalizeVehicleText(record.marca) !== normalizedBrand) continue;
      const exact = record.versoes.some(
        (version) => normalizeVehicleText(version) === normalizedModel,
      );
      const familyLength = record.familias
        .map(normalizeVehicleText)
        .filter((family) => normalizedModel.startsWith(family))
        .reduce((longest, family) => Math.max(longest, family.length), 0);
      if (exact || familyLength > 0) {
        candidates.push({ category, brand: record, exact, familyLength });
      }
    }
  }

  candidates.sort((a, b) => {
    if (a.exact !== b.exact) return a.exact ? -1 : 1;
    if (a.exact) return a.category.desempate - b.category.desempate;
    if (a.familyLength !== b.familyLength) return b.familyLength - a.familyLength;
    return a.category.desempate - b.category.desempate;
  });

  const match = candidates[0];
  return match ? { category: match.category, brand: match.brand } : undefined;
}
