import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { before, test } from "node:test";
import { createClient } from "@supabase/supabase-js";
import { calculateQuote } from "../src/lib/quote-engine/calculate.ts";
import { loadQuoteDataset } from "../src/lib/supabase/quote-dataset.server.ts";
import { quoteDatasetSchema } from "../src/lib/quote-engine/schema.ts";
import { describeDatasetDifferences } from "../scripts/quote-dataset-diff.mjs";

const require = createRequire(import.meta.url);
const officialData = require("../dados.json");
const DATASET_KEYS = [
  "versao", "moeda", "notas", "regionais", "bases", "categorias", "servicos",
  "adicionais", "planos", "tabelas", "listas_de_veiculos",
];
let dataset;

before(async () => {
  try {
    process.loadEnvFile(".env.local");
  } catch {
    // Environment variables may already be set by CI.
  }
  dataset = await loadQuoteDataset();
});

function resultSummary(result) {
  if (result.status === "fora_da_tabela") {
    return {
      status: result.status, regional: result.regional, tabela: result.tabela,
      categoria: result.categoria, motivo: result.motivo,
      teto_centavos: result.teto_centavos, cobre_desde: result.cobre_desde,
    };
  }
  if (result.status !== "ok") return result;
  return {
    status: result.status, regional: result.regional, tabela: result.tabela,
    categoria: result.categoria, faixa: result.faixa, participacao: result.participacao,
    cobra_rastreador: result.cobra_rastreador,
    adesao_final_centavos: result.adesao_final_centavos,
    planos: result.planos.map((plan) => ({
      plano: plan.plano, selecionado: plan.selecionado, qtd_servicos: plan.servicos.length,
      adicionais_marcados: plan.adicionais.filter((item) => item.marcado)
        .map((item) => item.adicional).sort(),
      mensalidade_original_centavos: plan.mensalidade_original_centavos,
      adicionais_centavos: plan.adicionais_centavos,
      mensalidade_final_centavos: plan.mensalidade_final_centavos,
      adesao_original_centavos: plan.adesao_original_centavos,
      adesao_final_centavos: plan.adesao_final_centavos,
    })),
    valida_ate: result.valida_ate,
  };
}

function withMonthlyPriceChanged(client, target) {
  return new Proxy(client, {
    get(databaseClient, property) {
      if (property !== "from") return Reflect.get(databaseClient, property, databaseClient);
      return (table) => {
        let builder = databaseClient.from(table);
        return {
          select(...args) { builder = builder.select(...args); return this; },
          order(...args) { builder = builder.order(...args); return this; },
          range(...args) { builder = builder.range(...args); return this; },
          then(resolve, reject) {
            return builder.then((response) => {
              if (table !== "price_band_plan_prices" || !Array.isArray(response.data)) return resolve(response);
              const data = response.data.map((row) => (
                String(row.price_band_id) === target.bandId && row.plan_id === target.planId
                  ? { ...row, monthly_cents: Number(row.monthly_cents) + 1 }
                  : row
              ));
              return resolve({ ...response, data });
            }, reject);
          },
        };
      };
    },
  });
}

test("QuoteDataset do Supabase equivale semanticamente ao oficial", async () => {
  const parsed = quoteDatasetSchema.safeParse(dataset);
  assert.equal(parsed.success, true, parsed.success ? "" : parsed.error.message);

  const officialParsed = quoteDatasetSchema.parse(officialData);
  const official = Object.fromEntries(DATASET_KEYS.map((key) => [key, officialParsed[key]]));
  // The authorized admin E2E leaves one clearly marked, future-dated table and
  // immutable quote as a historical example. Validate it separately below;
  // compare every other record strictly against the official import.
  const demonstrationTables = dataset.tabelas.filter((table) => table.id.startsWith("demo_admin_"));
  assert.ok(demonstrationTables.length <= 1, "no more than the single authorized admin fixture may exist");
  if (demonstrationTables.length === 1) {
    const demo = demonstrationTables[0];
    assert.match(demo.nome, /^DEMONSTRAÇÃO PANCORE /);
    assert.equal(demo.vigente_de, "2200-01-01");
    const caseP01 = officialData.casos_de_conferencia.casos.find((item) => item.id === "P01");
    const selectedId = caseP01.esperado.planos.find((plan) => plan.selecionado).plano;
    const source = official.tabelas.find((table) => table.id === caseP01.esperado.tabela);
    assert.ok(source, "tabela fonte oficial do fixture existe");
    const expectedDemo = structuredClone(source);
    expectedDemo.id = demo.id;
    expectedDemo.nome = demo.nome;
    expectedDemo.vigente_de = "2200-01-01";
    expectedDemo.vigente_ate = null;
    const changedBand = expectedDemo.faixas.find((band) => band.categoria === caseP01.esperado.categoria
      && band.fipe_de_centavos <= caseP01.entrada.valor_fipe_centavos
      && band.fipe_ate_centavos >= caseP01.entrada.valor_fipe_centavos);
    assert.ok(changedBand, "faixa P01 existe na tabela de demonstração");
    changedBand.mensalidades[selectedId] += 1;
    assert.deepEqual(demo, expectedDemo, "fixture deve preservar a tabela fonte e conter somente a mudança aprovada de um centavo");
  }
  const officialComparable = { ...dataset, tabelas: dataset.tabelas.filter((table) => !table.id.startsWith("demo_admin_")) };
  const differences = describeDatasetDifferences(officialComparable, official);
  assert.equal(differences.length, 0, `Divergências dataset Supabase/oficial:\n${differences.join("\n")}`);

});

for (const officialCase of officialData.casos_de_conferencia.casos) {
  test(`${officialCase.id}: cálculo Supabase confere com o resultado oficial`, () => {
    assert.deepEqual(
      resultSummary(calculateQuote(officialCase.entrada, dataset)),
      officialCase.esperado,
      `${officialCase.id} divergiu do resultado oficial`,
    );
  });
}

test("contagens reconstruídas cobrem todos os registros oficiais, inclusive as listas longas", async () => {
  const official = quoteDatasetSchema.parse(officialData);
  const comparedTables = dataset.tabelas.filter((table) => !table.id.startsWith("demo_admin_"));
  assert.equal(dataset.regionais.length, official.regionais.length);
  assert.equal(dataset.bases.length, official.bases.length);
  assert.equal(dataset.categorias.length, official.categorias.length);
  assert.equal(dataset.servicos.length, official.servicos.length);
  assert.equal(dataset.adicionais.length, official.adicionais.length);
  assert.equal(dataset.planos.length, official.planos.length);
  assert.equal(comparedTables.length, official.tabelas.length);
  assert.equal(Object.keys(dataset.listas_de_veiculos).length, Object.keys(official.listas_de_veiculos).length);
  assert.equal(Object.values(dataset.listas_de_veiculos).flatMap((list) => Object.values(list).flat()).length,
    Object.values(official.listas_de_veiculos).flatMap((list) => Object.values(list).flat()).length);
  assert.equal(comparedTables.reduce((sum, table) => sum + table.faixas.length, 0),
    official.tabelas.reduce((sum, table) => sum + table.faixas.length, 0));
});

test("uma leitura nova reflete uma mudança controlada de mensalidade sem gravar no banco", async () => {
  const officialCase = officialData.casos_de_conferencia.casos.find((item) => item.id === "P01");
  const originalResult = calculateQuote(officialCase.entrada, dataset);
  assert.equal(originalResult.status, "ok");
  const selected = originalResult.planos.find((plan) => plan.selecionado);
  assert.ok(selected);

  const table = dataset.tabelas.find((item) => item.id === originalResult.tabela);
  const band = table.faixas.find((item) => item.categoria === originalResult.categoria
    && item.fipe_de_centavos === originalResult.faixa[0]);
  assert.ok(table && band);

  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  assert.ok(url && key, "A integração exige somente no servidor as variáveis do Supabase");
  const client = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: dbBand, error } = await client.from("price_bands")
    .select("id")
    .eq("price_table_id", table.id)
    .eq("category_id", band.categoria)
    .eq("fipe_from_cents", band.fipe_de_centavos)
    .single();
  assert.ifError(error);
  const changedDataset = await loadQuoteDataset(withMonthlyPriceChanged(client, {
    bandId: String(dbBand.id), planId: selected.plano,
  }));
  const changedResult = calculateQuote(officialCase.entrada, changedDataset);
  assert.equal(changedResult.status, "ok");
  assert.equal(
    changedResult.planos.find((plan) => plan.selecionado).mensalidade_final_centavos,
    selected.mensalidade_final_centavos + 1,
  );
});
