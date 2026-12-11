"use client";

import Image from "next/image";
import Link from "next/link";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  calcular, classificar, dependentesComResultado, gerarChave, nomeDaRodada, opcoesDeCabecas, rotuloDaFonte, tamanhoDaChave,
  type Chave, type Formato, type PartidaCalculada, type TipoFinal, type Vaga,
} from "./bracket";
import { api, carregarCampeonato, carregarCampeonatos, supabase, type Campeonato, type Categoria, type Dupla, type Partida } from "./dados";

type Aba = "chave" | "jogos" | "duplas";
type DadosCampeonato = { categorias: Categoria[]; duplas: Dupla[]; partidas: Partida[] };
const vazio: DadosCampeonato = { categorias: [], duplas: [], partidas: [] };
const PIN_KEY = "ct-torneio-pin";

const nomeDupla = (d?: Dupla) => (d ? `${d.atleta1} & ${d.atleta2}` : "—");
const nomeChave: Record<Chave, string> = { vencedores: "Chave dos vencedores", perdedores: "Chave dos perdedores", final: "Final" };

function formatarData(data: string | null) {
  if (!data) return "";
  const [ano, mes, dia] = data.split("-");
  return `${dia}/${mes}/${ano}`;
}

function lerUrl() {
  if (typeof window === "undefined") return { c: null, cat: null };
  const p = new URLSearchParams(window.location.search);
  return { c: p.get("c"), cat: p.get("cat") };
}

export default function TorneioPage() {
  const [campeonatos, setCampeonatos] = useState<Campeonato[]>([]);
  const [campeonatoId, setCampeonatoId] = useState<string | null>(null);
  const [dados, setDados] = useState<DadosCampeonato>(vazio);
  const [categoriaId, setCategoriaId] = useState<string | null>(null);
  const [aba, setAba] = useState<Aba>("chave");
  const [pin, setPin] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [modal, setModal] = useState<null | "login" | "campeonato" | "categoria" | "pin">(null);
  const [editando, setEditando] = useState<{ id?: string; nome: string; data?: string; local?: string } | null>(null);
  const [jogoAberto, setJogoAberto] = useState<string | null>(null);
  const urlInicial = useRef(lerUrl());

  const admin = Boolean(pin);

  useEffect(() => {
    const salvo = window.localStorage.getItem(PIN_KEY);
    if (salvo) setPin(salvo);
  }, []);

  const mostrarAviso = useCallback((texto: string) => {
    setAviso(texto);
    window.setTimeout(() => setAviso((atual) => (atual === texto ? null : atual)), 3500);
  }, []);

  const recarregarCampeonatos = useCallback(async () => {
    const lista = await carregarCampeonatos();
    setCampeonatos(lista);
    setCampeonatoId((atual) => {
      if (atual && lista.some((c) => c.id === atual)) return atual;
      const daUrl = urlInicial.current.c;
      if (daUrl && lista.some((c) => c.id === daUrl)) return daUrl;
      return lista[0]?.id ?? null;
    });
    return lista;
  }, []);

  const recarregar = useCallback(async (id: string | null) => {
    if (!id) { setDados(vazio); return; }
    const novo = await carregarCampeonato(id);
    setDados(novo);
    setCategoriaId((atual) => {
      if (atual && novo.categorias.some((c) => c.id === atual)) return atual;
      const daUrl = urlInicial.current.cat;
      if (daUrl && novo.categorias.some((c) => c.id === daUrl)) return daUrl;
      return novo.categorias[0]?.id ?? null;
    });
  }, []);

  useEffect(() => {
    recarregarCampeonatos()
      .catch((e: Error) => setErro(e.message))
      .finally(() => setCarregando(false));
  }, [recarregarCampeonatos]);

  useEffect(() => {
    if (!campeonatoId) return;
    let ativo = true;
    recarregar(campeonatoId).catch((e: Error) => ativo && setErro(e.message));
    let timer: number | undefined;
    const agendar = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => { recarregar(campeonatoId).catch(() => undefined); }, 400);
    };
    const canal = supabase().channel(`torneio-${campeonatoId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "partidas" }, agendar)
      .on("postgres_changes", { event: "*", schema: "public", table: "duplas" }, agendar)
      .on("postgres_changes", { event: "*", schema: "public", table: "categorias" }, agendar)
      .subscribe();
    const polling = window.setInterval(() => { recarregar(campeonatoId).catch(() => undefined); }, 20000);
    return () => {
      ativo = false;
      window.clearTimeout(timer);
      window.clearInterval(polling);
      void supabase().removeChannel(canal);
    };
  }, [campeonatoId, recarregar]);

  useEffect(() => {
    if (!campeonatoId) return;
    const p = new URLSearchParams();
    p.set("c", campeonatoId);
    if (categoriaId) p.set("cat", categoriaId);
    window.history.replaceState(null, "", `${window.location.pathname}?${p.toString()}`);
  }, [campeonatoId, categoriaId]);

  const campeonato = campeonatos.find((c) => c.id === campeonatoId) || null;
  const categoria = dados.categorias.find((c) => c.id === categoriaId) || null;
  const duplas = useMemo(
    () => dados.duplas.filter((d) => d.categoria_id === categoriaId).sort((a, b) => a.seed - b.seed),
    [dados.duplas, categoriaId],
  );
  const partidas = useMemo(() => dados.partidas.filter((p) => p.categoria_id === categoriaId), [dados.partidas, categoriaId]);
  const duplaPorId = useMemo(() => new Map(duplas.map((d) => [d.id, d])), [duplas]);

  const calculo = useMemo(() => {
    if (!categoria || categoria.status !== "em_andamento" || !partidas.length) return null;
    const ids = duplas.map((d) => d.id);
    const resultados = Object.fromEntries(partidas.map((p) => [p.codigo, p]));
    const calc = calcular(partidas, resultados, ids);
    return { calc, cls: classificar(calc, ids) };
  }, [categoria, partidas, duplas]);

  async function executar<T>(acao: () => Promise<T>, sucesso?: string): Promise<T | undefined> {
    setSalvando(true);
    try {
      const r = await acao();
      if (sucesso) mostrarAviso(sucesso);
      await recarregar(campeonatoId);
      return r;
    } catch (e) {
      const mensagem = (e as Error).message;
      mostrarAviso(mensagem);
      if (/PIN inválido/.test(mensagem)) sairAdmin();
      return undefined;
    } finally {
      setSalvando(false);
    }
  }

  function sairAdmin() {
    window.localStorage.removeItem(PIN_KEY);
    setPin(null);
  }

  // ------------------------------------------------------------- render
  if (carregando) {
    return <main className="tn-page"><div className="tn-loading">Carregando campeonatos…</div></main>;
  }

  return (
    <main className="tn-page">
      <header className="tn-header">
        <div className="tn-header-top">
          <Link href="/" aria-label="Voltar para o site do CT">
            <Image src="/brand/logo-horizontal-branca.png" alt="CT Vai na Fita" width={150} height={55} priority />
          </Link>
          {admin ? (
            <div className="tn-admin-chip">
              <button onClick={() => setModal("pin")}>Trocar PIN</button>
              <button onClick={sairAdmin}>Sair</button>
            </div>
          ) : (
            <button className="tn-ghost" onClick={() => setModal("login")}>🔒 Organizador</button>
          )}
        </div>
        <span className="tn-kicker">CAMPEONATO DE FUTEVÔLEI</span>
        <h1>{campeonato?.nome || "Campeonatos CT Vai na Fita"}</h1>
        <p>
          {campeonato && [formatarData(campeonato.data), campeonato.local].filter(Boolean).join(" • ")}
          {campeonato && (campeonato.data || campeonato.local) ? " — " : ""}
          Dupla eliminação: cada dupla pode perder até 2 vezes.
        </p>
        {(campeonatos.length > 1 || admin) && (
          <div className="tn-champ-row">
            {campeonatos.length > 0 && (
              <select value={campeonatoId ?? ""} onChange={(e) => { setCategoriaId(null); setCampeonatoId(e.target.value); }} aria-label="Escolher campeonato">
                {campeonatos.map((c) => <option key={c.id} value={c.id}>{c.nome}{c.data ? ` — ${formatarData(c.data)}` : ""}</option>)}
              </select>
            )}
            {admin && <button className="tn-ghost" onClick={() => { setEditando({ nome: "", data: "", local: "Praia de Icaraí, Niterói" }); setModal("campeonato"); }}>+ Campeonato</button>}
            {admin && campeonato && <button className="tn-ghost" onClick={() => { setEditando({ id: campeonato.id, nome: campeonato.nome, data: campeonato.data ?? "", local: campeonato.local ?? "" }); setModal("campeonato"); }}>Editar</button>}
          </div>
        )}
      </header>

      {erro && <div className="tn-error">Não foi possível carregar os dados: {erro}</div>}

      {!campeonato ? (
        <section className="tn-empty">
          <span>🏐</span>
          <h2>Nenhum campeonato criado ainda</h2>
          <p>{admin ? "Crie o primeiro campeonato para cadastrar categorias e duplas." : "Entre como organizador para criar o primeiro campeonato."}</p>
          {admin
            ? <button className="tn-primary" onClick={() => { setEditando({ nome: "", data: "", local: "Praia de Icaraí, Niterói" }); setModal("campeonato"); }}>Criar campeonato</button>
            : <button className="tn-primary" onClick={() => setModal("login")}>Entrar como organizador</button>}
        </section>
      ) : (
        <>
          <nav className="tn-cats" aria-label="Categorias">
            {dados.categorias.map((c) => {
              const total = dados.duplas.filter((d) => d.categoria_id === c.id).length;
              return (
                <button key={c.id} className={c.id === categoriaId ? "active" : ""} onClick={() => { setCategoriaId(c.id); setAba("chave"); }}>
                  <strong>{c.nome}</strong>
                  <span>{total} dupla{total === 1 ? "" : "s"} • {c.status === "inscricoes" ? "inscrições" : "em disputa"}</span>
                </button>
              );
            })}
            {admin && <button className="tn-add-cat" onClick={() => { setEditando({ nome: "" }); setModal("categoria"); }}>+ Categoria</button>}
          </nav>

          {!categoria ? (
            <section className="tn-empty">
              <span>📋</span>
              <h2>Sem categorias</h2>
              <p>{admin ? "Adicione categorias como Iniciante Masculino, Misto ou Feminino." : "As categorias aparecerão aqui assim que forem cadastradas."}</p>
            </section>
          ) : categoria.status === "inscricoes" ? (
            <Inscricoes
              categoria={categoria} duplas={duplas} admin={admin} salvando={salvando}
              salvar={(lista) => executar(() => api.salvarDuplas(pin!, categoria.id, lista))}
              gerar={(formato, final, cabecas) => {
                const geradas = gerarChave(duplas.length, formato, final, cabecas);
                const folgas = geradas.filter((p) => p.chave === "vencedores" && p.rodada === 1 && p.numero === null).length;
                const espera = formato === "todas_jogam" && !cabecas && duplas.length % 2 === 1;
                const msg = `Gerar a chave com ${duplas.length} duplas?${folgas ? ` ${folgas} dupla(s) do topo da lista passam direto para a 2ª rodada.` : ""}${cabecas ? ` As ${cabecas} primeiras da lista são cabeças de chave e estreiam na 2ª rodada; as outras ${duplas.length - cabecas} jogam antes.` : ""}${espera ? " Como o número é ímpar, a dupla 1 da lista espera a 1ª rodada." : ""} Depois disso as duplas ficam travadas.`;
                if (!window.confirm(msg)) return;
                void executar(() => api.gerarChave(pin!, categoria.id, geradas), "Chave gerada!");
              }}
            />
          ) : calculo ? (
            <>
              {calculo.cls.encerrado && (
                <section className="tn-podium">
                  <span className="tn-trophy">🏆</span>
                  <p>CAMPEÃ • {categoria.nome.toUpperCase()}</p>
                  <h2>{nomeDupla(duplaPorId.get(calculo.cls.campea!))}</h2>
                  <div className="tn-podium-rest">
                    {calculo.cls.vice && <span>🥈 {nomeDupla(duplaPorId.get(calculo.cls.vice))}</span>}
                    {calculo.cls.terceira && <span>🥉 {nomeDupla(duplaPorId.get(calculo.cls.terceira))}</span>}
                  </div>
                </section>
              )}
              <div className="tn-tabs" role="tablist">
                {(["chave", "jogos", "duplas"] as Aba[]).map((item) => (
                  <button key={item} role="tab" aria-selected={aba === item} className={aba === item ? "active" : ""} onClick={() => setAba(item)}>
                    {item === "chave" ? "Chave" : item === "jogos" ? "Jogos" : "Duplas"}
                  </button>
                ))}
              </div>
              {aba === "chave" && <ChaveView calc={calculo.calc} derrotas={calculo.cls.derrotas} duplaPorId={duplaPorId} admin={admin} abrir={setJogoAberto} />}
              {aba === "jogos" && <JogosView calc={calculo.calc} duplaPorId={duplaPorId} admin={admin} abrir={setJogoAberto} />}
              {aba === "duplas" && <DuplasView duplas={duplas} cls={calculo.cls} />}
            </>
          ) : (
            <section className="tn-empty"><p>Carregando chave…</p></section>
          )}

          {admin && categoria && (
            <section className="tn-admin-tools">
              <span>Organizador • {categoria.nome}</span>
              <div>
                <button onClick={() => { setEditando({ id: categoria.id, nome: categoria.nome }); setModal("categoria"); }}>Renomear categoria</button>
                {categoria.status === "em_andamento" && (
                  <button className="danger" onClick={() => {
                    if (window.confirm(`Reiniciar a chave de ${categoria.nome}? Todos os resultados serão apagados e as duplas voltam a ser editáveis.`)) {
                      void executar(() => api.reiniciarChave(pin!, categoria.id), "Chave reiniciada.");
                    }
                  }}>Reiniciar chave</button>
                )}
                <button className="danger" onClick={() => {
                  if (window.confirm(`Excluir a categoria ${categoria.nome} com todas as duplas e jogos?`)) {
                    void executar(() => api.excluirCategoria(pin!, categoria.id), "Categoria excluída.").then(() => setCategoriaId(null));
                  }
                }}>Excluir categoria</button>
              </div>
            </section>
          )}
        </>
      )}

      <footer className="tn-footer">
        <span>CT VAI NA FITA</span>
        <p>Chave atualizada ao vivo. Compartilhe este link com os atletas.</p>
      </footer>

      {aviso && <div className="tn-toast" role="status">{aviso}</div>}

      {modal === "login" && (
        <LoginModal fechar={() => setModal(null)} entrar={async (valor) => {
          try {
            await api.verificarPin(valor);
            window.localStorage.setItem(PIN_KEY, valor);
            setPin(valor);
            setModal(null);
            mostrarAviso("Modo organizador ativado.");
          } catch (e) { return (e as Error).message; }
          return null;
        }} />
      )}

      {modal === "pin" && (
        <PinModal fechar={() => setModal(null)} salvar={async (novo) => {
          const ok = await executar(() => api.trocarPin(pin!, novo), "PIN alterado.");
          if (ok) { window.localStorage.setItem(PIN_KEY, novo); setPin(novo); setModal(null); }
        }} />
      )}

      {modal === "campeonato" && editando && (
        <FormModal
          titulo={editando.id ? "Editar campeonato" : "Novo campeonato"}
          campos={[
            { nome: "nome", rotulo: "Nome do campeonato", valor: editando.nome, placeholder: "Ex.: Copa CT Vai na Fita 2026" },
            { nome: "data", rotulo: "Data", valor: editando.data ?? "", tipo: "date" },
            { nome: "local", rotulo: "Local", valor: editando.local ?? "" },
          ]}
          excluir={editando.id ? () => {
            if (!window.confirm("Excluir este campeonato com todas as categorias, duplas e jogos?")) return;
            void executar(() => api.excluirCampeonato(pin!, editando.id!), "Campeonato excluído.").then(async () => {
              setModal(null); setCampeonatoId(null); setCategoriaId(null);
              await recarregarCampeonatos();
            });
          } : undefined}
          fechar={() => setModal(null)}
          salvar={async (v) => {
            if (!v.nome.trim()) return "Informe o nome.";
            const r = await executar(() => api.salvarCampeonato(pin!, { id: editando.id, nome: v.nome, data: v.data, local: v.local }), "Campeonato salvo.");
            if (r) { setModal(null); await recarregarCampeonatos(); if (r.id) setCampeonatoId(r.id); }
            return null;
          }}
        />
      )}

      {modal === "categoria" && editando && campeonato && (
        <FormModal
          titulo={editando.id ? "Renomear categoria" : "Nova categoria"}
          campos={[{ nome: "nome", rotulo: "Nome da categoria", valor: editando.nome, placeholder: "Ex.: Iniciante Masculino" }]}
          fechar={() => setModal(null)}
          salvar={async (v) => {
            if (!v.nome.trim()) return "Informe o nome.";
            const r = await executar(() => api.salvarCategoria(pin!, { id: editando.id, campeonato_id: campeonato.id, nome: v.nome }), "Categoria salva.");
            if (r) { setModal(null); if (r.id) setCategoriaId(r.id); }
            return null;
          }}
        />
      )}

      {jogoAberto && calculo && calculo.calc.get(jogoAberto) && (
        <ResultadoModal
          jogo={calculo.calc.get(jogoAberto)!}
          calc={calculo.calc}
          partidaId={partidas.find((p) => p.codigo === jogoAberto)!.id}
          duplaPorId={duplaPorId}
          salvando={salvando}
          fechar={() => setJogoAberto(null)}
          salvar={async (partidaId, vencedor, pa, pb, msg) => {
            const r = await executar(() => api.registrarResultado(pin!, partidaId, vencedor, pa, pb), msg);
            if (r) setJogoAberto(null);
          }}
        />
      )}
    </main>
  );
}

// ======================================================================
// Inscrições
// ======================================================================
function Inscricoes({ categoria, duplas, admin, salvando, salvar, gerar }: {
  categoria: Categoria; duplas: Dupla[]; admin: boolean; salvando: boolean;
  salvar: (lista: Pick<Dupla, "id" | "atleta1" | "atleta2">[]) => Promise<unknown>;
  gerar: (formato: Formato, final: TipoFinal, cabecas?: number) => void;
}) {
  const [a1, setA1] = useState("");
  const opcoes = opcoesDeCabecas(duplas.length);
  const [cabecas, setCabecas] = useState(0);
  const cabecasAtual = opcoes.includes(cabecas) ? cabecas : 0;
  const cabecasAuto = duplas.length >= 3 ? tamanhoDaChave(duplas.length) - duplas.length : 0;
  const cabecasEfetivas = cabecasAtual > 0 ? cabecasAtual : cabecasAuto;
  const [a2, setA2] = useState("");
  const lista = duplas.map(({ id, atleta1, atleta2 }) => ({ id, atleta1, atleta2 }));

  async function adicionar(e: FormEvent) {
    e.preventDefault();
    if (!a1.trim() || !a2.trim()) return;
    await salvar([...lista, { id: crypto.randomUUID(), atleta1: a1.trim(), atleta2: a2.trim() }]);
    setA1(""); setA2("");
    document.getElementById("tn-atleta1")?.focus();
  }
  function mover(i: number, d: -1 | 1) {
    const j = i + d;
    if (j < 0 || j >= lista.length) return;
    const nova = [...lista];
    [nova[i], nova[j]] = [nova[j], nova[i]];
    void salvar(nova);
  }
  function sortear() {
    const nova = [...lista];
    for (let i = nova.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [nova[i], nova[j]] = [nova[j], nova[i]];
    }
    void salvar(nova);
  }

  return (
    <section className="tn-grid">
      {admin && (
        <div className="tn-panel">
          <div className="tn-panel-head"><span className="tn-step">1</span><div><h2>Adicionar dupla</h2><p>{categoria.nome}</p></div></div>
          <form className="tn-form" onSubmit={adicionar}>
            <label>Atleta 1<input id="tn-atleta1" value={a1} onChange={(e) => setA1(e.target.value)} placeholder="Nome do atleta" autoComplete="off" /></label>
            <label>Atleta 2<input value={a2} onChange={(e) => setA2(e.target.value)} placeholder="Nome do parceiro(a)" autoComplete="off" /></label>
            <button className="tn-primary" type="submit" disabled={salvando || !a1.trim() || !a2.trim()}>Adicionar dupla</button>
          </form>
        </div>
      )}
      <div className="tn-panel">
        <div className="tn-panel-head">
          <span className="tn-step">{admin ? 2 : "📋"}</span>
          <div><h2>Duplas inscritas ({duplas.length})</h2><p>{admin ? "A ordem define os cabeças de chave. Use as setas ou sorteie." : "A chave ainda não foi gerada."}</p></div>
        </div>
        {duplas.length ? (
          <ol className="tn-seed-list">
            {duplas.map((d, i) => (
              <li key={d.id}>
                <span className="tn-seed">{i + 1}</span>
                <strong>{nomeDupla(d)}</strong>
                {i < cabecasEfetivas && <em className="tn-cabeca">Cabeça de chave</em>}
                {admin && (
                  <div className="tn-seed-actions">
                    <button onClick={() => mover(i, -1)} disabled={i === 0 || salvando} aria-label="Subir">↑</button>
                    <button onClick={() => mover(i, 1)} disabled={i === duplas.length - 1 || salvando} aria-label="Descer">↓</button>
                    <button className="remove" disabled={salvando} onClick={() => { if (window.confirm(`Remover ${nomeDupla(d)}?`)) void salvar(lista.filter((x) => x.id !== d.id)); }} aria-label="Remover">×</button>
                  </div>
                )}
              </li>
            ))}
          </ol>
        ) : <div className="tn-empty-small">Nenhuma dupla cadastrada ainda.</div>}
        {admin && (
          <>
            <div className="tn-format">
              <span>Chaveamento</span>
              <label className="on">
                <input type="radio" name="formato" checked readOnly />
                <div>
                  <strong>Padrão Challonge</strong>
                  <small>
                    {cabecasAtual > 0
                      ? `As ${cabecasAtual} primeiras da lista (cabeças de chave) estreiam na 2ª rodada e as outras ${duplas.length - cabecasAtual} jogam antes.`
                      : "A chave fecha em 4, 8, 16 ou 32. Se faltar dupla, as primeiras da lista (cabeças de chave) estreiam na 2ª rodada. Ex.: com 12, as 4 primeiras esperam e 8 jogam a 1ª rodada."}
                  </small>
                </div>
              </label>
            </div>
            {duplas.length >= 3 && (
              <div className="tn-format">
                <span>Cabeças de chave</span>
                <label className="tn-cabecas-escolha">
                  <div>
                    <strong>Quantas duplas esperam a 1ª rodada?</strong>
                    <small>As primeiras da lista são as cabeças de chave (use as setas ↑ ↓ para escolher quais).</small>
                    <select value={cabecasAtual} onChange={(e) => setCabecas(Number(e.target.value))}>
                      <option value={0}>Automático: {cabecasAuto} cabeça(s), {duplas.length - cabecasAuto} jogam antes</option>
                      {opcoes.filter((c) => c !== cabecasAuto).map((c) => <option key={c} value={c}>{c} cabeça(s) de chave, {duplas.length - c} jogam antes</option>)}
                    </select>
                  </div>
                </label>
              </div>
            )}
            <div className="tn-actions">
              <button className="tn-secondary" onClick={sortear} disabled={duplas.length < 2 || salvando}>🎲 Sortear ordem</button>
              <button className="tn-dark" onClick={() => gerar(cabecasAtual > 0 ? "todas_jogam" : "cabecas_de_chave", "jogo_unico", cabecasAtual > 0 ? cabecasAtual : undefined)} disabled={duplas.length < 2 || salvando}>Gerar chave com {duplas.length} duplas →</button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}

// ======================================================================
// Chave
// ======================================================================
function Vidas({ derrotas }: { derrotas: number }) {
  return (
    <span className="tn-lives" title={`${2 - derrotas} vida(s)`}>
      <i className={derrotas >= 1 ? "lost" : ""} /><i className={derrotas >= 2 ? "lost" : ""} />
    </span>
  );
}

function LinhaDupla({ vaga, rotulo, duplaPorId, vencedor, placar, derrotas }: {
  vaga: Vaga; rotulo: string; duplaPorId: Map<string, Dupla>; vencedor: boolean | null; placar: number | null;
  derrotas?: Map<string, number>;
}) {
  if (vaga.tipo !== "dupla") {
    return <div className="tn-slot pending"><span>{vaga.tipo === "folga" ? "Folga" : rotulo}</span></div>;
  }
  const dupla = duplaPorId.get(vaga.id);
  return (
    <div className={`tn-slot ${vencedor === true ? "win" : vencedor === false ? "lose" : ""}`}>
      {derrotas && <Vidas derrotas={derrotas.get(vaga.id) ?? 0} />}
      <strong>{nomeDupla(dupla)}</strong>
      {placar !== null && <b className="tn-score">{placar}</b>}
    </div>
  );
}

function CartaoJogo({ jogo, calc, duplaPorId, admin, abrir, derrotas }: {
  jogo: PartidaCalculada; calc: Map<string, PartidaCalculada>; duplaPorId: Map<string, Dupla>;
  admin: boolean; abrir: (codigo: string) => void; derrotas?: Map<string, number>;
}) {
  if (jogo.estado === "folga") {
    // Folga não é jogo: ocupa o espaço (para alinhar a chave), mas fica invisível.
    return <div className="tn-match tn-bye-ghost" aria-hidden="true" />;
  }
  if (jogo.estado === "nao_necessaria") {
    return (
      <div className="tn-match tn-bye">
        <span className="tn-match-label">JOGO {jogo.numero} • DESEMPATE</span>
        <div className="tn-slot pending"><span>Não foi necessário: a campeã dos vencedores ganhou a final.</span></div>
      </div>
    );
  }
  const clicavel = admin && (jogo.estado === "pronta" || jogo.estado === "concluida");
  const concluida = jogo.estado === "concluida";
  const venceuA = concluida ? jogo.vencedor_id === (jogo.a.tipo === "dupla" ? jogo.a.id : "") : null;
  const conteudo = (
    <>
      <span className="tn-match-label">
        JOGO {jogo.numero}
        {jogo.estado === "pronta" && <em className="tn-badge ready">pode jogar</em>}
        {concluida && <em className="tn-badge done">encerrado</em>}
      </span>
      <LinhaDupla vaga={jogo.a} rotulo={rotuloDaFonte(jogo.fonte_a, calc)} duplaPorId={duplaPorId} vencedor={venceuA} placar={concluida ? jogo.placar_a : null} derrotas={derrotas} />
      <LinhaDupla vaga={jogo.b} rotulo={rotuloDaFonte(jogo.fonte_b, calc)} duplaPorId={duplaPorId} vencedor={venceuA === null ? null : !venceuA} placar={concluida ? jogo.placar_b : null} derrotas={derrotas} />
      {clicavel && <small>{concluida ? "Toque para editar" : "Toque para lançar o resultado"}</small>}
    </>
  );
  return clicavel
    ? <button className={`tn-match ${jogo.estado}`} onClick={() => abrir(jogo.codigo)}>{conteudo}</button>
    : <div className={`tn-match ${jogo.estado}`}>{conteudo}</div>;
}

function tituloDaRodada(todos: PartidaCalculada[], chave: Chave, rodada: number): string {
  const jogos = todos.filter((j) => j.chave === chave);
  if (jogos.length === 0) return nomeDaRodada(chave, rodada, rodada);
  const total = Math.max(...jogos.map((j) => j.rodada));
  if (chave === "perdedores") {
    // conta só as fases que têm jogo de verdade
    const visiveis = [...new Set(jogos.filter((j) => j.estado !== "folga").map((j) => j.rodada))].sort((a, b) => a - b);
    return `Perdedores fase ${visiveis.indexOf(rodada) + 1}`;
  }
  return nomeDaRodada(chave, rodada, total);
}

// Medidas do desenho da chave (iguais ao Challonge: cartões compactos ligados por linhas)
const CARTAO_L = 206;
const COL_L = 252;
const CARTAO_A = 48;
const PASSO = 64;
const CAB_A = 26;
const MARGEM = 30; // espaço à esquerda para o número dos jogos da 1ª coluna

type Posicionado = { jogo: PartidaCalculada; col: number; y: number; origens: Posicionado[] };

/** Acha o jogo real (não-folga) de onde vem uma vaga, atravessando folgas. */
function origemReal(fonte: PartidaCalculada["fonte_a"], calc: Map<string, PartidaCalculada>, chave: Chave): PartidaCalculada | null {
  if (fonte.tipo !== "vencedor") return null;
  const origem = calc.get(fonte.codigo);
  if (!origem || origem.chave !== chave) return null;
  if (origem.estado === "folga") {
    const real = origem.a.tipo === "folga" ? origem.fonte_b : origem.fonte_a;
    return origemReal(real, calc, chave);
  }
  return origem;
}

function montarSecao(colunas: PartidaCalculada[][], calc: Map<string, PartidaCalculada>, chave: Chave): Posicionado[] {
  const porCodigo = new Map<string, Posicionado>();
  const todos: Posicionado[] = [];
  // Para as linhas não se cruzarem, os jogos que alimentam o mesmo jogo ficam um ao lado do outro:
  // ordena cada coluna, da direita para a esquerda, pela posição relativa do jogo que ela alimenta.
  const destinoDe = new Map<string, string>();
  colunas.forEach((jogos) => jogos.forEach((jogo) => {
    [jogo.fonte_a, jogo.fonte_b].forEach((f) => {
      const o = origemReal(f, calc, chave);
      if (o) destinoDe.set(o.codigo, jogo.codigo);
    });
  }));
  const relativa = new Map<string, number>();
  const ordemDasColunas: PartidaCalculada[][] = colunas.map((j) => [...j].sort((x, y) => x.posicao - y.posicao));
  for (let col = ordemDasColunas.length - 1; col >= 0; col -= 1) {
    const jogos = ordemDasColunas[col];
    const chaveDe = (j: PartidaCalculada) => {
      const d = destinoDe.get(j.codigo);
      return d !== undefined && relativa.has(d) ? relativa.get(d)! : Infinity;
    };
    const base = new Map(jogos.map((j, i) => [j.codigo, i]));
    jogos.sort((x, y) => (chaveDe(x) === chaveDe(y) ? base.get(x.codigo)! - base.get(y.codigo)! : chaveDe(x) - chaveDe(y)));
    jogos.forEach((j, i) => relativa.set(j.codigo, (i + 0.5) / jogos.length));
  }
  ordemDasColunas.forEach((ordenados, col) => {
    const itens = ordenados.map((jogo) => {
      const origens = [jogo.fonte_a, jogo.fonte_b]
        .map((f) => origemReal(f, calc, chave))
        .filter((o): o is PartidaCalculada => o !== null && porCodigo.has(o.codigo))
        .map((o) => porCodigo.get(o.codigo)!);
      return { jogo, col, origens, y: origens.length ? origens.reduce((t, o) => t + o.y, 0) / origens.length : NaN };
    });
    let anterior = -Infinity;
    itens.forEach((item) => {
      if (Number.isNaN(item.y)) item.y = anterior === -Infinity ? 0 : anterior + PASSO;
      if (item.y < anterior + PASSO) item.y = anterior + PASSO;
      anterior = item.y;
      porCodigo.set(item.jogo.codigo, item);
      todos.push(item);
    });
  });
  return todos;
}

function CartaoCompacto({ item, calc, duplaPorId, admin, abrir }: {
  item: Posicionado; calc: Map<string, PartidaCalculada>; duplaPorId: Map<string, Dupla>;
  admin: boolean; abrir: (codigo: string) => void;
}) {
  const jogo = item.jogo;
  const concluida = jogo.estado === "concluida";
  const clicavel = admin && (jogo.estado === "pronta" || jogo.estado === "concluida");
  const lado = (vaga: Vaga, fonte: PartidaCalculada["fonte_a"], ganhou: boolean | null, placar: number | null) => {
    if (vaga.tipo !== "dupla") {
      return (
        <div className="tc-slot vazio">
          <i className="tc-seed" />
          <span className="tc-nome">{vaga.tipo === "folga" ? "Folga" : rotuloDaFonte(fonte, calc)}</span>
          <b className="tc-placar" />
        </div>
      );
    }
    const dupla = duplaPorId.get(vaga.id);
    return (
      <div className={`tc-slot ${ganhou === true ? "ganhou" : ganhou === false ? "perdeu" : ""}`}>
        <i className="tc-seed">{dupla?.seed ?? ""}</i>
        <span className="tc-nome" title={nomeDupla(dupla)}>{nomeDupla(dupla)}</span>
        <b className="tc-placar">{concluida ? (placar ?? (ganhou ? "✓" : "")) : ""}</b>
      </div>
    );
  };
  const venceuA = concluida ? jogo.vencedor_id === (jogo.a.tipo === "dupla" ? jogo.a.id : "") : null;
  const conteudo = (
    <>
      {lado(jogo.a, jogo.fonte_a, venceuA, jogo.placar_a)}
      {lado(jogo.b, jogo.fonte_b, venceuA === null ? null : !venceuA, jogo.placar_b)}
    </>
  );
  const estilo = { left: item.col * COL_L + MARGEM, top: item.y - CARTAO_A / 2 };
  const classe = `tc-cartao ${jogo.estado}`;
  if (jogo.estado === "nao_necessaria") {
    return <div className={`${classe} sem-jogo`} style={estilo}><span>Jogo {jogo.numero}: não foi necessário</span></div>;
  }
  return clicavel
    ? <button className={classe} style={estilo} onClick={() => abrir(jogo.codigo)}>{conteudo}</button>
    : <div className={classe} style={estilo}>{conteudo}</div>;
}

function SecaoDesenhada({ titulos, itens, calc, duplaPorId, admin, abrir }: {
  titulos: string[]; itens: Posicionado[]; calc: Map<string, PartidaCalculada>; duplaPorId: Map<string, Dupla>;
  admin: boolean; abrir: (codigo: string) => void;
}) {
  const minY = Math.min(...itens.map((i) => i.y));
  const deslocados = itens.map((i) => ({ ...i, y: i.y - minY + CARTAO_A / 2 + 4 }));
  const mapa = new Map(deslocados.map((i) => [i.jogo.codigo, i]));
  const altura = Math.max(...deslocados.map((i) => i.y)) + CARTAO_A / 2 + 8;
  const largura = titulos.length * COL_L + MARGEM;
  const vertical = (col: number) => col * COL_L - 30;
  return (
    <div className="tc-secao" style={{ width: largura }}>
      <div className="tc-cabecas">
        {titulos.map((t, i) => <div key={i} style={{ width: COL_L - 2 + (i === 0 ? MARGEM : 0) }}>{t}</div>)}
      </div>
      <div className="tc-area" style={{ height: altura, width: largura }}>
        <svg width={largura} height={altura} className="tc-linhas" aria-hidden="true">
          <g transform={`translate(${MARGEM},0)`}>
          {deslocados.map((it) => {
            const v = vertical(it.col);
            const origens = it.origens.map((o) => mapa.get(o.jogo.codigo)!).filter(Boolean);
            if (!origens.length) return null;
            const saidaX = (o: Posicionado) => o.col * COL_L + CARTAO_L;
            const ys = [...origens.map((o) => o.y), it.y];
            return (
              <g key={it.jogo.codigo}>
                {origens.map((o) => <line key={o.jogo.codigo} x1={saidaX(o)} y1={o.y} x2={v} y2={o.y} />)}
                <line x1={v} y1={Math.min(...ys)} x2={v} y2={Math.max(...ys)} />
                <line x1={v} y1={it.y} x2={v + 8} y2={it.y} />
              </g>
            );
          })}
          {deslocados.map((it) => {
            const tem = it.origens.length > 0;
            const x = tem ? it.col * COL_L - 6 : it.col * COL_L - 6;
            return <text key={`n${it.jogo.codigo}`} x={x} y={it.y + 4} textAnchor="end">{it.jogo.numero ?? ""}</text>;
          })}
          </g>
        </svg>
        {deslocados.map((it) => (
          <CartaoCompacto key={it.jogo.codigo} item={it} calc={calc} duplaPorId={duplaPorId} admin={admin} abrir={abrir} />
        ))}
      </div>
    </div>
  );
}

function ChaveView({ calc, duplaPorId, admin, abrir }: {
  calc: Map<string, PartidaCalculada>; derrotas?: Map<string, number>; duplaPorId: Map<string, Dupla>;
  admin: boolean; abrir: (codigo: string) => void;
}) {
  const todos = [...calc.values()];
  const reais = (chave: Chave) => todos.filter((j) => j.chave === chave && j.estado !== "folga");
  const rodadasDe = (jogos: PartidaCalculada[]) => [...new Set(jogos.map((j) => j.rodada))].sort((a, b) => a - b);

  // Vencedores: rodadas + Final (como última coluna, igual ao Challonge)
  const v = reais("vencedores");
  const f = reais("final");
  const finais = f.filter((j) => j.codigo !== "T3");
  const t3 = f.filter((j) => j.codigo === "T3");
  const colV = [...rodadasDe(v).map((r) => v.filter((j) => j.rodada === r)), ...rodadasDe(finais).map((r) => finais.filter((j) => j.rodada === r))];
  const titulosV = [
    ...rodadasDe(v).map((r) => tituloDaRodada(todos, "vencedores", r)),
    ...rodadasDe(finais).map((r) => tituloDaRodada(todos, "final", r)),
  ];
  // Perdedores: fases + disputa de 3º lugar
  const p = reais("perdedores");
  const colP = [...rodadasDe(p).map((r) => p.filter((j) => j.rodada === r)), ...t3.map((j) => [j])];
  const titulosP = [...rodadasDe(p).map((r) => tituloDaRodada(todos, "perdedores", r)), ...t3.map(() => "Disputa de 3º lugar")];

  const itensV = montarSecao(colV, calc, "vencedores");
  // a Final nasce na chave "final": liga ao último jogo dos vencedores
  const lig = new Map(itensV.map((i) => [i.jogo.codigo, i]));
  itensV.forEach((i) => {
    if (i.jogo.chave !== "final") return;
    i.origens = [i.jogo.fonte_a, i.jogo.fonte_b]
      .map((fonte) => origemReal(fonte, calc, "vencedores"))
      .filter((o): o is PartidaCalculada => o !== null && lig.has(o.codigo))
      .map((o) => lig.get(o.codigo)!);
    if (i.origens.length) i.y = i.origens.reduce((t, o) => t + o.y, 0) / i.origens.length;
  });
  const itensP = montarSecao(colP, calc, "perdedores");
  const ultimaP = itensP.filter((i) => i.jogo.chave === "perdedores").sort((x, y) => y.col - x.col)[0];
  itensP.forEach((i) => { if (i.jogo.codigo === "T3" && ultimaP) i.y = ultimaP.y; });

  return (
    <section className="tn-bracket tc">
      <p className="tc-dica">Arraste para o lado para ver todas as rodadas</p>
      <div className="tc-painel">
        <div className="tn-scroll">
          {itensV.length > 0 && <SecaoDesenhada titulos={titulosV} itens={itensV} calc={calc} duplaPorId={duplaPorId} admin={admin} abrir={abrir} />}
          {itensP.length > 0 && <SecaoDesenhada titulos={titulosP} itens={itensP} calc={calc} duplaPorId={duplaPorId} admin={admin} abrir={abrir} />}
        </div>
      </div>
    </section>
  );
}

// ======================================================================
// Jogos (lista para operar na quadra)
// ======================================================================
function JogosView({ calc, duplaPorId, admin, abrir }: {
  calc: Map<string, PartidaCalculada>; duplaPorId: Map<string, Dupla>; admin: boolean;
  abrir: (codigo: string) => void;
}) {
  const todos = [...calc.values()];
  const jogos = [...calc.values()].filter((j) => j.numero !== null).sort((a, b) => a.numero! - b.numero!);
  const grupos: { titulo: string; itens: PartidaCalculada[] }[] = [
    { titulo: "Prontos para jogar", itens: jogos.filter((j) => j.estado === "pronta") },
    { titulo: "Aguardando jogos anteriores", itens: jogos.filter((j) => j.estado === "aguardando") },
    { titulo: "Encerrados", itens: jogos.filter((j) => j.estado === "concluida").reverse() },
  ];
  const nome = (v: Vaga, fonte: PartidaCalculada["fonte_a"]) => (v.tipo === "dupla" ? nomeDupla(duplaPorId.get(v.id)) : rotuloDaFonte(fonte, calc));
  return (
    <section className="tn-games">
      {grupos.map((g) => g.itens.length > 0 && (
        <div key={g.titulo} className="tn-games-group">
          <h2>{g.titulo} <span>{g.itens.length}</span></h2>
          {g.itens.map((j) => {
            const conteudo = (
              <>
                <span className="tn-game-num">{j.numero}</span>
                <div className="tn-game-body">
                  <span className="tn-game-meta">{nomeChave[j.chave]} • {tituloDaRodada(todos, j.chave, j.rodada)}</span>
                  <div className={j.estado === "concluida" && j.vencedor_id && j.a.tipo === "dupla" && j.vencedor_id === j.a.id ? "w" : ""}>
                    {nome(j.a, j.fonte_a)} {j.estado === "concluida" && j.placar_a !== null && <b>{j.placar_a}</b>}
                  </div>
                  <div className={j.estado === "concluida" && j.vencedor_id && j.b.tipo === "dupla" && j.vencedor_id === j.b.id ? "w" : ""}>
                    {nome(j.b, j.fonte_b)} {j.estado === "concluida" && j.placar_b !== null && <b>{j.placar_b}</b>}
                  </div>
                </div>
              </>
            );
            const clicavel = admin && (j.estado === "pronta" || j.estado === "concluida");
            return clicavel
              ? <button key={j.codigo} className={`tn-game ${j.estado}`} onClick={() => abrir(j.codigo)}>{conteudo}<span className="tn-chevron">›</span></button>
              : <div key={j.codigo} className={`tn-game ${j.estado}`}>{conteudo}</div>;
          })}
        </div>
      ))}
    </section>
  );
}

// ======================================================================
// Situação das duplas
// ======================================================================
function DuplasView({ duplas, cls }: { duplas: Dupla[]; cls: ReturnType<typeof classificar> }) {
  const lista = [...duplas].sort((a, b) => {
    const pos = (d: Dupla) => (d.id === cls.campea ? 0 : d.id === cls.vice ? 1 : d.id === cls.terceira ? 2 : 3);
    const ea = cls.eliminadaNoJogo.get(a.id) ?? Infinity;
    const eb = cls.eliminadaNoJogo.get(b.id) ?? Infinity;
    return pos(a) - pos(b) || eb - ea || (cls.derrotas.get(a.id) ?? 0) - (cls.derrotas.get(b.id) ?? 0) || a.seed - b.seed;
  });
  return (
    <section className="tn-panel tn-standings">
      {lista.map((d) => {
        const derrotas = cls.derrotas.get(d.id) ?? 0;
        const status = d.id === cls.campea ? ["🏆 Campeã", "gold"]
          : d.id === cls.vice ? ["🥈 Vice", "silver"]
          : d.id === cls.terceira ? ["🥉 3º lugar", "bronze"]
          : derrotas >= 2 ? [`Eliminada no jogo ${cls.eliminadaNoJogo.get(d.id) ?? ""}`, "out"]
          : derrotas === 1 ? ["1 vida", "warning"] : ["2 vidas", "safe"];
        return (
          <div key={d.id} className={derrotas >= 2 && !status[1].match(/silver|bronze/) ? "out" : ""}>
            <span className="tn-seed">{d.seed}</span>
            <strong>{nomeDupla(d)}</strong>
            <Vidas derrotas={Math.min(derrotas, 2)} />
            <span className={`tn-status ${status[1]}`}>{status[0]}</span>
          </div>
        );
      })}
    </section>
  );
}

// ======================================================================
// Modais
// ======================================================================
function Modal({ titulo, fechar, children }: { titulo: string; fechar: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && fechar();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [fechar]);
  return (
    <div className="tn-modal-bg" onClick={fechar}>
      <div className="tn-modal" role="dialog" aria-modal="true" aria-label={titulo} onClick={(e) => e.stopPropagation()}>
        <div className="tn-modal-head"><h2>{titulo}</h2><button onClick={fechar} aria-label="Fechar">×</button></div>
        {children}
      </div>
    </div>
  );
}

function LoginModal({ fechar, entrar }: { fechar: () => void; entrar: (pin: string) => Promise<string | null> }) {
  const [valor, setValor] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  return (
    <Modal titulo="Entrar como organizador" fechar={fechar}>
      <form className="tn-form" onSubmit={async (e) => { e.preventDefault(); setOcupado(true); setMsg(await entrar(valor)); setOcupado(false); }}>
        <label>PIN do organizador<input type="password" inputMode="text" autoFocus value={valor} onChange={(e) => setValor(e.target.value)} /></label>
        {msg && <p className="tn-form-error">{msg}</p>}
        <button className="tn-primary" disabled={!valor || ocupado}>{ocupado ? "Verificando…" : "Entrar"}</button>
        <p className="tn-form-note">Só o organizador cadastra duplas e lança resultados. Os atletas acompanham sem senha.</p>
      </form>
    </Modal>
  );
}

function PinModal({ fechar, salvar }: { fechar: () => void; salvar: (novo: string) => Promise<void> }) {
  const [novo, setNovo] = useState("");
  const [conf, setConf] = useState("");
  return (
    <Modal titulo="Trocar PIN do organizador" fechar={fechar}>
      <form className="tn-form" onSubmit={(e) => { e.preventDefault(); void salvar(novo); }}>
        <label>Novo PIN (mínimo 6 caracteres)<input type="password" value={novo} onChange={(e) => setNovo(e.target.value)} autoFocus /></label>
        <label>Repita o novo PIN<input type="password" value={conf} onChange={(e) => setConf(e.target.value)} /></label>
        {conf && novo !== conf && <p className="tn-form-error">Os PINs não conferem.</p>}
        <button className="tn-primary" disabled={novo.length < 6 || novo !== conf}>Salvar novo PIN</button>
      </form>
    </Modal>
  );
}

function FormModal({ titulo, campos, fechar, salvar, excluir }: {
  titulo: string;
  campos: { nome: string; rotulo: string; valor: string; tipo?: string; placeholder?: string }[];
  fechar: () => void;
  salvar: (valores: Record<string, string>) => Promise<string | null>;
  excluir?: () => void;
}) {
  const [valores, setValores] = useState<Record<string, string>>(Object.fromEntries(campos.map((c) => [c.nome, c.valor])));
  const [msg, setMsg] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  return (
    <Modal titulo={titulo} fechar={fechar}>
      <form className="tn-form" onSubmit={async (e) => { e.preventDefault(); setOcupado(true); setMsg(await salvar(valores)); setOcupado(false); }}>
        {campos.map((c, i) => (
          <label key={c.nome}>{c.rotulo}
            <input type={c.tipo || "text"} autoFocus={i === 0} placeholder={c.placeholder} value={valores[c.nome]} onChange={(e) => setValores({ ...valores, [c.nome]: e.target.value })} />
          </label>
        ))}
        {msg && <p className="tn-form-error">{msg}</p>}
        <button className="tn-primary" disabled={ocupado}>{ocupado ? "Salvando…" : "Salvar"}</button>
        {excluir && <button type="button" className="tn-link-danger" onClick={excluir}>Excluir campeonato</button>}
      </form>
    </Modal>
  );
}

function ResultadoModal({ jogo, calc, partidaId, duplaPorId, salvando, fechar, salvar }: {
  jogo: PartidaCalculada; calc: Map<string, PartidaCalculada>; partidaId: string; duplaPorId: Map<string, Dupla>;
  salvando: boolean; fechar: () => void;
  salvar: (partidaId: string, vencedor: string | null, pa: number | null, pb: number | null, msg: string) => Promise<void>;
}) {
  const [pa, setPa] = useState(jogo.placar_a?.toString() ?? "");
  const [pb, setPb] = useState(jogo.placar_b?.toString() ?? "");
  if (jogo.a.tipo !== "dupla" || jogo.b.tipo !== "dupla") return null;
  const a = duplaPorId.get(jogo.a.id)!;
  const b = duplaPorId.get(jogo.b.id)!;
  const bloqueios = dependentesComResultado(jogo.codigo, calc);
  const travado = bloqueios.length > 0;
  const num = (v: string) => (v.trim() === "" ? null : Math.max(0, Math.round(Number(v))));
  const sugestao = num(pa) !== null && num(pb) !== null && num(pa) !== num(pb) ? (num(pa)! > num(pb)! ? a.id : b.id) : null;

  return (
    <Modal titulo={`Jogo ${jogo.numero} — ${nomeChave[jogo.chave]}`} fechar={fechar}>
      <div className="tn-result">
        <p className="tn-form-note">Placar é opcional. Toque em quem venceu para gravar.</p>
        {[{ d: a, v: pa, set: setPa }, { d: b, v: pb, set: setPb }].map(({ d, v, set }) => (
          <div key={d.id} className={`tn-result-row ${jogo.vencedor_id === d.id ? "current" : ""}`}>
            <strong>{nomeDupla(d)}</strong>
            <input type="number" inputMode="numeric" min={0} placeholder="pts" value={v} onChange={(e) => set(e.target.value)} aria-label={`Pontos de ${nomeDupla(d)}`} />
            <button
              className={sugestao === d.id ? "tn-primary" : "tn-secondary"}
              disabled={salvando || (travado && jogo.vencedor_id !== d.id)}
              onClick={() => void salvar(partidaId, d.id, num(pa), num(pb), `Vitória de ${nomeDupla(d)} registrada.`)}
            >
              {jogo.vencedor_id === d.id ? "Salvar" : "Venceu"}
            </button>
          </div>
        ))}
        {travado && (
          <p className="tn-form-error">
            O resultado deste jogo já levou duplas para o jogo {bloqueios.map((j) => j.numero).join(", ")}. Para trocar o vencedor, desfaça antes esse(s) jogo(s). O placar pode ser corrigido.
          </p>
        )}
        {jogo.vencedor_id && !travado && (
          <button className="tn-link-danger" disabled={salvando} onClick={() => void salvar(partidaId, null, null, null, "Resultado desfeito.")}>
            Desfazer resultado
          </button>
        )}
      </div>
    </Modal>
  );
}
