import type { PriceTable, QuoteDataset } from "./types.ts";

export function selectCurrentTable(
  regional: string,
  date: string,
  dataset: QuoteDataset,
): PriceTable | undefined {
  return dataset.tabelas
    .filter(
      (table) =>
        table.regional === regional &&
        table.vigente_de <= date &&
        (table.vigente_ate === null || table.vigente_ate >= date),
    )
    .sort((a, b) => b.vigente_de.localeCompare(a.vigente_de))[0];
}
