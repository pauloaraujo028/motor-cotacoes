import type { QuoteDataset, QuoteError, QuoteInput } from "./types.ts";
import { quoteError } from "./errors.ts";

export type GeographyResult =
  | { ok: true; regional: string; base: string }
  | QuoteError;

export function identifyGeography(
  input: QuoteInput,
  dataset: QuoteDataset,
): GeographyResult {
  const base = dataset.bases.find((candidate) => candidate.id === input.base);
  if (!base) return quoteError("base_inexistente");

  let regional: string | undefined;
  if (input.uf?.trim()) {
    const uf = input.uf.trim().toUpperCase();
    regional = dataset.regionais.find((region) =>
      region.ufs.some((state) => state.toUpperCase() === uf),
    )?.id;
    if (!regional) return quoteError("uf_sem_regional");
  } else {
    if (base.regionais.length !== 1) return quoteError("uf_obrigatoria");
    [regional] = base.regionais;
  }

  if (!base.regionais.includes(regional!)) {
    return quoteError("regional_fora_da_base");
  }
  return { ok: true, regional: regional!, base: base.id };
}
