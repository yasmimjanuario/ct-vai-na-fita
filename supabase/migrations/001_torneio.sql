-- Sistema de campeonatos de futevôlei do CT Vai na Fita
-- Dupla eliminação: chave de vencedores, chave de perdedores e final.
-- Leitura pública; escrita somente por funções que exigem o PIN do organizador.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.campeonatos (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(trim(nome)) > 0),
  data date,
  local text,
  created_at timestamptz not null default now()
);

create table if not exists public.categorias (
  id uuid primary key default gen_random_uuid(),
  campeonato_id uuid not null references public.campeonatos(id) on delete cascade,
  nome text not null check (length(trim(nome)) > 0),
  ordem int not null default 0,
  status text not null default 'inscricoes' check (status in ('inscricoes', 'em_andamento')),
  created_at timestamptz not null default now()
);
create index if not exists categorias_campeonato_idx on public.categorias(campeonato_id);

create table if not exists public.duplas (
  id uuid primary key default gen_random_uuid(),
  categoria_id uuid not null references public.categorias(id) on delete cascade,
  atleta1 text not null check (length(trim(atleta1)) > 0),
  atleta2 text not null check (length(trim(atleta2)) > 0),
  seed int not null,
  created_at timestamptz not null default now()
);
create index if not exists duplas_categoria_idx on public.duplas(categoria_id);

create table if not exists public.partidas (
  id uuid primary key default gen_random_uuid(),
  categoria_id uuid not null references public.categorias(id) on delete cascade,
  codigo text not null,
  chave text not null check (chave in ('vencedores', 'perdedores', 'final')),
  rodada int not null,
  posicao int not null,
  numero int,
  fonte_a jsonb not null,
  fonte_b jsonb not null,
  vencedor_id uuid references public.duplas(id) on delete set null,
  placar_a int check (placar_a >= 0),
  placar_b int check (placar_b >= 0),
  updated_at timestamptz not null default now(),
  unique (categoria_id, codigo)
);
create index if not exists partidas_categoria_idx on public.partidas(categoria_id);
create index if not exists partidas_vencedor_idx on public.partidas(vencedor_id);

-- PIN do organizador (hash bcrypt) com bloqueio após tentativas erradas
create table if not exists public.configuracoes (
  id int primary key default 1 check (id = 1),
  pin_hash text not null,
  falhas int not null default 0,
  bloqueado_ate timestamptz
);

alter table public.campeonatos enable row level security;
alter table public.categorias enable row level security;
alter table public.duplas enable row level security;
alter table public.partidas enable row level security;
alter table public.configuracoes enable row level security;

create policy "leitura publica" on public.campeonatos for select to anon, authenticated using (true);
create policy "leitura publica" on public.categorias for select to anon, authenticated using (true);
create policy "leitura publica" on public.duplas for select to anon, authenticated using (true);
create policy "leitura publica" on public.partidas for select to anon, authenticated using (true);
-- configuracoes: sem políticas = ninguém lê pela API

-- ---------------------------------------------------------------------------
-- PIN
-- ---------------------------------------------------------------------------
create or replace function public._pin_ok(p_pin text)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  cfg public.configuracoes%rowtype;
begin
  select * into cfg from public.configuracoes where id = 1 for update;
  if not found then return false; end if;
  if cfg.bloqueado_ate is not null and cfg.bloqueado_ate > now() then return false; end if;
  if p_pin is not null and cfg.pin_hash = extensions.crypt(p_pin, cfg.pin_hash) then
    update public.configuracoes set falhas = 0, bloqueado_ate = null where id = 1;
    return true;
  end if;
  update public.configuracoes
     set falhas = case when falhas + 1 >= 8 then 0 else falhas + 1 end,
         bloqueado_ate = case when falhas + 1 >= 8 then now() + interval '10 minutes' else bloqueado_ate end
   where id = 1;
  return false;
end;
$$;
revoke all on function public._pin_ok(text) from public, anon, authenticated;

create or replace function public._erro_pin()
returns json language sql immutable set search_path = public as $$
  select json_build_object('ok', false, 'erro', 'PIN inválido ou acesso bloqueado por alguns minutos.')
$$;

create or replace function public.verificar_pin(p_pin text)
returns json language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public._pin_ok(p_pin) then return public._erro_pin(); end if;
  return json_build_object('ok', true);
end;
$$;

create or replace function public.admin_trocar_pin(p_pin text, p_novo text)
returns json language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public._pin_ok(p_pin) then return public._erro_pin(); end if;
  if p_novo is null or length(p_novo) < 6 then
    return json_build_object('ok', false, 'erro', 'O novo PIN precisa ter pelo menos 6 caracteres.');
  end if;
  update public.configuracoes set pin_hash = extensions.crypt(p_novo, extensions.gen_salt('bf')) where id = 1;
  return json_build_object('ok', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- Campeonatos e categorias
-- ---------------------------------------------------------------------------
create or replace function public.admin_salvar_campeonato(p_pin text, p_id uuid, p_nome text, p_data date, p_local text)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare v_id uuid;
begin
  if not public._pin_ok(p_pin) then return public._erro_pin(); end if;
  if p_id is null then
    insert into public.campeonatos (nome, data, local) values (trim(p_nome), p_data, nullif(trim(p_local), ''))
    returning id into v_id;
  else
    update public.campeonatos set nome = trim(p_nome), data = p_data, local = nullif(trim(p_local), '')
     where id = p_id returning id into v_id;
  end if;
  return json_build_object('ok', true, 'id', v_id);
end;
$$;

create or replace function public.admin_excluir_campeonato(p_pin text, p_id uuid)
returns json language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public._pin_ok(p_pin) then return public._erro_pin(); end if;
  delete from public.campeonatos where id = p_id;
  return json_build_object('ok', true);
end;
$$;

create or replace function public.admin_salvar_categoria(p_pin text, p_id uuid, p_campeonato_id uuid, p_nome text)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare v_id uuid;
begin
  if not public._pin_ok(p_pin) then return public._erro_pin(); end if;
  if p_id is null then
    insert into public.categorias (campeonato_id, nome, ordem)
    values (p_campeonato_id, trim(p_nome),
            coalesce((select max(ordem) + 1 from public.categorias where campeonato_id = p_campeonato_id), 0))
    returning id into v_id;
  else
    update public.categorias set nome = trim(p_nome) where id = p_id returning id into v_id;
  end if;
  return json_build_object('ok', true, 'id', v_id);
end;
$$;

create or replace function public.admin_excluir_categoria(p_pin text, p_id uuid)
returns json language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public._pin_ok(p_pin) then return public._erro_pin(); end if;
  delete from public.categorias where id = p_id;
  return json_build_object('ok', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- Duplas: salva a lista completa na ordem (seed = posição)
-- p_duplas = [{ "id": uuid, "atleta1": "...", "atleta2": "..." }, ...]
-- ---------------------------------------------------------------------------
create or replace function public.admin_salvar_duplas(p_pin text, p_categoria_id uuid, p_duplas jsonb)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare
  v_status text;
begin
  if not public._pin_ok(p_pin) then return public._erro_pin(); end if;
  select status into v_status from public.categorias where id = p_categoria_id;
  if v_status is null then return json_build_object('ok', false, 'erro', 'Categoria não encontrada.'); end if;
  if v_status <> 'inscricoes' then
    return json_build_object('ok', false, 'erro', 'A chave já foi gerada. Reinicie a chave para mudar as duplas.');
  end if;

  delete from public.duplas d
   where d.categoria_id = p_categoria_id
     and d.id not in (select (x->>'id')::uuid from jsonb_array_elements(p_duplas) x);

  insert into public.duplas (id, categoria_id, atleta1, atleta2, seed)
  select (x->>'id')::uuid, p_categoria_id, trim(x->>'atleta1'), trim(x->>'atleta2'), ord::int
    from jsonb_array_elements(p_duplas) with ordinality as t(x, ord)
  on conflict (id) do update
     set atleta1 = excluded.atleta1, atleta2 = excluded.atleta2, seed = excluded.seed
   where public.duplas.categoria_id = p_categoria_id;
  return json_build_object('ok', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- Chave
-- p_partidas = [{ codigo, chave, rodada, posicao, numero, fonte_a, fonte_b }, ...]
-- ---------------------------------------------------------------------------
create or replace function public.admin_gerar_chave(p_pin text, p_categoria_id uuid, p_partidas jsonb)
returns json language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public._pin_ok(p_pin) then return public._erro_pin(); end if;
  if (select count(*) from public.duplas where categoria_id = p_categoria_id) < 2 then
    return json_build_object('ok', false, 'erro', 'Cadastre pelo menos 2 duplas.');
  end if;
  delete from public.partidas where categoria_id = p_categoria_id;
  insert into public.partidas (categoria_id, codigo, chave, rodada, posicao, numero, fonte_a, fonte_b)
  select p_categoria_id, x->>'codigo', x->>'chave', (x->>'rodada')::int, (x->>'posicao')::int,
         nullif(x->>'numero', '')::int, x->'fonte_a', x->'fonte_b'
    from jsonb_array_elements(p_partidas) x;
  update public.categorias set status = 'em_andamento' where id = p_categoria_id;
  return json_build_object('ok', true);
end;
$$;

create or replace function public.admin_reiniciar_chave(p_pin text, p_categoria_id uuid)
returns json language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public._pin_ok(p_pin) then return public._erro_pin(); end if;
  delete from public.partidas where categoria_id = p_categoria_id;
  update public.categorias set status = 'inscricoes' where id = p_categoria_id;
  return json_build_object('ok', true);
end;
$$;

create or replace function public.admin_registrar_resultado(
  p_pin text, p_partida_id uuid, p_vencedor_id uuid, p_placar_a int, p_placar_b int
)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare v_categoria uuid;
begin
  if not public._pin_ok(p_pin) then return public._erro_pin(); end if;
  select categoria_id into v_categoria from public.partidas where id = p_partida_id;
  if v_categoria is null then return json_build_object('ok', false, 'erro', 'Jogo não encontrado.'); end if;
  if p_vencedor_id is not null
     and not exists (select 1 from public.duplas where id = p_vencedor_id and categoria_id = v_categoria) then
    return json_build_object('ok', false, 'erro', 'Dupla não pertence a esta categoria.');
  end if;
  update public.partidas
     set vencedor_id = p_vencedor_id,
         placar_a = case when p_vencedor_id is null then null else p_placar_a end,
         placar_b = case when p_vencedor_id is null then null else p_placar_b end,
         updated_at = now()
   where id = p_partida_id;
  return json_build_object('ok', true);
end;
$$;

revoke all on function public._erro_pin() from public, anon, authenticated;
revoke all on function public.verificar_pin(text) from public;
revoke all on function public.admin_trocar_pin(text, text) from public;
revoke all on function public.admin_salvar_campeonato(text, uuid, text, date, text) from public;
revoke all on function public.admin_excluir_campeonato(text, uuid) from public;
revoke all on function public.admin_salvar_categoria(text, uuid, uuid, text) from public;
revoke all on function public.admin_excluir_categoria(text, uuid) from public;
revoke all on function public.admin_salvar_duplas(text, uuid, jsonb) from public;
revoke all on function public.admin_gerar_chave(text, uuid, jsonb) from public;
revoke all on function public.admin_reiniciar_chave(text, uuid) from public;
revoke all on function public.admin_registrar_resultado(text, uuid, uuid, int, int) from public;
grant execute on function public.verificar_pin(text) to anon, authenticated;
grant execute on function public.admin_trocar_pin(text, text) to anon, authenticated;
grant execute on function public.admin_salvar_campeonato(text, uuid, text, date, text) to anon, authenticated;
grant execute on function public.admin_excluir_campeonato(text, uuid) to anon, authenticated;
grant execute on function public.admin_salvar_categoria(text, uuid, uuid, text) to anon, authenticated;
grant execute on function public.admin_excluir_categoria(text, uuid) to anon, authenticated;
grant execute on function public.admin_salvar_duplas(text, uuid, jsonb) to anon, authenticated;
grant execute on function public.admin_gerar_chave(text, uuid, jsonb) to anon, authenticated;
grant execute on function public.admin_reiniciar_chave(text, uuid) to anon, authenticated;
grant execute on function public.admin_registrar_resultado(text, uuid, uuid, int, int) to anon, authenticated;

-- Atualização ao vivo para quem está acompanhando a chave
alter publication supabase_realtime add table public.categorias, public.duplas, public.partidas;
