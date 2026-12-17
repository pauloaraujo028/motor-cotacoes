import type {
  AdditionalDefinition,
  Plan,
  PlanComposition,
  QuotedAdditional,
  QuotedService,
  QuoteDataset,
} from "./types.ts";

export function composeServices(
  composition: PlanComposition,
  dataset: QuoteDataset,
): QuotedService[] {
  return composition.servicos.map((item) => {
    const name = dataset.servicos.find((service) => service.id === item.servico)?.nome ?? item.servico;
    return {
      servico: item.servico,
      nome: name,
      ...(item.detalhe ? { detalhe: item.detalhe } : {}),
      texto: item.detalhe ? `${name} — ${item.detalhe}` : name,
    };
  });
}

export function composeAdditionals(
  plan: Plan,
  regional: string,
  selectedIds: string[],
  dataset: QuoteDataset,
): { items: QuotedAdditional[]; totalCentavos: number; conflict: boolean } {
  const composition = plan.composicao[regional];
  const offered = composition?.adicionais ?? [];
  const selected = new Set(selectedIds);
  const items = offered.map((offeredItem) => {
    const definition = dataset.adicionais.find(
      (additional) => additional.id === offeredItem.adicional,
    );
    return {
      adicional: offeredItem.adicional,
      nome: definition?.nome ?? offeredItem.adicional,
      preco_centavos: offeredItem.preco_centavos,
      marcado: selected.has(offeredItem.adicional),
    };
  });

  const marked = items.filter((item) => item.marcado);
  const conflicts = marked.some((item, index) =>
    marked.slice(index + 1).some((other) =>
      conflictsWith(item.adicional, other.adicional, dataset.adicionais),
    ),
  );

  return {
    items,
    totalCentavos: marked.reduce((sum, item) => sum + item.preco_centavos, 0),
    conflict: conflicts,
  };
}

function conflictsWith(
  firstId: string,
  secondId: string,
  definitions: AdditionalDefinition[],
): boolean {
  const first = definitions.find((item) => item.id === firstId);
  const second = definitions.find((item) => item.id === secondId);
  return Boolean(
    first?.conflita_com.includes(secondId) || second?.conflita_com.includes(firstId),
  );
}
