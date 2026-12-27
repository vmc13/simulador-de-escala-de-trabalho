// Rodar: node --test web/tests/edicoes.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { desfazer, editarCelula, listarEdicoes } from "../src/lib/edicoes.ts";

const vazio = { contratacoes: [], remanejamentos: [], minimos: {}, indisponiveis: [], travados: {} };
const grade = { a: { "2027-01-01": "T", "2027-01-02": "F" }, b: { "2027-01-01": "F" } };

test("desfazer devolve o dia como estava e mantém as outras edições", () => {
  let e = editarCelula(vazio, grade, "a", "2027-01-01", "F");
  e = editarCelula(e.cenario, e.celulas, "b", "2027-01-01", "T");
  e = editarCelula(e.cenario, e.celulas, "b", "2027-01-01", "C");  // editada duas vezes: vale o valor original
  assert.deepEqual(listarEdicoes(e.cenario).map((x) => [x.pid, x.de, x.para]).sort(), [["a", "T", "F"], ["b", "F", "C"]]);
  const uma = desfazer(e.cenario, e.celulas, listarEdicoes(e.cenario).filter((x) => x.pid === "b"));
  assert.deepEqual([uma.celulas.b, uma.celulas.a["2027-01-01"], uma.refazer], [grade.b, "F", false]);
  assert.deepEqual(uma.cenario.travados, { a: { "2027-01-01": "F" } });
  const todas = desfazer(e.cenario, e.celulas, listarEdicoes(e.cenario));
  assert.equal(JSON.stringify(todas.celulas), JSON.stringify(grade));  // mesma ordem: a tela compara assim com a salva
  assert.deepEqual([todas.cenario.travados, todas.cenario.antes], [{}, {}]);
});

test("voltar o dia à mão deixa de ser edição; edição antiga pede para refazer; férias posteriores ficam", () => {
  let e = editarCelula(vazio, grade, "a", "2027-01-01", "F");
  e = editarCelula(e.cenario, e.celulas, "a", "2027-01-01", "T");
  assert.equal(listarEdicoes(e.cenario).length, 0);
  const antiga = { ...vazio, travados: { a: { "2027-01-01": "F" } } };
  assert.equal(desfazer(antiga, grade, listarEdicoes(antiga)).refazer, true);
  const f = editarCelula(vazio, grade, "a", "2027-01-01", "F");
  assert.equal(desfazer(f.cenario, { ...f.celulas, a: { ...f.celulas.a, "2027-01-01": "X" } }, listarEdicoes(f.cenario)).celulas.a["2027-01-01"], "X");
});
