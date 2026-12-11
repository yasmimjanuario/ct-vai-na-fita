import { test } from "node:test";
import assert from "node:assert/strict";
import { opcoesDeCabecas, calcular, classificar, dependentesComResultado, gerarChave, ordemDeSeeds, type Fonte, type Formato, type Resultado } from "../app/torneio/bracket.ts";

const formatos: Formato[] = ["todas_jogam", "cabecas_de_chave"];

function simular(n: number, sorteio: () => number, formato: Formato, final: "com_desempate" | "jogo_unico" = "com_desempate", cabecas = 0) {
  const partidas = gerarChave(n, formato, final, cabecas).filter((p) => p.codigo !== "T3");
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
    const partidas = gerarChave(n, formato, "com_desempate").filter((p) => p.codigo !== "T3");
    const numeros = partidas.map((p) => p.numero).filter((x): x is number => x !== null).sort((a, b) => a - b);
    assert.deepEqual(numeros, numeros.map((_, i) => i + 1));
    // jogos possíveis: 2n-2 + final de desempate
    assert.equal(numeros.length, 2 * n - 1, `N=${n}`);
  }
});

test("jogo só aparece pronto depois que as duas duplas estão definidas", () => {
  const partidas = gerarChave(6, "cabecas_de_chave").filter((p) => p.codigo !== "T3");
  const duplas = ["a", "b", "c", "d", "e", "f"];
  const calc = calcular(partidas, {}, duplas);
  const prontas = [...calc.values()].filter((p) => p.estado === "pronta").map((p) => p.numero);
  assert.deepEqual(prontas.sort(), [1, 2]);
});

test("final de desempate só acontece se a dupla dos perdedores vencer", () => {
  const partidas = gerarChave(2, "cabecas_de_chave", "com_desempate").filter((p) => p.codigo !== "T3");
  const duplas = ["a", "b"];
  let calc = calcular(partidas, { "V1-1": { vencedor_id: "a" }, F1: { vencedor_id: "a" } }, duplas);
  assert.equal(calc.get("F2")!.estado, "nao_necessaria");
  assert.equal(classificar(calc, duplas).campea, "a");
  calc = calcular(partidas, { "V1-1": { vencedor_id: "a" }, F1: { vencedor_id: "b" } }, duplas);
  assert.equal(calc.get("F2")!.estado, "pronta");
  assert.equal(classificar(calc, duplas).campea, null);
});

test("não deixa desfazer jogo cujo resultado já foi usado", () => {
  const partidas = gerarChave(4).filter((p) => p.codigo !== "T3");
  const duplas = ["a", "b", "c", "d"];
  const resultados = { "V1-1": { vencedor_id: "a" }, "V1-2": { vencedor_id: "b" }, "V2-1": { vencedor_id: "a" } };
  const calc = calcular(partidas, resultados, duplas);
  assert.equal(dependentesComResultado("V1-1", calc).length, 1);
  assert.equal(dependentesComResultado("V2-1", calc).length, 0);
});

test("todas jogam: com 9 duplas, 8 jogam a 1ª rodada e só a dupla 1 espera", () => {
  const partidas = gerarChave(9, "todas_jogam").filter((p) => p.codigo !== "T3");
  const r1 = partidas.filter((p) => p.chave === "vencedores" && p.rodada === 1);
  assert.equal(r1.length, 4);
  const seeds = r1.flatMap((p) => [p.fonte_a, p.fonte_b]).map((f) => (f.tipo === "seed" ? f.seed : 0)).sort((a, b) => a - b);
  assert.deepEqual(seeds, [2, 3, 4, 5, 6, 7, 8, 9]);
  assert.ok(partidas.every((p) => p.numero !== null), "não deve existir jogo de folga");
});

test("todas jogam: nenhuma dupla espera duas rodadas seguidas na chave dos vencedores", () => {
  for (let n = 2; n <= 40; n += 1) {
    const partidas = gerarChave(n, "todas_jogam", "com_desempate").filter((p) => p.codigo !== "T3");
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

function conferirChallonge(n: number, esperado: Record<number, [string, string]>) {
  const partidas = gerarChave(n, "cabecas_de_chave", "jogo_unico").filter((p) => p.codigo !== "T3");
  const porCodigo = new Map(partidas.map((p) => [p.codigo, p]));
  const nome = (f: Fonte): string => {
    if (f.tipo === "seed") return `s${f.seed}`;
    const origem = porCodigo.get(f.codigo)!;
    if (origem.numero === null) {
      const real = [origem.fonte_a, origem.fonte_b].find((x) => !(x.tipo === "seed" && x.seed > n)
        && !(x.tipo !== "seed" && porCodigo.get(x.codigo)!.numero === null && x.tipo === "perdedor"))!;
      return nome(real);
    }
    return `${f.tipo === "vencedor" ? "W" : "L"}${origem.numero}`;
  };
  const jogos = partidas.filter((p) => p.numero !== null).sort((a, b) => a.numero! - b.numero!);
  assert.equal(jogos.length, Object.keys(esperado).length);
  for (const p of jogos) {
    assert.deepEqual([nome(p.fonte_a), nome(p.fonte_b)].sort(), [...esperado[p.numero!]].sort(), `N=${n} jogo ${p.numero} (${p.codigo})`);
  }
}

test("8 duplas: chave idêntica ao Challonge (Desafio 2D Intermediário)", () => {
  conferirChallonge(8, {
    1: ["s1", "s8"], 2: ["s4", "s5"], 3: ["s2", "s7"], 4: ["s3", "s6"], 5: ["L1", "L2"], 6: ["L3", "L4"],
    7: ["W1", "W2"], 8: ["W3", "W4"], 9: ["L7", "W6"], 10: ["L8", "W5"], 11: ["W10", "W9"], 12: ["W7", "W8"],
    13: ["L12", "W11"], 14: ["W12", "W13"],
  });
});

test("12 duplas: chave idêntica ao Challonge (jogos 1 a 22 e final única)", () => {
  conferirChallonge(12, {
    1: ["s8", "s9"], 2: ["s5", "s12"], 3: ["s7", "s10"], 4: ["s6", "s11"],
    5: ["s1", "W1"], 6: ["s4", "W2"], 7: ["s2", "W3"], 8: ["s3", "W4"],
    9: ["L5", "L4"], 10: ["L6", "L3"], 11: ["L7", "L2"], 12: ["L8", "L1"],
    13: ["W10", "W9"], 14: ["W12", "W11"], 15: ["W5", "W6"], 16: ["W7", "W8"],
    17: ["L15", "W14"], 18: ["L16", "W13"], 19: ["W17", "W18"], 20: ["W15", "W16"],
    21: ["L20", "W19"], 22: ["W20", "W21"],
  });
});

test("final em jogo único: sempre termina, vice pode sair com 1 derrota", () => {
  for (const formato of formatos) for (let n = 2; n <= 30; n += 1) {
    for (let semente = 1; semente <= 10; semente += 1) {
      const { cls, jogados } = simular(n, gerador(n * 77 + semente), formato, "jogo_unico");
      assert.equal(jogados, 2 * n - 2, `N=${n}`);
      for (const [id, d] of cls.derrotas) {
        if (id === cls.campea) assert.ok(d <= 1);
        else if (id === cls.vice) assert.ok(d >= 1 && d <= 2);
        else assert.equal(d, 2);
      }
    }
  }
});

test("disputa de 3º lugar: perdedor da final dos perdedores x perdedor do jogo anterior", () => {
  for (const formato of ["cabecas_de_chave", "todas_jogam"] as const) {
    for (let n = 4; n <= 20; n++) {
      const chave = gerarChave(n, formato);
      const t3 = chave.find((p) => p.codigo === "T3");
      assert.ok(t3, `T3 existe com ${n} (${formato})`);
      assert.ok(t3.numero !== null);
      assert.equal(chave.some((p) => p.codigo === "F2"), false);
      const f1 = chave.find((p) => p.codigo === "F1")!;
      assert.equal(t3.numero, f1.numero! + 1, "3º lugar é o último jogo, depois da final");
    }
  }
});

test("cabeças de chave escolhidas: 10 duplas com 2 cabeças, 8 jogam a 1ª rodada", () => {
  const chave = gerarChave(10, "todas_jogam", "jogo_unico", 2);
  const r1 = chave.filter((p) => p.codigo.startsWith("V1-"));
  assert.equal(r1.length, 4);
  const seedsR1 = r1.flatMap((p) => [p.fonte_a, p.fonte_b]).map((f) => (f.tipo === "seed" ? f.seed : 0));
  assert.deepEqual([...seedsR1].sort((a, b) => a - b), [3, 4, 5, 6, 7, 8, 9, 10]);
  for (const [n, c] of [[10, 2], [12, 2], [12, 4], [9, 1], [9, 3], [14, 2], [20, 4]] as const) {
    for (let t = 0; t < 30; t++) {
      let x = t + 1;
      const sorteio = () => { x = (x * 16807) % 2147483647; return x / 2147483647; };
      const r = simular(n, sorteio, "todas_jogam", "jogo_unico", c);
      assert.ok(r.cls.encerrado && r.cls.campea, `N=${n} c=${c}`);
      for (const [id, d] of r.cls.derrotas) assert.ok(d <= 2, `${id} com ${d} derrotas`);
    }
  }
});

test("opções de cabeças de chave são sempre geráveis", () => {
  for (let n = 4; n <= 40; n++) for (const c of opcoesDeCabecas(n)) gerarChave(n, "todas_jogam", "jogo_unico", c);
  assert.deepEqual(opcoesDeCabecas(10), [2]);
  assert.deepEqual(opcoesDeCabecas(12), [2, 4]);
});
