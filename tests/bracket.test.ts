import { test } from "node:test";
import assert from "node:assert/strict";
import { calcular, classificar, dependentesComResultado, gerarChave, ordemDeSeeds, type Resultado } from "../app/torneio/bracket.ts";

function simular(n: number, sorteio: () => number) {
  const partidas = gerarChave(n);
  const duplas = Array.from({ length: n }, (_, i) => `d${i + 1}`);
  const resultados: Record<string, Resultado> = {};
  let jogados = 0;
  for (let passo = 0; passo < 500; passo += 1) {
    const calc = calcular(partidas, resultados, duplas);
    const cls = classificar(calc, duplas);
    if (cls.encerrado) return { partidas, calc, cls, jogados };
    const prontas = [...calc.values()].filter((p) => p.estado === "pronta");
    assert.ok(prontas.length > 0, `N=${n}: torneio travou sem jogos prontos`);
    const jogo = prontas[Math.floor(sorteio() * prontas.length)];
    assert.ok(jogo.numero, `N=${n}: jogo ${jogo.codigo} pronto sem número`);
    const lado = sorteio() < 0.5 ? jogo.a : jogo.b;
    assert.equal(lado.tipo, "dupla");
    resultados[jogo.codigo] = { vencedor_id: lado.tipo === "dupla" ? lado.id : null, placar_a: 18, placar_b: 15 };
    jogados += 1;
  }
  throw new Error(`N=${n}: não terminou`);
}

function gerador(semente: number) {
  let s = semente;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}

test("ordem de seeds padrão", () => {
  assert.deepEqual(ordemDeSeeds(4), [1, 4, 2, 3]);
  assert.deepEqual(ordemDeSeeds(8), [1, 8, 4, 5, 2, 7, 3, 6]);
});

test("toda dupla só sai com 2 derrotas e o campeonato sempre termina", () => {
  for (let n = 2; n <= 40; n += 1) {
    for (let semente = 1; semente <= 25; semente += 1) {
      const { cls, jogados } = simular(n, gerador(n * 1000 + semente));
      for (const [id, derrotas] of cls.derrotas) {
        if (id === cls.campea) assert.ok(derrotas <= 1, `N=${n}: campeã com ${derrotas} derrotas`);
        else assert.equal(derrotas, 2, `N=${n}: ${id} terminou com ${derrotas} derrotas`);
      }
      assert.ok(jogados === 2 * n - 2 || jogados === 2 * n - 1, `N=${n}: ${jogados} jogos`);
      assert.ok(cls.vice && cls.vice !== cls.campea);
      if (n >= 3) assert.ok(cls.terceira && cls.terceira !== cls.vice && cls.terceira !== cls.campea);
    }
  }
});

test("folgas: nenhum jogo de 1ª rodada tem duas folgas e números são sequenciais", () => {
  for (let n = 2; n <= 64; n += 1) {
    const partidas = gerarChave(n);
    const numeros = partidas.map((p) => p.numero).filter((x): x is number => x !== null).sort((a, b) => a - b);
    assert.deepEqual(numeros, numeros.map((_, i) => i + 1));
    // jogos possíveis: 2n-2 + final de desempate
    assert.equal(numeros.length, 2 * n - 1, `N=${n}`);
  }
});

test("jogo só aparece pronto depois que as duas duplas estão definidas", () => {
  const partidas = gerarChave(6);
  const duplas = ["a", "b", "c", "d", "e", "f"];
  const calc = calcular(partidas, {}, duplas);
  const prontas = [...calc.values()].filter((p) => p.estado === "pronta").map((p) => p.numero);
  assert.deepEqual(prontas.sort(), [1, 2]);
});

test("final de desempate só acontece se a dupla dos perdedores vencer", () => {
  const partidas = gerarChave(2);
  const duplas = ["a", "b"];
  let calc = calcular(partidas, { "V1-1": { vencedor_id: "a" }, F1: { vencedor_id: "a" } }, duplas);
  assert.equal(calc.get("F2")!.estado, "nao_necessaria");
  assert.equal(classificar(calc, duplas).campea, "a");
  calc = calcular(partidas, { "V1-1": { vencedor_id: "a" }, F1: { vencedor_id: "b" } }, duplas);
  assert.equal(calc.get("F2")!.estado, "pronta");
  assert.equal(classificar(calc, duplas).campea, null);
});

test("não deixa desfazer jogo cujo resultado já foi usado", () => {
  const partidas = gerarChave(4);
  const duplas = ["a", "b", "c", "d"];
  const resultados = { "V1-1": { vencedor_id: "a" }, "V1-2": { vencedor_id: "b" }, "V2-1": { vencedor_id: "a" } };
  const calc = calcular(partidas, resultados, duplas);
  assert.equal(dependentesComResultado("V1-1", calc).length, 1);
  assert.equal(dependentesComResultado("V2-1", calc).length, 0);
});
