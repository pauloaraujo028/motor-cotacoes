import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { describe, it } from "node:test";
import {
  applyCoupon,
  calculateQuote,
  divideHalfUp,
  findPriceBand,
  identifyVehicleCategory,
  percentageOf,
  selectCurrentTable,
} from "../src/lib/quote-engine/calculate.ts";
import { quoteDataset } from "../src/lib/quote-engine/data.ts";
import { quoteDatasetSchema } from "../src/lib/quote-engine/schema.ts";

const require = createRequire(import.meta.url);
const sourceData = require("../dados.json");

function summarize(result) {
  if (result.status === "fora_da_tabela") {
    return {
      status: result.status,
      regional: result.regional,
      tabela: result.tabela,
      categoria: result.categoria,
      motivo: result.motivo,
      teto_centavos: result.teto_centavos,
      cobre_desde: result.cobre_desde,
    };
  }

  if (result.status !== "ok") return result;
  return {
    status: result.status,
    regional: result.regional,
    tabela: result.tabela,
    categoria: result.categoria,
    faixa: result.faixa,
    participacao: result.participacao,
    cobra_rastreador: result.cobra_rastreador,
    adesao_final_centavos: result.adesao_final_centavos,
    planos: result.planos.map((plan) => ({
      plano: plan.plano,
      selecionado: plan.selecionado,
      qtd_servicos: plan.servicos.length,
      adicionais_marcados: plan.adicionais
        .filter((item) => item.marcado)
        .map((item) => item.adicional)
        .sort(),
      mensalidade_original_centavos: plan.mensalidade_original_centavos,
      adicionais_centavos: plan.adicionais_centavos,
      mensalidade_final_centavos: plan.mensalidade_final_centavos,
      adesao_original_centavos: plan.adesao_original_centavos,
      adesao_final_centavos: plan.adesao_final_centavos,
    })),
    valida_ate: result.valida_ate,
  };
}

describe("Casos oficiais do playbook (dados.json)", () => {
  for (const officialCase of sourceData.casos_de_conferencia.casos) {
    it(`${officialCase.id}: ${officialCase.titulo}`, () => {
      const result = calculateQuote(officialCase.entrada, quoteDataset);
      assert.deepEqual(summarize(result), officialCase.esperado);
    });
  }
});

describe("Limites e arredondamento derivados das regras oficiais", () => {
  it("reconhece as duas pontas inclusivas de todas as faixas importadas", () => {
    let checked = 0;
    for (const table of quoteDataset.tabelas) {
      for (const band of table.faixas) {
        assert.equal(
          findPriceBand(table, band.categoria, band.fipe_de_centavos),
          band,
          `${table.id}/${band.categoria} início ${band.fipe_de_centavos}`,
        );
        assert.equal(
          findPriceBand(table, band.categoria, band.fipe_ate_centavos),
          band,
          `${table.id}/${band.categoria} fim ${band.fipe_ate_centavos}`,
        );
        checked += 2;
      }
    }
    assert.equal(checked, 596);
  });

  it("seleciona a tabela nas datas inclusivas de vigência e na troca de 30/09", () => {
    assert.equal(
      selectCurrentTable("sudeste", "2026-09-18", quoteDataset)?.id,
      "sudeste-2026-09-18",
    );
    assert.equal(
      selectCurrentTable("sudeste", "2026-09-29", quoteDataset)?.id,
      "sudeste-2026-09-18",
    );
    assert.equal(
      selectCurrentTable("sudeste", "2026-09-30", quoteDataset)?.id,
      "sudeste-2026-09-30",
    );
  });

  it("arredonda meio centavo para cima em participação e cupom", () => {
    assert.equal(percentageOf(2_580_150, 700), 180_611);
    assert.equal(applyCoupon(26_467, 10), 23_820);
    assert.equal(divideHalfUp(5, 2), 3);
  });
});

describe("Integridade da carga tipada", () => {
  it("mantém as quantidades e relacionamentos de dados fornecidos", () => {
    assert.equal(quoteDataset.regionais.length, 5);
    assert.equal(quoteDataset.bases.length, 8);
    assert.equal(quoteDataset.categorias.length, 6);
    assert.equal(quoteDataset.servicos.length, 26);
    assert.equal(quoteDataset.adicionais.length, 5);
    assert.equal(quoteDataset.planos.length, 3);
    assert.equal(quoteDataset.tabelas.length, 6);
    assert.equal(
      quoteDataset.tabelas.reduce((count, table) => count + table.faixas.length, 0),
      298,
    );
    assert.equal(Object.keys(quoteDataset.listas_de_veiculos).length, 6);
  });

  it("rejeita referências de lista de veículos inexistentes", () => {
    const invalidData = structuredClone(sourceData);
    invalidData.tabelas[0].lista_de_veiculos = "lista-inexistente";
    const parsed = quoteDatasetSchema.safeParse(invalidData);
    assert.equal(parsed.success, false);
    assert.ok(
      parsed.error.issues.some((issue) =>
        issue.path.join(".").endsWith("lista_de_veiculos"),
      ),
    );
  });
});

describe("Correção R6: usar a lista referenciada pela tabela", () => {
  it("cota quando o ID da tabela difere do ID da lista vinculada", () => {
    const officialCase = sourceData.casos_de_conferencia.casos.find(
      (item) => item.id === "P01",
    );
    const artificialDataset = structuredClone(quoteDataset);
    const table = artificialDataset.tabelas.find(
      (item) => item.id === "sudeste-2026-09-30",
    );
    table.id = "tabela-com-id-independente";

    const result = calculateQuote(officialCase.entrada, artificialDataset);
    assert.equal(result.status, "ok");
    assert.equal(result.tabela, "tabela-com-id-independente");
  });
});

function vehicleFixture({ carro, importado, carroDesempate = 4, importadoDesempate = 3 }) {
  const categories = quoteDataset.categorias.map((category) => {
    if (category.id === "carro") return { ...category, desempate: carroDesempate };
    if (category.id === "importado") return { ...category, desempate: importadoDesempate };
    return category;
  });
  return {
    categorias: categories,
    listas_de_veiculos: {
      "lista-artificial": {
        carro: carro ? [{ marca: "Marca Teste", ano_minimo: null, ...carro }] : [],
        importado: importado
          ? [{ marca: "Marca Teste", ano_minimo: null, ...importado }]
          : [],
      },
    },
  };
}

function vehicleInput(modelo) {
  return { tipo: "carro", marca: "Marca Teste", modelo };
}

describe("Correção R8: prioridade e desempate de veículos", () => {
  it("prefere versão exata a uma família mais longa", () => {
    const dataset = vehicleFixture({
      carro: { versoes: ["MODELO EXATO"], familias: ["MODELO"] },
      importado: { versoes: [], familias: ["MODELO EXATO"] },
      importadoDesempate: 1,
    });
    const match = identifyVehicleCategory(vehicleInput("MODELO EXATO"), "lista-artificial", dataset);
    assert.equal(match.category.id, "carro");
  });

  it("desempata versões exatas por categoria, sem considerar comprimento de família", () => {
    const dataset = vehicleFixture({
      carro: { versoes: ["MODELO EXATO LONGO"], familias: ["MODELO EXATO"] },
      importado: { versoes: ["MODELO EXATO LONGO"], familias: ["M"] },
      carroDesempate: 4,
      importadoDesempate: 2,
    });
    const match = identifyVehicleCategory(
      vehicleInput("MODELO EXATO LONGO"),
      "lista-artificial",
      dataset,
    );
    assert.equal(match.category.id, "importado");
  });

  it("prefere a família mais longa antes de aplicar desempate", () => {
    const dataset = vehicleFixture({
      carro: { versoes: [], familias: ["MODELO"] },
      importado: { versoes: [], familias: ["MODELO ESPORTIVO"] },
      carroDesempate: 1,
      importadoDesempate: 4,
    });
    const match = identifyVehicleCategory(
      vehicleInput("MODELO ESPORTIVO 2.0"),
      "lista-artificial",
      dataset,
    );
    assert.equal(match.category.id, "importado");
  });

  it("desempata famílias de mesmo comprimento pela categoria", () => {
    const dataset = vehicleFixture({
      carro: { versoes: [], familias: ["MODELO"] },
      importado: { versoes: [], familias: ["MODELO"] },
      carroDesempate: 4,
      importadoDesempate: 2,
    });
    const match = identifyVehicleCategory(
      vehicleInput("MODELO ESPORTIVO"),
      "lista-artificial",
      dataset,
    );
    assert.equal(match.category.id, "importado");
  });
});

function conflictDataset(conflictOwner) {
  const dataset = structuredClone(quoteDataset);
  const firstId = "carro_reserva_mais_15_dias";
  const secondId = "vidros_75";
  dataset.adicionais.find((item) => item.id === conflictOwner).conflita_com = [
    conflictOwner === firstId ? secondId : firstId,
  ];
  return dataset;
}

describe("Correção R21: conflito entre adicionais", () => {
  const officialCase = sourceData.casos_de_conferencia.casos.find(
    (item) => item.id === "P07",
  );
  const firstId = "carro_reserva_mais_15_dias";
  const secondId = "vidros_75";

  it("rejeita ambos quando o conflito está declarado em um dos adicionais", () => {
    const input = structuredClone(officialCase.entrada);
    input.adicionais.essencial = [firstId, secondId];
    const result = calculateQuote(input, conflictDataset(firstId));
    assert.deepEqual(result, {
      status: "erro",
      codigo: "adicionais_conflitantes",
      mensagem: "Os adicionais selecionados são conflitantes.",
    });
  });

  it("aceita somente um dos adicionais", () => {
    const input = structuredClone(officialCase.entrada);
    input.adicionais.essencial = [firstId];
    const result = calculateQuote(input, conflictDataset(firstId));
    assert.equal(result.status, "ok");
  });

  it("rejeita o par também quando a relação está declarada no outro sentido", () => {
    const input = structuredClone(officialCase.entrada);
    input.adicionais.essencial = [secondId, firstId];
    const result = calculateQuote(input, conflictDataset(secondId));
    assert.equal(result.status, "erro");
    assert.equal(result.codigo, "adicionais_conflitantes");
  });
});
