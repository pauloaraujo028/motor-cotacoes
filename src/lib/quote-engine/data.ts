import rawData from "../../../dados.json" with { type: "json" };
import { quoteDatasetSchema } from "./schema.ts";
import type { QuoteDataset } from "./types.ts";

/** Fail at startup rather than let malformed or dangling operational data reach calculations. */
const parsedDataset = quoteDatasetSchema.safeParse(rawData);

if (!parsedDataset.success) {
  const details = parsedDataset.error.issues
    .slice(0, 12)
    .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
    .join("\n");
  throw new Error(`dados.json inválido; motor de cotação não iniciado.\n${details}`);
}

export const quoteDataset: QuoteDataset = parsedDataset.data;
