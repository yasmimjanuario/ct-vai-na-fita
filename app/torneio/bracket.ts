/**
 * Motor de chaveamento em dupla eliminação (chave de vencedores + chave de perdedores).
 *
 * Regras:
 * - Cada dupla pode perder até 2 vezes; na 2ª derrota é eliminada.
 * - A 1ª derrota na chave de vencedores manda a dupla para a chave de perdedores.
 * - Final: campeã da chave de vencedores × campeã da chave de perdedores.
 *   Se a dupla vinda dos perdedores vencer, as duas ficam com 1 derrota e
 *   acontece a final de desempate (F2).
 * - Número de duplas que não é potência de 2 gera folgas (bye) para as
 *   primeiras colocadas da ordem/sorteio; folgas avançam automaticamente.
 *
 * O estado de cada jogo é sempre calculado a partir das fontes (de onde vem
 * cada dupla) e do vencedor gravado, então desfazer um resultado é seguro.
 */

export type Fonte =
  | { tipo: "seed"; seed: number }
  | { tipo: "vencedor"; codigo: string }
  | { tipo: "perdedor"; codigo: string };

export type Chave = "vencedores" | "perdedores" | "final";

export interface PartidaBase {
  codigo: string;
  chave: Chave;
  rodada: number;
  posicao: number;
  fonte_a: Fonte;
  fonte_b: Fonte;
  numero: number | null;
}

export interface Resultado {
  vencedor_id: string | null;
  placar_a: number | null;
  placar_b: number | null;
}

export type Vaga =
  | { tipo: "dupla"; id: string }
  | { tipo: "folga" }
  | { tipo: "pendente" };

export type Estado = "aguardando" | "pronta" | "concluida" | "folga" | "nao_necessaria";

export interface PartidaCalculada extends PartidaBase, Resultado {
  a: Vaga;
  b: Vaga;
  estado: Estado;
  vencedor: Vaga;
  perdedor: Vaga;
}

const PENDENTE: Vaga = { tipo: "pendente" };
const FOLGA: Vaga = { tipo: "folga" };

/** Ordem padrão de cabeças de chave: 1×8, 4×5, 2×7, 3×6 ... */
export function ordemDeSeeds(tamanho: number): number[] {
  let ordem = [1, 2];
  while (ordem.length < tamanho) {
    const total = ordem.length * 2 + 1;
    ordem = ordem.flatMap((seed) => [seed, total - seed]);
  }
  return tamanho === 1 ? [1] : ordem;
}

export function tamanhoDaChave(duplas: number): number {
  let tamanho = 2;
  while (tamanho < duplas) tamanho *= 2;
  return tamanho;
}

const cod = (prefixo: string, rodada: number, posicao: number) => `${prefixo}${rodada}-${posicao + 1}`;

/** Gera o esqueleto completo da chave (sem números de jogo). */
function esqueleto(totalDuplas: number): Omit<PartidaBase, "numero">[] {
  // Mesmo chaveamento do Challonge (dupla eliminação com byes para os cabeças de chave)
  if (totalDuplas < 2) throw new Error("São necessárias pelo menos 2 duplas.");
  const tamanho = tamanhoDaChave(totalDuplas);
  const rodadasV = Math.log2(tamanho);
  const partidas: Omit<PartidaBase, "numero">[] = [];
  const seeds = ordemDeSeeds(tamanho);

  // Chave dos vencedores
  for (let rodada = 1; rodada <= rodadasV; rodada += 1) {
    const jogos = tamanho / 2 ** rodada;
    for (let posicao = 0; posicao < jogos; posicao += 1) {
      const fonte_a: Fonte = rodada === 1
        ? { tipo: "seed", seed: seeds[posicao * 2] }
        : { tipo: "vencedor", codigo: cod("V", rodada - 1, posicao * 2) };
      const fonte_b: Fonte = rodada === 1
        ? { tipo: "seed", seed: seeds[posicao * 2 + 1] }
        : { tipo: "vencedor", codigo: cod("V", rodada - 1, posicao * 2 + 1) };
      partidas.push({ codigo: cod("V", rodada, posicao), chave: "vencedores", rodada, posicao, fonte_a, fonte_b });
    }
  }

  // Chave dos perdedores: 2 rodadas para cada rodada de vencedores após a 1ª
  for (let m = 1; m <= rodadasV - 1; m += 1) {
    const jogos = tamanho / 2 ** (m + 1);
    const impar = 2 * m - 1;
    const par = 2 * m;
    for (let posicao = 0; posicao < jogos; posicao += 1) {
      const fonte_a: Fonte = m === 1
        ? { tipo: "perdedor", codigo: cod("V", 1, posicao * 2) }
        : { tipo: "vencedor", codigo: cod("P", impar - 1, posicao * 2) };
      const fonte_b: Fonte = m === 1
        ? { tipo: "perdedor", codigo: cod("V", 1, posicao * 2 + 1) }
        : { tipo: "vencedor", codigo: cod("P", impar - 1, posicao * 2 + 1) };
      partidas.push({ codigo: cod("P", impar, posicao), chave: "perdedores", rodada: impar, posicao, fonte_a, fonte_b });
    }
    for (let posicao = 0; posicao < jogos; posicao += 1) {
      // Quem cai da chave de vencedores entra em ordem invertida/cruzada,
      // para evitar repetir confrontos logo em seguida.
      const cruzada = m % 2 === 1 ? jogos - 1 - posicao : posicao;
      partidas.push({
        codigo: cod("P", par, posicao), chave: "perdedores", rodada: par, posicao,
        fonte_a: { tipo: "vencedor", codigo: cod("P", impar, posicao) },
        fonte_b: { tipo: "perdedor", codigo: cod("V", m + 1, cruzada) },
      });
    }
  }

  // Mesma posição de desenho do Challonge: depois de uma entrada invertida (rodadas 2-3, 6-7...)
  // a chave dos perdedores é desenhada espelhada.
  for (const p of partidas) {
    if (p.chave !== "perdedores" || p.rodada < 2 || Math.floor(p.rodada / 2) % 2 === 0) continue;
    const naRodada = partidas.filter((x) => x.chave === "perdedores" && x.rodada === p.rodada).length;
    p.posicao = naRodada - 1 - Number(p.codigo.split("-")[1]) + 1;
  }

  // Final e final de desempate
  const campeaoV: Fonte = { tipo: "vencedor", codigo: cod("V", rodadasV, 0) };
  const campeaoP: Fonte = rodadasV === 1
    ? { tipo: "perdedor", codigo: cod("V", 1, 0) }
    : { tipo: "vencedor", codigo: cod("P", 2 * (rodadasV - 1), 0) };
  partidas.push({ codigo: "F1", chave: "final", rodada: 1, posicao: 0, fonte_a: campeaoV, fonte_b: campeaoP });
  partidas.push({
    codigo: "F2", chave: "final", rodada: 2, posicao: 0,
    fonte_a: { tipo: "vencedor", codigo: "F1" }, fonte_b: { tipo: "perdedor", codigo: "F1" },
  });
  return partidas;
}

/**
 * Formato "todas jogam": todas as duplas entram na 1ª rodada. Quando a rodada tem
 * número ímpar, só 1 dupla espera (a que chegou ali jogando mais), sem jogos de folga.
 * A chave dos perdedores segue a mesma regra.
 */
type Vagas = { fonte: Fonte; jogos: number }[];

function esqueletoTodasJogam(totalDuplas: number, cabecas = 0): Omit<PartidaBase, "numero">[] {
  if (totalDuplas < 2) throw new Error("São necessárias pelo menos 2 duplas.");
  const partidas: Omit<PartidaBase, "numero">[] = [];

  // 1ª rodada: se ímpar, a dupla 1 (cabeça de chave) espera; as demais jogam 2×último, 3×penúltimo...
  const seeds = Array.from({ length: totalDuplas }, (_, i) => i + 1);
  if (cabecas > 0 && (cabecas > (totalDuplas - cabecas) / 2 || (totalDuplas - cabecas) % 2 !== 0)) {
    throw new Error("Número de cabeças de chave inválido para essa quantidade de duplas.");
  }
  const espera = cabecas === 0 && totalDuplas % 2 === 1 ? seeds.shift()! : null;
  const cabecasDeChave = cabecas > 0 ? seeds.splice(0, cabecas) : [];
  const pares = Array.from({ length: seeds.length / 2 }, (_, k) => [seeds[k], seeds[seeds.length - 1 - k]]);
  const ordemPares = ordemDeSeeds(tamanhoDaChave(Math.max(pares.length, 1))).filter((s) => s <= pares.length);
  let vagas: Vagas = ordemPares.flatMap((s) => pares[s - 1].map((seed) => ({ fonte: { tipo: "seed", seed } as Fonte, jogos: 0 })));
  if (espera) vagas.unshift({ fonte: { tipo: "seed", seed: espera }, jogos: 0 });
  const primeiraRodadaPronta: Vagas[] = [];
  let rodadaInicial = 0;
  if (cabecasDeChave.length > 0) {
    // As primeiras da lista esperam; as demais jogam a 1ª rodada. Na 2ª, cada cabeça enfrenta
    // o vencedor do jogo de menor seed (a chave mais fraca).
    const vencedoras: Fonte[] = [];
    const perdedoras: Vagas = [];
    ordemPares.forEach((s, posicao) => {
      const [a, b] = pares[s - 1];
      const codigo = cod("V", 1, posicao);
      partidas.push({ codigo, chave: "vencedores", rodada: 1, posicao, fonte_a: { tipo: "seed", seed: a }, fonte_b: { tipo: "seed", seed: b } });
      vencedoras.push({ tipo: "vencedor", codigo });
      perdedoras.push({ fonte: { tipo: "perdedor", codigo }, jogos: 1 });
    });
    // do jogo mais fraco (menor seed) para o mais forte
    const porForca = ordemPares.map((s, i) => ({ s, i })).sort((x, y) => y.s - x.s).map((x) => x.i);
    const usadas = new Set<number>();
    const lista: Vagas = [];
    cabecasDeChave.forEach((seed, k) => {
      const idx = porForca[k];
      usadas.add(idx);
      lista.push({ fonte: { tipo: "seed", seed }, jogos: 0 }, { fonte: vencedoras[idx], jogos: 1 });
    });
    vencedoras.forEach((f, i) => { if (!usadas.has(i)) lista.push({ fonte: f, jogos: 1 }); });
    primeiraRodadaPronta.push(perdedoras);
    rodadaInicial = 1;
    vagas = lista;
  }

  /** Joga uma rodada: pareia vizinhos; se ímpar, quem jogou mais espera (empate: o de baixo). */
  const jogarRodada = (lista: Vagas, prefixo: "V" | "P", chave: Chave, rodada: number, esperaForcada?: number) => {
    let esperaIdx = -1;
    if (lista.length % 2 === 1 && esperaForcada !== undefined) {
      esperaIdx = esperaForcada;
    } else if (lista.length % 2 === 1) {
      const maior = Math.max(...lista.map((v) => v.jogos));
      esperaIdx = lista.map((v) => v.jogos).lastIndexOf(maior);
    }
    const proximas: Vagas = [];
    const perdedores: Vagas = [];
    let posicao = 0;
    for (let i = 0; i < lista.length; i += 1) {
      if (i === esperaIdx) { proximas.push(lista[i]); continue; }
      let j = i + 1;
      if (j === esperaIdx) j += 1;
      const a = lista[i];
      const b = lista[j];
      const codigo = cod(prefixo, rodada, posicao);
      partidas.push({ codigo, chave, rodada, posicao, fonte_a: a.fonte, fonte_b: b.fonte });
      const jogos = Math.max(a.jogos, b.jogos) + 1;
      proximas.push({ fonte: { tipo: "vencedor", codigo }, jogos });
      perdedores.push({ fonte: { tipo: "perdedor", codigo }, jogos });
      posicao += 1;
      if (j === i + 2) proximas.push(lista[i + 1]); // a que esperava fica no lugar dela
      i = j;
    }
    return { proximas, perdedores };
  };

  // Chave dos vencedores
  const perdedoresPorRodada: Vagas[] = [...primeiraRodadaPronta];
  let rodadaV = rodadaInicial;
  while (vagas.length > 1) {
    rodadaV += 1;
    // Na 1ª rodada quem espera (se ímpar) é a dupla 1, que está na frente da lista
    const r = jogarRodada(vagas, "V", "vencedores", rodadaV, rodadaV === 1 && espera ? 0 : undefined);
    perdedoresPorRodada.push(r.perdedores);
    vagas = r.proximas;
  }
  const campeaoV = vagas[0].fonte;

  // Chave dos perdedores
  let rodadaP = 0;
  let sobreviventes: Vagas = [];
  perdedoresPorRodada.forEach((novos, indice) => {
    if (indice === 0) {
      sobreviventes = novos;
    } else {
      // Quem cai agora enfrenta quem já está na chave dos perdedores
      const misturado: Vagas = [];
      for (let k = 0; k < Math.max(sobreviventes.length, novos.length); k += 1) {
        if (sobreviventes[k]) misturado.push(sobreviventes[k]);
        if (novos[k]) misturado.push(novos[k]);
      }
      sobreviventes = misturado;
      if (sobreviventes.length > 1) {
        rodadaP += 1;
        sobreviventes = jogarRodada(sobreviventes, "P", "perdedores", rodadaP).proximas;
      }
    }
    const alvo = indice + 1 < perdedoresPorRodada.length ? perdedoresPorRodada[indice + 1].length : 1;
    while (sobreviventes.length > Math.max(alvo, 1)) {
      rodadaP += 1;
      sobreviventes = jogarRodada(sobreviventes, "P", "perdedores", rodadaP).proximas;
    }
  });
  const campeaoP = sobreviventes[0].fonte;

  partidas.push({ codigo: "F1", chave: "final", rodada: 1, posicao: 0, fonte_a: campeaoV, fonte_b: campeaoP });
  partidas.push({
    codigo: "F2", chave: "final", rodada: 2, posicao: 0,
    fonte_a: { tipo: "vencedor", codigo: "F1" }, fonte_b: { tipo: "perdedor", codigo: "F1" },
  });
  return partidas;
}

const ordemChave: Record<Chave, number> = { vencedores: 0, perdedores: 1, final: 2 };

export type Formato = "todas_jogam" | "cabecas_de_chave";
export type TipoFinal = "com_desempate" | "jogo_unico";

/**
 * Ordem dos jogos igual à do Challonge:
 * V1, P1, V2, P2, P3, V3, P4, P5, V4, P6, P7, V5 ... e por fim a final.
 */
function etapaChallonge(chave: Chave, rodada: number): number {
  if (chave === "final") return 10000 + rodada;
  if (chave === "vencedores") return rodada === 1 ? 1 : 3 * (rodada - 1);
  if (rodada === 1) return 2;
  return rodada % 2 === 0 ? 3 * (rodada / 2) + 1 : 3 * ((rodada - 1) / 2) + 2;
}

/**
 * Disputa de 3º lugar: perdedor da final dos perdedores contra o perdedor do jogo
 * anterior que levou à final dos perdedores. Só existe quando os dois jogos existem de verdade.
 */
function disputaDeTerceiro(base: PartidaBase[], calc: Map<string, PartidaCalculada>): PartidaBase | null {
  const perdedores = base.filter((p) => p.chave === "perdedores");
  if (perdedores.length < 2) return null;
  const ultima = perdedores.reduce((a, b) => (b.rodada > a.rodada ? b : a));
  if (calc.get(ultima.codigo)?.estado === "folga") return null;
  const anterior = [ultima.fonte_a, ultima.fonte_b].find((f) => f.tipo === "vencedor" && f.codigo.startsWith("P"));
  if (!anterior || anterior.tipo === "seed") return null;
  if (calc.get(anterior.codigo)?.estado === "folga") return null;
  return {
    codigo: "T3", chave: "final", rodada: 3, posicao: 0, numero: null,
    fonte_a: { tipo: "perdedor", codigo: ultima.codigo },
    fonte_b: { tipo: "perdedor", codigo: anterior.codigo },
  };
}

/** Quantidades de cabeças de chave possíveis (as demais duplas jogam a 1ª rodada). */
export function opcoesDeCabecas(totalDuplas: number): number[] {
  const opcoes: number[] = [];
  for (let c = 1; c <= totalDuplas / 3; c += 1) if ((totalDuplas - c) % 2 === 0 && (totalDuplas - c) / 2 >= c) opcoes.push(c);
  return opcoes;
}

/** Gera a chave completa, numerando os jogos na ordem em que podem ser disputados. */
export function gerarChave(
  totalDuplas: number,
  formato: Formato = "cabecas_de_chave",
  final: TipoFinal = "jogo_unico",
  cabecas = 0,
): PartidaBase[] {
  const partidasBase = (formato === "todas_jogam" ? esqueletoTodasJogam(totalDuplas, cabecas) : esqueleto(totalDuplas))
    .filter((p) => final === "com_desempate" || p.codigo !== "F2");
  const ids = Array.from({ length: totalDuplas }, (_, i) => `seed-${i + 1}`);
  const sem3 = partidasBase.map((p) => ({ ...p, numero: null as number | null }));
  const t3 = disputaDeTerceiro(sem3, calcular(sem3, {}, ids));
  const base = t3 ? [...sem3, { ...t3, numero: null as number | null }] : sem3;
  const calc = calcular(base, {}, ids);
  const porCodigo = new Map(base.map((p) => [p.codigo, p]));
  const profundidade = new Map<string, number>();

  const prof = (codigo: string): number => {
    if (profundidade.has(codigo)) return profundidade.get(codigo)!;
    const partida = porCodigo.get(codigo)!;
    const deFonte = (fonte: Fonte) => (fonte.tipo === "seed" ? 0 : prof(fonte.codigo));
    const maior = Math.max(deFonte(partida.fonte_a), deFonte(partida.fonte_b));
    const valor = calc.get(codigo)!.estado === "folga" ? maior : maior + 1;
    profundidade.set(codigo, valor);
    return valor;
  };

  const jogaveis = base
    .filter((p) => calc.get(p.codigo)!.estado !== "folga")
    .sort((x, y) => Number(x.codigo === "T3") - Number(y.codigo === "T3") || (formato === "cabecas_de_chave"
      ? etapaChallonge(x.chave, x.rodada) - etapaChallonge(y.chave, y.rodada)
      : prof(x.codigo) - prof(y.codigo) || ordemChave[x.chave] - ordemChave[y.chave] || x.rodada - y.rodada)
      || x.posicao - y.posicao);
  jogaveis.forEach((p, indice) => { p.numero = indice + 1; });
  return base;
}

function igual(x: Vaga, y: Vaga) {
  return x.tipo === "dupla" && y.tipo === "dupla" && x.id === y.id;
}

/**
 * Calcula o estado de todos os jogos.
 * @param duplasPorSeed ids das duplas na ordem de seed (índice 0 = seed 1)
 */
export function calcular(
  partidas: PartidaBase[],
  resultados: Record<string, Partial<Resultado> | undefined>,
  duplasPorSeed: string[],
): Map<string, PartidaCalculada> {
  const porCodigo = new Map(partidas.map((p) => [p.codigo, p]));
  const memo = new Map<string, PartidaCalculada>();

  const vagaDe = (fonte: Fonte): Vaga => {
    if (fonte.tipo === "seed") {
      const id = duplasPorSeed[fonte.seed - 1];
      return id ? { tipo: "dupla", id } : FOLGA;
    }
    const origem = calc(fonte.codigo);
    return fonte.tipo === "vencedor" ? origem.vencedor : origem.perdedor;
  };

  const calc = (codigo: string): PartidaCalculada => {
    const pronto = memo.get(codigo);
    if (pronto) return pronto;
    const partida = porCodigo.get(codigo);
    if (!partida) throw new Error(`Jogo ${codigo} não existe`);
    const resultado = resultados[codigo] || {};
    const a = vagaDe(partida.fonte_a);
    const b = vagaDe(partida.fonte_b);
    const base = {
      ...partida,
      vencedor_id: resultado.vencedor_id ?? null,
      placar_a: resultado.placar_a ?? null,
      placar_b: resultado.placar_b ?? null,
      a, b,
    };
    let saida: PartidaCalculada;

    if (codigo === "F2") {
      const f1 = calc("F1");
      if (f1.estado !== "concluida") {
        saida = { ...base, estado: "aguardando", vencedor: PENDENTE, perdedor: PENDENTE };
      } else if (igual(f1.vencedor, f1.a) || f1.b.tipo !== "dupla") {
        // A campeã da chave de vencedores venceu a final: acabou.
        saida = { ...base, a: f1.a, b: f1.b, estado: "nao_necessaria", vencedor: PENDENTE, perdedor: PENDENTE };
      } else {
        saida = resolverConfronto({ ...base, a: f1.a, b: f1.b });
      }
    } else {
      saida = resolverConfronto(base);
    }
    memo.set(codigo, saida);
    return saida;
  };

  partidas.forEach((p) => calc(p.codigo));
  return memo;
}

function resolverConfronto(base: Omit<PartidaCalculada, "estado" | "vencedor" | "perdedor">): PartidaCalculada {
  const { a, b } = base;
  if (a.tipo === "folga" || b.tipo === "folga") {
    const outra = a.tipo === "folga" ? b : a;
    return { ...base, estado: "folga", vencedor: outra, perdedor: FOLGA };
  }
  if (a.tipo === "pendente" || b.tipo === "pendente") {
    return { ...base, estado: "aguardando", vencedor: PENDENTE, perdedor: PENDENTE };
  }
  if (base.vencedor_id === a.id) return { ...base, estado: "concluida", vencedor: a, perdedor: b };
  if (base.vencedor_id === b.id) return { ...base, estado: "concluida", vencedor: b, perdedor: a };
  return { ...base, estado: "pronta", vencedor: PENDENTE, perdedor: PENDENTE };
}

export interface Classificacao {
  campea: string | null;
  vice: string | null;
  terceira: string | null;
  derrotas: Map<string, number>;
  eliminadaNoJogo: Map<string, number | null>;
  encerrado: boolean;
}

export function classificar(calc: Map<string, PartidaCalculada>, duplas: string[]): Classificacao {
  const derrotas = new Map(duplas.map((id) => [id, 0]));
  const eliminadaNoJogo = new Map<string, number | null>();
  const ordenadas = [...calc.values()].sort((x, y) => (x.numero ?? 0) - (y.numero ?? 0));
  for (const p of ordenadas) {
    if (p.estado !== "concluida" || p.perdedor.tipo !== "dupla") continue;
    const total = (derrotas.get(p.perdedor.id) ?? 0) + 1;
    derrotas.set(p.perdedor.id, total);
    if (total >= 2) eliminadaNoJogo.set(p.perdedor.id, p.numero);
  }
  const f1 = calc.get("F1");
  const f2 = calc.get("F2");
  let campea: string | null = null;
  let vice: string | null = null;
  const fim = !f2 ? (f1?.estado === "concluida" ? f1 : undefined)
    : f2.estado === "concluida" ? f2 : f2.estado === "nao_necessaria" ? f1 : undefined;
  if (fim && fim.vencedor.tipo === "dupla") {
    campea = fim.vencedor.id;
    vice = fim.perdedor.tipo === "dupla" ? fim.perdedor.id : null;
  }
  const finalPerdedores = [...calc.values()]
    .filter((p) => p.chave === "perdedores")
    .sort((x, y) => y.rodada - x.rodada)[0];
  const t3 = calc.get("T3");
  const decisor = t3 ?? finalPerdedores;
  const quem = decisor?.estado === "concluida" ? (t3 ? decisor.vencedor : decisor.perdedor) : null;
  const terceira = quem && quem.tipo === "dupla" ? quem.id : null;
  const encerrado = Boolean(campea) && (!t3 || t3.estado === "concluida");
  return { campea, vice, terceira, derrotas, eliminadaNoJogo, encerrado };
}

/** Jogos com resultado gravado que dependem deste (diretamente ou por folgas). */
export function dependentesComResultado(codigo: string, calc: Map<string, PartidaCalculada>): PartidaCalculada[] {
  const encontrados: PartidaCalculada[] = [];
  const visitar = (alvo: string) => {
    for (const p of calc.values()) {
      const usa = [p.fonte_a, p.fonte_b].some((f) => f.tipo !== "seed" && f.codigo === alvo);
      if (!usa) continue;
      if (p.estado === "folga") visitar(p.codigo);
      else if (p.vencedor_id) encontrados.push(p);
    }
  };
  visitar(codigo);
  return encontrados;
}

/** Texto para uma vaga ainda não definida, ex.: "Vencedor do jogo 3". */
export function rotuloDaFonte(fonte: Fonte, calc: Map<string, PartidaCalculada>): string {
  if (fonte.tipo === "seed") return `Dupla ${fonte.seed}`;
  const origem = calc.get(fonte.codigo);
  if (!origem) return "A definir";
  if (origem.estado === "folga" && fonte.tipo === "vencedor") {
    const real = origem.a.tipo === "folga" ? origem.fonte_b : origem.fonte_a;
    return rotuloDaFonte(real, calc);
  }
  if (origem.codigo === "F1") return fonte.tipo === "vencedor" ? "Vencedor da final" : "Perdedor da final";
  return `${fonte.tipo === "vencedor" ? "Vencedor" : "Perdedor"} do jogo ${origem.numero ?? "?"}`;
}

export function nomeDaRodada(chave: Chave, rodada: number, totalRodadas: number): string {
  if (chave === "final") return rodada === 3 ? "Disputa de 3º lugar" : rodada === 1 ? "Final" : "Final de desempate";
  if (chave === "vencedores") {
    return rodada === totalRodadas ? "Semifinal" : `${rodada}ª rodada`;
  }
  return `Perdedores fase ${rodada}`;
}
