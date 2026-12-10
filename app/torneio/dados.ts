import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Chave, Fonte, PartidaBase } from "./bracket";

export interface Campeonato { id: string; nome: string; data: string | null; local: string | null; created_at: string }
export interface Categoria { id: string; campeonato_id: string; nome: string; ordem: number; status: "inscricoes" | "em_andamento" }
export interface Dupla { id: string; categoria_id: string; atleta1: string; atleta2: string; seed: number }
export interface Partida {
  id: string; categoria_id: string; codigo: string; chave: Chave; rodada: number; posicao: number;
  numero: number | null; fonte_a: Fonte; fonte_b: Fonte;
  vencedor_id: string | null; placar_a: number | null; placar_b: number | null;
}

let cliente: SupabaseClient | null = null;

export function supabase(): SupabaseClient {
  if (cliente) return cliente;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const chave = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !chave) throw new Error("Banco de dados não configurado (NEXT_PUBLIC_SUPABASE_URL/ANON_KEY).");
  cliente = createClient(url, chave, { auth: { persistSession: false } });
  return cliente;
}

export async function carregarCampeonatos(): Promise<Campeonato[]> {
  const { data, error } = await supabase().from("campeonatos").select("*")
    .order("data", { ascending: false, nullsFirst: false }).order("created_at", { ascending: false });
  if (error) throw error;
  return data as Campeonato[];
}

export async function carregarCampeonato(campeonatoId: string) {
  const db = supabase();
  const { data: categorias, error: e1 } = await db.from("categorias").select("*")
    .eq("campeonato_id", campeonatoId).order("ordem").order("created_at");
  if (e1) throw e1;
  const ids = (categorias as Categoria[]).map((c) => c.id);
  if (!ids.length) return { categorias: [] as Categoria[], duplas: [] as Dupla[], partidas: [] as Partida[] };
  const [{ data: duplas, error: e2 }, { data: partidas, error: e3 }] = await Promise.all([
    db.from("duplas").select("*").in("categoria_id", ids).order("seed"),
    db.from("partidas").select("*").in("categoria_id", ids),
  ]);
  if (e2) throw e2;
  if (e3) throw e3;
  return { categorias: categorias as Categoria[], duplas: duplas as Dupla[], partidas: partidas as Partida[] };
}

type Resposta = { ok: boolean; erro?: string; id?: string };

async function rpc(nome: string, args: Record<string, unknown>): Promise<Resposta> {
  const { data, error } = await supabase().rpc(nome, args);
  if (error) throw new Error(error.message);
  const resposta = data as Resposta;
  if (!resposta?.ok) throw new Error(resposta?.erro || "Não foi possível salvar.");
  return resposta;
}

export const api = {
  verificarPin: (pin: string) => rpc("verificar_pin", { p_pin: pin }),
  trocarPin: (pin: string, novo: string) => rpc("admin_trocar_pin", { p_pin: pin, p_novo: novo }),
  salvarCampeonato: (pin: string, c: { id?: string | null; nome: string; data?: string | null; local?: string | null }) =>
    rpc("admin_salvar_campeonato", { p_pin: pin, p_id: c.id ?? null, p_nome: c.nome, p_data: c.data || null, p_local: c.local || null }),
  excluirCampeonato: (pin: string, id: string) => rpc("admin_excluir_campeonato", { p_pin: pin, p_id: id }),
  salvarCategoria: (pin: string, c: { id?: string | null; campeonato_id: string; nome: string }) =>
    rpc("admin_salvar_categoria", { p_pin: pin, p_id: c.id ?? null, p_campeonato_id: c.campeonato_id, p_nome: c.nome }),
  excluirCategoria: (pin: string, id: string) => rpc("admin_excluir_categoria", { p_pin: pin, p_id: id }),
  salvarDuplas: (pin: string, categoriaId: string, duplas: Pick<Dupla, "id" | "atleta1" | "atleta2">[]) =>
    rpc("admin_salvar_duplas", { p_pin: pin, p_categoria_id: categoriaId, p_duplas: duplas }),
  gerarChave: (pin: string, categoriaId: string, partidas: PartidaBase[]) =>
    rpc("admin_gerar_chave", { p_pin: pin, p_categoria_id: categoriaId, p_partidas: partidas }),
  reiniciarChave: (pin: string, categoriaId: string) => rpc("admin_reiniciar_chave", { p_pin: pin, p_categoria_id: categoriaId }),
  registrarResultado: (pin: string, partidaId: string, vencedorId: string | null, placarA: number | null, placarB: number | null) =>
    rpc("admin_registrar_resultado", { p_pin: pin, p_partida_id: partidaId, p_vencedor_id: vencedorId, p_placar_a: placarA, p_placar_b: placarB }),
};
