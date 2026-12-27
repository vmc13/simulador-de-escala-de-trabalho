import assert from "node:assert/strict";
import test from "node:test";
import { achaUnidade, resumoNomes } from "../src/lib/unidades.ts";

test("busca de unidade", () => {
  const u = { nome: "São José", codigo: "014", razao_social: "Empresa Teste Ltda", cnpj: "11.222.333/0001-81", cidade: "Campinas/SP" };
  for (const t of ["", "sao jose", "014", "teste campinas", "11222333", "11.222.333/0001", "222.333"]) assert.ok(achaUnidade(u, t), t);
  for (const t of ["santos", "sao santos", "99222333"]) assert.ok(!achaUnidade(u, t), t);
  assert.ok(achaUnidade({ nome: "Norte", codigo: null, cnpj: null }, "norte"));
});

test("resumo de nomes", () => {
  assert.equal(resumoNomes(["A", "B", "C"]), "A, B, C");
  assert.equal(resumoNomes(["A", "B", "C", "D"]), "A, B e mais 2");
});
