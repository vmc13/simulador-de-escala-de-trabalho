// Rodar: node --test web/tests/erros.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { mensagemDeErro } from "../src/lib/api.ts";

test("toda falha vira uma frase em português, sem código HTTP nem termo técnico", () => {
  assert.equal(mensagemDeErro(400, { detail: "Data inválida: ontem." }), "Data inválida: ontem.");
  assert.match(mensagemDeErro(404, { detail: "Not Found" }), /reiniciar a API/);
  assert.match(mensagemDeErro(500, null), /não respondeu/);       // API desligada: quem responde é o Next, sem JSON
  assert.match(mensagemDeErro(422, { detail: [{ loc: ["body"] }] }), /não aceitou/);
  assert.match(mensagemDeErro(413, null), /grande demais/);
});
