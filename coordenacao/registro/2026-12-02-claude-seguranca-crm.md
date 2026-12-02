# Segurança do CRM Lembretes: CSP em vigor, dependências, 2FA (TOTP) de admin

- **Agente:** claude
- **Início:** 2026-12-02
- **Status:** em andamento
- **Branch:** `main` (worktree própria; publica em `origin/main`)

## Objetivo

Três correções de segurança só do CRM Lembretes: (1) CSP completa em vigor no host
`lembretes.salvitarn.com.br`; (2) atualizar dependências de produção com falha conhecida
(`npm audit --omit=dev`), sem `--force`; (3) dupla verificação TOTP para admin.

## Arquivos e áreas que vou tocar

- `vercel.json` (só os cabeçalhos de CSP do host do CRM), `tests/csp-crm.test.ts` (novo)
- `package.json`, `package-lock.json`, `api/bundle.js`
- `server/auth.ts` (novo `server/lib/totp.ts`), `server/routers/auth.ts`, `server/db/schema.ts`,
  `server/db/migrate.ts`, `tests/schema-version.lock.json`, config de "exigir 2FA"
- `client/src/pages/` (tela Segurança da conta, aviso no AdminDashboard, passo 2 do login), `client/src/App.tsx`, `AppShell.tsx`
- `ESTADO-DO-PROJETO.md`

**Não vou tocar em:** Loja Premium (rotas/telas, Mercado Pago, pedidos), `extensoes/vita-zap`
(só leitura), módulo de crédito (claim de outro agente).

## Progresso

- [ ] 1. CSP em vigor
- [ ] 2. Dependências
- [ ] 3. TOTP admin
