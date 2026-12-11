import { test } from "node:test";
import assert from "node:assert/strict";
import { calcular, classificar, dependentesComResultado, gerarChave, ordemDeSeeds, type Formato, type Resultado } from "../app/torneio/bracket.ts";

const formatos: Formato[] = ["todas_jogam", "cabecas_de_chave"];

function simular(n: number, sorteio: () => number, formato: Formato) {
  const partidas = gerarChave(n, formato);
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
  for (const formato of formatos) for (let n = 2; n <= 40; n += 1) {
    for (let semente = 1; semente <= 25; semente += 1) {
      const { cls, jogados } = simular(n, gerador(n * 1000 + semente), formato);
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
  for (const formato of formatos) for (let n = 2; n <= 64; n += 1) {
    const partidas = gerarChave(n, formato);
    const numeros = partidas.map((p) => p.numero).filter((x): x is number => x !== null).sort((a, b) => a - b);
    assert.deepEqual(numeros, numeros.map((_, i) => i + 1));
    // jogos possíveis: 2n-2 + final de desempate
    assert.equal(numeros.length, 2 * n - 1, `N=${n}`);
  }
});

test("jogo só aparece pronto depois que as duas duplas estão definidas", () => {
  const partidas = gerarChave(6, "cabecas_de_chave");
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

test("todas jogam: com 9 duplas, 8 jogam a 1ª rodada e só a dupla 1 espera", () => {
  const partidas = gerarChave(9, "todas_jogam");
  const r1 = partidas.filter((p) => p.chave === "vencedores" && p.rodada === 1);
  assert.equal(r1.length, 4);
  const seeds = r1.flatMap((p) => [p.fonte_a, p.fonte_b]).map((f) => (f.tipo === "seed" ? f.seed : 0)).sort((a, b) => a - b);
  assert.deepEqual(seeds, [2, 3, 4, 5, 6, 7, 8, 9]);
  assert.ok(partidas.every((p) => p.numero !== null), "não deve existir jogo de folga");
});

test("todas jogam: nenhuma dupla espera duas rodadas seguidas na chave dos vencedores", () => {
  for (let n = 2; n <= 40; n += 1) {
    const partidas = gerarChave(n, "todas_jogam");
    const usadas = (rodada: number) => new Set(partidas.filter((p) => p.chave === "vencedores" && p.rodada === rodada)
      .flatMap((p) => [p.fonte_a, p.fonte_b]).map((f) => JSON.stringify(f)));
    const rodadas = Math.max(...partidas.filter((p) => p.chave === "vencedores").map((p) => p.rodada));
    for (let r = 1; r < rodadas; r += 1) {
      const proxima = [...usadas(r + 1)].map((f) => JSON.parse(f));
      const esperaram = proxima.filter((f) => f.tipo === "seed" || (f.tipo === "vencedor" && !f.codigo.startsWith(`V${r}-`)));
      assert.ok(esperaram.length <= 1, `N=${n}: ${esperaram.length} duplas esperaram na rodada ${r}`);
    }
  }
});
