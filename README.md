# CT Vai na Fita

Landing page mobile-first para captação e agendamento de aulas experimentais
de futevôlei do CT Vai na Fita, em Icaraí, Niterói.

## Recursos

- apresentação da aula experimental gratuita;
- seleção de dia e horário;
- localização oficial com mapa e acesso à rota;
- contato direto pelo WhatsApp;
- layout responsivo para acesso por QR Code;
- deploy compatível com Vercel.

## Desenvolvimento

Requer Node.js 22 ou superior.

```bash
npm install
npm run dev
```

Para validar a versão destinada ao Vercel:

```bash
npm run vercel-build
```

## Contato

- Instagram: [@ctvainafitafutevolei](https://www.instagram.com/ctvainafitafutevolei/)
- WhatsApp: [(21) 97119-4446](https://wa.me/5521971194446)

## Campeonato de futevôlei (`/torneio`)

Sistema de chaveamento em **dupla eliminação** (cada dupla pode perder até 2 vezes):

- campeonatos com várias categorias e duplas (nome dos dois atletas);
- ordem das duplas definida manualmente ou por sorteio; números que não fecham a chave geram folgas para as primeiras da lista;
- chave dos vencedores, chave dos perdedores e grande final — se a dupla vinda dos perdedores vencer, há final de desempate;
- jogos numerados na ordem em que podem acontecer, com a lista de jogos prontos para a quadra;
- atletas acompanham pelo link, com atualização ao vivo; só o organizador (PIN) cadastra e lança resultados.

Banco: Supabase (`supabase/migrations/001_torneio.sql`). Variáveis: `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_ANON_KEY`.

Testes do motor de chaveamento:

```bash
node --test tests/bracket.test.ts
```
