import type { PriceBand, PriceTable } from "./types.ts";

export function findPriceBand(
  table: PriceTable,
  categoryId: string,
  fipeValueCentavos: number,
): PriceBand | undefined {
  return table.faixas.find(
    (band) =>
      band.categoria === categoryId &&
      band.fipe_de_centavos <= fipeValueCentavos &&
      fipeValueCentavos <= band.fipe_ate_centavos,
  );
}

export function getCategoryCeiling(
  table: PriceTable,
  categoryId: string,
): number | undefined {
  return table.teto_centavos[categoryId];
}
