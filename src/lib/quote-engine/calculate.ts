import { composeAdditionals, composeServices } from "./benefits.ts";
import { quoteError } from "./errors.ts";
import { identifyGeography } from "./geography.ts";
import { applyCoupon, percentageOf } from "./money.ts";
import { findPriceBand, getCategoryCeiling } from "./price-band.ts";
import { selectCurrentTable } from "./pricing-table.ts";
import type {
  PriceTable,
  QuoteDataset,
  QuoteInput,
  QuoteResult,
} from "./types.ts";
import { addDays, isValidInput } from "./validation.ts";
import { identifyVehicleCategory } from "./vehicle.ts";

export function calculateQuote(
  input: QuoteInput,
  dataset: QuoteDataset,
): QuoteResult {
  if (!isValidInput(input)) return quoteError("entrada_invalida");

  const geography = identifyGeography(input, dataset);
  if ("status" in geography) return geography;

  const table = selectCurrentTable(geography.regional, input.data, dataset);
  if (!table) return quoteError("sem_tabela_vigente");

  const match = identifyVehicleCategory(input, table.lista_de_veiculos, dataset);
  if (!match) return outsideTable(table, null, "nao_coberto");

  const categoryId = match.category.id;
  const yearMinimum = match.brand?.ano_minimo;
  if (
    yearMinimum !== null &&
    yearMinimum !== undefined &&
    input.ano_modelo !== undefined &&
    input.ano_modelo < yearMinimum
  ) {
    return outsideTable(table, categoryId, "ano_nao_coberto", null, yearMinimum);
  }

  const categoryBands = table.faixas.filter((band) => band.categoria === categoryId);
  if (categoryBands.length === 0) {
    return outsideTable(table, categoryId, "sem_faixa");
  }

  const ceiling = getCategoryCeiling(table, categoryId);
  if (ceiling !== undefined && input.valor_fipe_centavos > ceiling) {
    return outsideTable(table, categoryId, "acima_do_teto", ceiling);
  }

  const band = findPriceBand(table, categoryId, input.valor_fipe_centavos);
  if (!band) return outsideTable(table, categoryId, "sem_faixa", ceiling ?? null);

  const availablePlans = dataset.planos
    .filter(
      (plan) =>
        plan.regionais.includes(geography.regional) &&
        plan.composicao[geography.regional] !== undefined &&
        band.mensalidades[plan.id] !== undefined,
    )
    .sort((a, b) => a.ordem - b.ordem);

  if (availablePlans.length === 0) return quoteError("sem_plano_na_faixa");
  if (input.plano && !availablePlans.some((plan) => plan.id === input.plano)) {
    return quoteError("plano_indisponivel");
  }

  const adhesionOriginal =
    band.adesao_centavos ?? table.adesao_padrao_centavos;
  const coupon = input.cupom_pct ?? 0;
  const calculatedPlans = availablePlans.map((plan) => {
    const additions = composeAdditionals(
      plan,
      geography.regional,
      input.adicionais?.[plan.id] ?? [],
      dataset,
    );
    if (additions.conflict) return null;

    const monthlyOriginal = band.mensalidades[plan.id];
    const monthlyAfterAdditionals = monthlyOriginal + additions.totalCentavos;
    return {
      plano: plan.id,
      nome: plan.nome,
      selecionado: input.plano === plan.id,
      servicos: composeServices(plan.composicao[geography.regional], dataset),
      adicionais: additions.items,
      mensalidade_original_centavos: monthlyOriginal,
      adicionais_centavos: additions.totalCentavos,
      cupom_pct: coupon,
      mensalidade_final_centavos: applyCoupon(monthlyAfterAdditionals, coupon),
      adesao_original_centavos: adhesionOriginal,
      adesao_final_centavos: input.adesoes?.[plan.id] ?? adhesionOriginal,
    };
  });

  if (calculatedPlans.some((plan) => plan === null)) {
    return quoteError("adicionais_conflitantes");
  }

  const plans = calculatedPlans.filter((plan) => plan !== null);
  const selectedPlan = plans.find((plan) => plan.selecionado);
  const participationValue =
    band.participacao.tipo === "fixa"
      ? band.participacao.centavos
      : percentageOf(input.valor_fipe_centavos, band.participacao.bps);

  return {
    status: "ok",
    regional: geography.regional,
    tabela: table.id,
    categoria: categoryId,
    faixa: [band.fipe_de_centavos, band.fipe_ate_centavos],
    participacao: {
      tipo: band.participacao.tipo,
      bps: band.participacao.tipo === "percentual" ? band.participacao.bps : null,
      valor_centavos: participationValue,
    },
    cobra_rastreador: band.cobra_rastreador,
    adesao_original_centavos: adhesionOriginal,
    adesao_final_centavos: selectedPlan?.adesao_final_centavos ?? adhesionOriginal,
    planos: plans,
    valida_ate: addDays(input.data, 7),
  };
}

function outsideTable(
  table: PriceTable,
  category: string | null,
  reason: "nao_coberto" | "ano_nao_coberto" | "sem_faixa" | "acima_do_teto",
  ceiling: number | null = category ? table.teto_centavos[category] ?? null : null,
  yearMinimum: number | null = null,
): QuoteResult {
  return {
    status: "fora_da_tabela",
    regional: table.regional,
    tabela: table.id,
    categoria: category,
    motivo: reason,
    teto_centavos: ceiling,
    cobre_desde: yearMinimum,
  };
}

export { divideHalfUp, percentageOf, applyCoupon } from "./money.ts";
export { normalizeVehicleText, identifyVehicleCategory } from "./vehicle.ts";
export { findPriceBand, getCategoryCeiling } from "./price-band.ts";
export { selectCurrentTable } from "./pricing-table.ts";
export { identifyGeography } from "./geography.ts";
export type * from "./types.ts";

