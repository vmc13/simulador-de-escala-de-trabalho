// Rodar: node --test web/tests/turno.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { avisoDomingo } from "../src/lib/turno.ts";

const ciclo = (tipo) => avisoDomingo({ tipo, variavel: false });
test("avisa quando o tipo de escala não garante o domingo de folga", () => {
  for (const [tipo, n] of [["5x3", 5], ["4x2", 4], ["4x4", 4], ["2x2", 2]]) assert.match(ciclo(tipo), new RegExp(`Chega a ${n} domingos`), tipo);
  for (const tipo of ["12x36", "24x48", "24x72"]) assert.equal(ciclo(tipo), "", tipo);
  assert.match(ciclo("10x4"), /todo domingo/);  // volta de 14 dias: há quem nunca folgue no domingo
  assert.equal(ciclo("7x7"), "");
  assert.equal(avisoDomingo({ tipo: "", variavel: true }), "");
  assert.match(avisoDomingo({ tipo: "", variavel: false, dias: { 5: [], 6: [] } }), /todo domingo/);
  assert.equal(avisoDomingo({ tipo: "", variavel: false, dias: { 0: [] } }), "");
});
