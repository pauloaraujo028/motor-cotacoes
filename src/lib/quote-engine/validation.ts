import type { QuoteInput } from "./types.ts";
import { z } from "zod";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function isValidInput(input: QuoteInput): boolean {
  return quoteInputSchema.safeParse(input).success;
}

const centsSchema = z.number().refine(
  (value) => Number.isSafeInteger(value) && value >= 0,
  "Deve ser um valor inteiro não negativo em centavos.",
);

export const quoteInputSchema: z.ZodType<QuoteInput> = z.object({
  data: z.string().refine(isValidDate, "Informe uma data válida no formato AAAA-MM-DD."),
  base: z.string().trim().min(1),
  uf: z.string().optional(),
  tipo: z.enum(["carro", "moto", "caminhao"]),
  marca: z.string().trim().min(1),
  modelo: z.string().trim().min(1),
  ano_modelo: z.number().int().positive().optional(),
  valor_fipe_centavos: centsSchema,
  plano: z.string().min(1).optional(),
  adicionais: z.record(z.string(), z.array(z.string())).optional(),
  adesoes: z.record(z.string(), centsSchema).optional(),
  cupom_pct: z.union([z.literal(5), z.literal(10), z.literal(15)]).optional(),
});

export function addDays(date: string, days: number): string {
  const result = new Date(`${date}T00:00:00.000Z`);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}
