// Rodar: node --test web/tests/rascunho.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { itensReplicaveis, replicar } from "../src/lib/rascunho.ts";

const vazio = { contratacoes: [], remanejamentos: [], minimos: {}, indisponiveis: [], travados: {} };
const norte = [{ id: "1", setor: "Cozinha" }, { id: "2", setor: "Cozinha" }, { id: "3", setor: "Salão" }, { id: "4", setor: "Salão" }];
const sul = [{ id: "8", setor: "Cozinha" }, { id: "9", setor: "Salão" }];
const origem = { ...vazio, jornada_40: true, minimos: { Cozinha: 5 }, contratacoes: [{ setor: "Cozinha", quantidade: 1, sexo: "F" }],
  travados: { 1: { "2027-01-03": "F" } }, remanejamentos: [{ colaborador: "1" }],
  escala_12x36: { pessoas: ["1", "2", "nova-0-0", "3"], entrada: "11:30", intervalo_min: 60 } };

test("leva os itens escolhidos e mantém o que era do destino", () => {
  const itens = itensReplicaveis(origem, norte);
  assert.deepEqual(itens, ["jornada", "contratacoes", "minimos", "escala_12x36"]);
  const atual = { ...vazio, minimos: { Salão: 2 }, contratacoes: [{ setor: "Salão", quantidade: 1 }], travados: { 9: { "2027-01-04": "F" }, "nova-0-0": { "2027-01-04": "F" } } };
  const r = replicar(origem, itens, norte, atual, sul, () => true);
  assert.deepEqual(r.minimos, { Salão: 2, Cozinha: 5 });
  assert.deepEqual(r.escala_12x36.pessoas, ["8", "nova-0-0"]);  // Salão estava só em parte no 12x36
  assert.deepEqual(r.travados, { 9: { "2027-01-04": "F" } });
  assert.deepEqual(r.remanejamentos, []);
});

test("só os itens marcados e só departamentos que existem no destino", () => {
  const r = replicar(origem, ["minimos", "contratacoes"], norte, vazio, [], () => false);
  assert.deepEqual(r, vazio);
  assert.deepEqual(itensReplicaveis(vazio, norte), []);
});

test("contratação fora do 12x36 não impede replicar o departamento e fica no 5x2 no destino", () => {
  const o = { ...origem, escala_12x36: { ...origem.escala_12x36, pessoas: ["1", "2"] } };
  assert.ok(itensReplicaveis(o, norte).includes("escala_12x36"));
  assert.deepEqual(replicar(o, ["contratacoes", "escala_12x36"], norte, vazio, sul, () => true).escala_12x36.pessoas, ["8"]);
});
