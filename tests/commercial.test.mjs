import test from "node:test";
import assert from "node:assert/strict";
import { negotiationFormSchema, parseBRLToCents, quoteSelectionSchema, stageSchema } from "../src/lib/commercial/schemas.ts";

test("converte FIPE em centavos inteiros sem ponto flutuante", () => {
  assert.equal(parseBRLToCents("85.500,00"), 8_550_000);
  assert.equal(parseBRLToCents("R$ 1.234,56"), 123_456);
  assert.equal(parseBRLToCents("0,05"), 5);
  assert.equal(parseBRLToCents("85000.25"), 8_500_025);
  assert.equal(parseBRLToCents("85,505"), null);
  assert.equal(parseBRLToCents("valor"), null);
});

test("valida entrada manual de cliente, veículo e FIPE", () => {
  const valid = negotiationFormSchema.safeParse({
    existingClientId: "", clientName: "Pessoa Teste", clientPhone: "11999998888", clientEmail: "teste@example.com",
    plate: "ABC1D23", vehicleType: "carro", make: "Honda", model: "Civic EXL 2.0",
    modelYear: "2022", fipeValue: "125.000,50", fipeCode: "", uf: "SP", baseId: "base-sp",
  });
  assert.equal(valid.success, true);
  const invalid = negotiationFormSchema.safeParse({
    existingClientId: "", clientName: "Pessoa Teste", clientPhone: "11999998888", clientEmail: "teste@example.com",
    plate: "ABC1D23", vehicleType: "carro", make: "Honda", model: "Civic", modelYear: "", fipeValue: "abc", uf: "SP", baseId: "base-sp",
  });
  assert.equal(invalid.success, false);
});

test("limita cupom e valida a estrutura de personalização e etapas", () => {
  assert.equal(quoteSelectionSchema.safeParse({
    negotiationId: "00000000-0000-4000-8000-000000000001", planId: "", couponPercent: 12,
    adhesionCents: {}, additionalIds: {},
  }).success, false);
  assert.equal(quoteSelectionSchema.safeParse({
    negotiationId: "00000000-0000-4000-8000-000000000001", planId: "", couponPercent: 10,
    adhesionCents: {}, additionalIds: {},
  }).success, true);
  assert.equal(stageSchema.safeParse({ negotiationId: "00000000-0000-4000-8000-000000000001", stage: "venda" }).success, true);
});
