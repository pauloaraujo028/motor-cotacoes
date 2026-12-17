import { z } from "zod";

const id = z.string().uuid();
const phone = z.string().trim().min(8, "Informe um celular válido.").max(30);

export const negotiationFormSchema = z.object({
  existingClientId: z.union([id, z.literal("")]).optional(),
  clientName: z.string().trim().max(160).optional(),
  clientPhone: phone.optional(),
  clientEmail: z.union([z.string().trim().email("Informe um e-mail válido.").max(254), z.literal("")]).optional(),
  plate: z.string().trim().min(5, "Informe a placa.").max(12),
  vehicleType: z.enum(["carro", "moto", "caminhao"]),
  make: z.string().trim().min(1, "Informe a marca.").max(100),
  model: z.string().trim().min(1, "Informe o modelo e a versão completa usada na cotação.").max(220),
  modelYear: z.union([z.coerce.number().int().positive(), z.literal("").transform(() => undefined)]).optional(),
  fipeValue: z.string().trim().min(1, "Informe o valor FIPE.").max(24),
  fipeCode: z.string().trim().max(30).optional(),
  uf: z.string().trim().length(2, "Selecione a UF."),
  baseId: z.string().min(1, "Selecione a base comercial."),
}).superRefine((data, context) => {
  if (!data.existingClientId && (!data.clientName || !data.clientPhone || !data.clientEmail)) {
    context.addIssue({ code: "custom", path: ["clientName"], message: "Preencha nome, celular e e-mail do cliente." });
  }
  if (!parseBRLToCents(data.fipeValue)) {
    context.addIssue({ code: "custom", path: ["fipeValue"], message: "Informe um valor monetário válido, em reais." });
  }
});

export const quoteSelectionSchema = z.object({
  negotiationId: id,
  planId: z.string().optional().default(""),
  couponPercent: z.union([z.literal(0), z.literal(5), z.literal(10), z.literal(15)]),
  adhesionCents: z.record(z.string(), z.number().int().safe().nonnegative()),
  additionalIds: z.record(z.string(), z.array(z.string().min(1))),
});

export const stageSchema = z.object({
  negotiationId: id,
  stage: z.enum(["novo_lead", "cotacao", "em_negociacao", "venda", "perdida"]),
  lostReason: z.string().trim().max(500).optional(),
});

export function parseBRLToCents(value: string): number | null {
  const normalized = value.trim().replace(/^R\$\s*/i, "").replace(/\s/g, "");
  if (!normalized) return null;
  let decimal: string;
  if (normalized.includes(",")) {
    if (!/^\d{1,3}(\.\d{3})*(,\d{1,2})?$/.test(normalized) && !/^\d+(,\d{1,2})?$/.test(normalized)) return null;
    decimal = normalized.replaceAll(".", "").replace(",", ".");
  } else {
    if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
    decimal = normalized;
  }
  const [whole, fraction = ""] = decimal.split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(cents) && cents >= 0 ? cents : null;
}
