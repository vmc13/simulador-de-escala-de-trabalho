import assert from "node:assert/strict";
import { test } from "node:test";
import { achaPessoa, distintivo, repetidos } from "../src/lib/pessoas.ts";

test("homônimos se distinguem pela matrícula ou pela admissão", () => {
  assert.equal(distintivo("1042"), "matrícula 1042");
  assert.equal(distintivo("ana paula|2024-02-01"), "desde 01/02/2024");
  assert.equal(distintivo("ana paula|"), "");
  assert.equal(distintivo("nova-0-1"), "");
  assert.deepEqual([...repetidos([{ nome: "Ana" }, { nome: "Bia" }, { nome: "Ana" }])], ["Ana"]);
});

test("busca por nome, matrícula, cargo e setor", () => {
  const p = { id: "1042", nome: "José Souza", cargo: "Operador", setor: "Caixa" };
  for (const b of ["jose", "1042", "souza caixa", "operador", ""]) assert.ok(achaPessoa(p, b), b);
  assert.ok(!achaPessoa(p, "jose estoque"));
});
