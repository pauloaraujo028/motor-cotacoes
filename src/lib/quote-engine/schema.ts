import { z } from "zod";

const nonNegativeInteger = z.number().int().safe().nonnegative();
const nonEmptyString = z.string().min(1);

const regionSchema = z
  .object({ id: nonEmptyString, nome: nonEmptyString, ufs: z.array(nonEmptyString) })
  .passthrough();

const baseSchema = z
  .object({
    id: nonEmptyString,
    nome: nonEmptyString,
    publico: z.enum(["interno", "externo"]),
    regionais: z.array(nonEmptyString),
  })
  .passthrough();

const categorySchema = z
  .object({
    id: nonEmptyString,
    nome: nonEmptyString,
    tipo_veiculo: z.enum(["carro", "moto", "caminhao"]),
    desempate: z.number().int(),
  })
  .passthrough();

const serviceSchema = z
  .object({
    id: nonEmptyString,
    nome: nonEmptyString,
    tipo: z.enum(["assistencia", "beneficio"]),
  })
  .passthrough();

const additionalSchema = z
  .object({
    id: nonEmptyString,
    nome: nonEmptyString,
    preco_centavos: nonNegativeInteger,
    conflita_com: z.array(nonEmptyString),
  })
  .passthrough();

const compositionSchema = z
  .object({
    servicos: z.array(
      z.object({ servico: nonEmptyString, detalhe: z.string().optional() }).passthrough(),
    ),
    adicionais: z.array(
      z
        .object({ adicional: nonEmptyString, preco_centavos: nonNegativeInteger })
        .passthrough(),
    ),
  })
  .passthrough();

const planSchema = z
  .object({
    id: nonEmptyString,
    nome: nonEmptyString,
    descricao: z.string(),
    tipo_veiculo: z.enum(["carro", "moto", "caminhao"]),
    ordem: z.number().int(),
    regionais: z.array(nonEmptyString),
    composicao: z.record(z.string(), compositionSchema),
  })
  .passthrough();

const participationSchema = z.discriminatedUnion("tipo", [
  z.object({ tipo: z.literal("fixa"), centavos: nonNegativeInteger }).passthrough(),
  z.object({ tipo: z.literal("percentual"), bps: nonNegativeInteger }).passthrough(),
]);

const bandSchema = z
  .object({
    categoria: nonEmptyString,
    fipe_de_centavos: nonNegativeInteger,
    fipe_ate_centavos: nonNegativeInteger,
    adesao_centavos: nonNegativeInteger.nullable(),
    participacao: participationSchema,
    cobra_rastreador: z.boolean(),
    mensalidades: z.record(z.string(), nonNegativeInteger),
  })
  .passthrough()
  .refine((band) => band.fipe_de_centavos <= band.fipe_ate_centavos, {
    message: "O início da faixa FIPE deve ser menor ou igual ao final.",
    path: ["fipe_de_centavos"],
  });

const priceTableSchema = z
  .object({
    id: nonEmptyString,
    regional: nonEmptyString,
    nome: nonEmptyString,
    vigente_de: z.iso.date(),
    vigente_ate: z.iso.date().nullable(),
    adesao_padrao_centavos: nonNegativeInteger,
    lista_de_veiculos: nonEmptyString,
    teto_centavos: z.record(z.string(), nonNegativeInteger),
    faixas: z.array(bandSchema),
  })
  .passthrough();

const vehicleBrandSchema = z
  .object({
    marca: nonEmptyString,
    ano_minimo: z.number().int().positive().nullable(),
    familias: z.array(nonEmptyString),
    versoes: z.array(nonEmptyString),
  })
  .passthrough();

const vehicleListSchema = z.record(
  z.string(),
  z.array(vehicleBrandSchema),
);

export const quoteDatasetSchema = z
  .object({
    versao: nonEmptyString,
    moeda: nonEmptyString,
    notas: z.array(z.string()),
    regionais: z.array(regionSchema),
    bases: z.array(baseSchema),
    categorias: z.array(categorySchema),
    servicos: z.array(serviceSchema),
    adicionais: z.array(additionalSchema),
    planos: z.array(planSchema),
    tabelas: z.array(priceTableSchema),
    listas_de_veiculos: z.record(z.string(), vehicleListSchema),
  })
  .passthrough()
  .superRefine((dataset, context) => {
    const regionIds = new Set(dataset.regionais.map((item) => item.id));
    const categoryIds = new Set(dataset.categorias.map((item) => item.id));
    const serviceIds = new Set(dataset.servicos.map((item) => item.id));
    const additionalIds = new Set(dataset.adicionais.map((item) => item.id));
    const planIds = new Set(dataset.planos.map((item) => item.id));
    const listIds = new Set(Object.keys(dataset.listas_de_veiculos));

    checkUnique(dataset.regionais, "id", "regionais", context);
    checkUnique(dataset.bases, "id", "bases", context);
    checkUnique(dataset.categorias, "id", "categorias", context);
    checkUnique(dataset.servicos, "id", "servicos", context);
    checkUnique(dataset.adicionais, "id", "adicionais", context);
    checkUnique(dataset.planos, "id", "planos", context);
    checkUnique(dataset.tabelas, "id", "tabelas", context);

    const ufs = new Set<string>();
    for (const [regionIndex, region] of dataset.regionais.entries()) {
      for (const [ufIndex, uf] of region.ufs.entries()) {
        const key = uf.toUpperCase();
        if (ufs.has(key)) {
          context.addIssue({
            code: "custom",
            path: ["regionais", regionIndex, "ufs", ufIndex],
            message: `A UF ${uf} está associada a mais de uma regional.`,
          });
        }
        ufs.add(key);
      }
    }

    for (const [baseIndex, base] of dataset.bases.entries()) {
      base.regionais.forEach((regionalId, index) => {
        if (!regionIds.has(regionalId)) {
          referenceIssue(context, ["bases", baseIndex, "regionais", index], `Regional inexistente: ${regionalId}.`);
        }
      });
    }

    for (const [planIndex, plan] of dataset.planos.entries()) {
      plan.regionais.forEach((regionalId, index) => {
        if (!regionIds.has(regionalId)) {
          referenceIssue(context, ["planos", planIndex, "regionais", index], `Regional inexistente: ${regionalId}.`);
        }
      });
      for (const [regionalId, composition] of Object.entries(plan.composicao)) {
        if (!regionIds.has(regionalId) || !plan.regionais.includes(regionalId)) {
          referenceIssue(context, ["planos", planIndex, "composicao", regionalId], `Composição regional inválida: ${regionalId}.`);
        }
        composition.servicos.forEach((item, index) => {
          if (!serviceIds.has(item.servico)) {
            referenceIssue(context, ["planos", planIndex, "composicao", regionalId, "servicos", index, "servico"], `Serviço inexistente: ${item.servico}.`);
          }
        });
        composition.adicionais.forEach((item, index) => {
          if (!additionalIds.has(item.adicional)) {
            referenceIssue(context, ["planos", planIndex, "composicao", regionalId, "adicionais", index, "adicional"], `Adicional inexistente: ${item.adicional}.`);
          }
        });
      }
    }

    for (const [additionalIndex, additional] of dataset.adicionais.entries()) {
      additional.conflita_com.forEach((otherId, index) => {
        if (!additionalIds.has(otherId) || otherId === additional.id) {
          referenceIssue(context, ["adicionais", additionalIndex, "conflita_com", index], `Referência de conflito inválida: ${otherId}.`);
        }
      });
    }

    for (const [tableIndex, table] of dataset.tabelas.entries()) {
      if (!regionIds.has(table.regional)) {
        referenceIssue(context, ["tabelas", tableIndex, "regional"], `Regional inexistente: ${table.regional}.`);
      }
      if (!listIds.has(table.lista_de_veiculos)) {
        referenceIssue(context, ["tabelas", tableIndex, "lista_de_veiculos"], `Lista de veículos inexistente: ${table.lista_de_veiculos}.`);
      }
      if (table.vigente_ate && table.vigente_ate < table.vigente_de) {
        referenceIssue(context, ["tabelas", tableIndex, "vigente_ate"], "Fim da vigência anterior ao início.");
      }
      table.faixas.forEach((band, bandIndex) => {
        if (!categoryIds.has(band.categoria)) {
          referenceIssue(context, ["tabelas", tableIndex, "faixas", bandIndex, "categoria"], `Categoria inexistente: ${band.categoria}.`);
        }
        for (const planId of Object.keys(band.mensalidades)) {
          if (!planIds.has(planId)) {
            referenceIssue(context, ["tabelas", tableIndex, "faixas", bandIndex, "mensalidades", planId], `Plano inexistente: ${planId}.`);
          }
        }
      });
    }

    for (const [listId, vehicleList] of Object.entries(dataset.listas_de_veiculos)) {
      for (const [categoryId, brands] of Object.entries(vehicleList)) {
        if (!categoryIds.has(categoryId)) {
          referenceIssue(context, ["listas_de_veiculos", listId, categoryId], `Categoria inexistente: ${categoryId}.`);
        }
        checkUnique(brands, "marca", `listas_de_veiculos.${listId}.${categoryId}`, context);
      }
    }
  });

function checkUnique<T extends { id: string }>(
  records: T[],
  key: "id",
  path: string,
  context: z.RefinementCtx,
): void;
function checkUnique<T extends { marca: string }>(
  records: T[],
  key: "marca",
  path: string,
  context: z.RefinementCtx,
): void;
function checkUnique<T extends Record<string, string>>(
  records: T[],
  key: string,
  path: string,
  context: z.RefinementCtx,
): void {
  const seen = new Set<string>();
  records.forEach((record, index) => {
    const value = record[key];
    if (seen.has(value)) {
      context.addIssue({
        code: "custom",
        path: [path, index, key],
        message: `Valor duplicado: ${value}.`,
      });
    }
    seen.add(value);
  });
}

function referenceIssue(
  context: z.RefinementCtx,
  path: (string | number)[],
  message: string,
): void {
  context.addIssue({ code: "custom", path, message });
}
