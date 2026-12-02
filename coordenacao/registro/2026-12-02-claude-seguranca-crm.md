# Segurança do CRM Lembretes: CSP em vigor, dependências, 2FA (TOTP) de admin

- **Agente:** claude
- **Início:** 2026-12-02
- **Fim:** 2026-12-02
- **Status:** parcial (código publicado; falta conferência em navegador real e a decisão sobre zod 4)
- **Branch:** `main` (worktree própria; publicado em `origin/main`)

## Objetivo

Três correções de segurança só do CRM Lembretes: (1) CSP completa em vigor no host
`lembretes.salvitarn.com.br`; (2) atualizar dependências de produção com falha conhecida
(`npm audit --omit=dev`), sem `--force`; (3) dupla verificação TOTP para admin.

## Arquivos e áreas tocadas

`vercel.json` (rota nova só do host do CRM), `tests/csp-crm.test.ts`, `package.json` (overrides) e lockfile, `api/bundle.js`,
`server/lib/totp*.ts`, `server/lib/authGate.ts`, `server/routers/auth.ts`, `server/trpc.ts`, `server/db/{schema,migrate}.ts`,
`tests/schema-version.lock.json`, `client/src/pages/{SegurancaConta,Home,AdminDashboard}.tsx`, `client/src/App.tsx`,
`client/src/components/AppShell.tsx`, `ESTADO-DO-PROJETO.md`, `CLAUDE.md`, `HANDOFF-HERMES.md`.
Não toquei na loja Premium nem em `extensoes/vita-zap` (só li `servico-crm.ts` e `crm-rede.ts`).

## Resultado

- **CSP:** o host do CRM tem CSP em vigor completa (e uma Report-Only mais estrita ao lado). Domínios liberados e por quê:
  `fonts.googleapis.com` (CSS das fontes + cache do service worker), `fonts.gstatic.com` (arquivos de fonte), imagens `https:`
  (o editor de e-mail e a assinatura aceitam URL de imagem digitada) e `data:`/`blob:` (QR, anexos). Scripts: só `'self'` + hash dos
  2 scripts inline do `index.html` (título/noindex do CRM e o carregador do Pixel, que aborta no CRM). Facebook e ViaCEP **não** estão
  liberados no CRM (só a loja usa). O host premium continua com a CSP mínima.
- **Dependências:** `npm audit --omit=dev` de 7 (1 crítico, 4 altos, 2 moderados) para 2 altos (zod, openai).
- **2FA:** ver `ESTADO-DO-PROJETO.md` (seção "Segurança do CRM").

## Commits

- `b3fe67b` claim; `06a7da2` CSP; `eb9a1a7` dependências; `d710513` TOTP (mais o commit de fechamento e o merge).

## Verificado

- `npm run check` 0 erros; `npm test` verde (167 arquivos, 2684 testes); `npm run build:client` e `build:api` OK.
- Hashes dos scripts inline conferidos contra o `client/dist/index.html` construído.
- Vetores do RFC 6238 (SHA1/256/512) e do RFC 4226 passam.
- Produção lida por `curl -I`: os cabeçalhos de `routes` são os que valem (o bloco `headers` do vercel.json é ignorado).

## Não verificado / pendente

- Nada foi aberto em navegador real: a CSP em vigor pode bloquear algo que só aparece em uso (ver o console do Chrome em
  login, tarefas, e-mail marketing, documentos, PWA, Radar). Se algo quebrar: remover a rota do host do CRM em `vercel.json`
  (volta à CSP mínima) e ler o console.
- QR lido por aplicativo autenticador real e login com TOTP em produção não foram testados (só testes automatizados).
- zod (falha só corrigida na 4.6.6+) e openai ficaram pendentes; segredos de webhook na URL e posse das tarefas por nome
  ficaram pendentes por decisão do dono.

## Armadilhas encontradas

- `vercel.json` tem `headers` e `routes`; a Vercel ignora `headers` quando há `routes`. Mexa nos cabeçalhos dentro de `routes`.
- O teste `session-token` trava a linha `const { passwordHash, ...rest } = row;` em `server/trpc.ts`.
- Caminho da procedure no gate é `auth.xxx` (roteador raiz); testar `authRouter` isolado dá caminho sem prefixo.
- Trocar `JWT_SECRET` (ou `TOTP_ENC_KEY`) depois de ativar o TOTP torna o segredo cifrado ilegível: use o código de recuperação
  ou a emergência com "desligar dupla verificação".
