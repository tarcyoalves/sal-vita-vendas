---
name: sal-vita-crm
description: Trabalho no CRM Lembretes e na loja Premium da Sal Vita (branch main, deploy automático na Vercel): rotas, routers tRPC, banco Drizzle/Neon, schema e migrações, portões de qualidade, conformidade e coordenação entre IAs. Use quando o pedido mexer em server/, client/, api/, banco, deploy, ou quando a extensão Vita Zap precisar de campo ou procedimento novo no servidor.
---

# CRM Lembretes e loja Premium (main)

Português do Brasil, simples e direto; o dono (Tarcyo) não é programador. Leia primeiro, nesta ordem: `HANDOFF-HERMES.md`, `CHECKLIST-ALTERACOES.md`, `coordenacao/README.md`, `ESTADO-DO-PROJETO.md`, `CLAUDE.md`. Resumo do que importa está abaixo; se o código discordar, o código vence. A extensão Vita Zap é outra skill (`vita-zap`) e outra branch.

## Dois mundos, duas branches

- **`main`** = CRM + Loja. **Cada `git push origin main` publica em produção** (Vercel, ~1 a 2 min). Nunca force-push. "Pronto" só quando está em `origin/main` e o deploy ficou READY.
- **`claude/magical-fermi-wrdxjy`** = evolução da extensão; diverge de `main` e não se mescla. Não faça mudança de servidor nela: o servidor da extensão (`server/routers/zap*`) vive em `main`.
- Alterar o CRM por causa da extensão (campo novo, procedimento novo) é trabalho de `main`: sessão própria, a partir de `main`, reivindicação publicada em `main`, e só com ok do dono.

## Coordenação (toda sessão)

Outras IAs trabalham aqui ao mesmo tempo. Antes de alterar qualquer coisa:

1. `git fetch origin main`, leia `coordenacao/ativo/` e as últimas entradas de `coordenacao/registro/`.
2. Crie `coordenacao/ativo/AAAA-MM-DD-agente-assunto.md` a partir de `coordenacao/MODELO.md` (arquivos e áreas, branch) e **publique antes de codar**.
3. Não toque em arquivo da reivindicação de outro agente.
4. Ao terminar, preencha e `git mv` para `coordenacao/registro/`; atualize `ESTADO-DO-PROJETO.md`. Nunca deixe reivindicação esquecida.

## Regras que não admitem exceção

- Feature nova em arquivo novo e namespace novo; nunca reescreva um arquivo para outra finalidade.
- `git diff --stat` antes de commitar; nada de `git add .`.
- Procedure que lê dado de cliente ou altera algo: `protectedProcedure` ou `staffProcedure`. `publicProcedure` só com motivo escrito.
- Roteamento com `wouter` (não `react-router-dom`); chamadas por tRPC, não `fetch` para rotas próprias; sem `as any`.
- Queries com `FOR UPDATE` / `SKIP LOCKED` ficam em SQL raw de propósito.
- Senha: PBKDF2-SHA512, 310.000 iterações, não alterar.
- Nunca invente dado técnico, regulatório ou financeiro; texto que o cliente lê segue a conformidade sanitária do `ESTADO-DO-PROJETO.md`.
- Nunca dispare WhatsApp ou e-mail frio automático.
- Sem ordem explícita do dono: não mexa em produção, pagamento, documento fiscal, credencial, infraestrutura nem configuração persistente.

## Banco e schema (o que mais derruba o sistema)

O Drizzle seleciona todas as colunas do `server/db/schema.ts`; coluna sem migração derruba toda consulta da tabela. Coluna ou tabela nova, **no mesmo commit**:

1. `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` ou `CREATE TABLE IF NOT EXISTS` em `server/db/migrate.ts` (CRM) ou `server/db/ordersMigrate.ts` (Premium; banco `ORDERS_DATABASE_URL`, não misture).
2. Suba `SCHEMA_VERSION` (data de hoje + letra). Sem isso a migração não roda em produção.
3. `npm run schema:lock` e commite `tests/schema-version.lock.json`.
4. **Só adicione.** Não renomeie nem apague coluna ou tabela. `NOT NULL` novo precisa de `DEFAULT`.
5. Campo novo vindo do cliente também entra no `zod` do servidor (os contratos `zap*` usam `.strict()`).
6. `api/bundle.js` precisa continuar versionado e **regenerado** (`npm run build:api`) no mesmo commit.

## Portões e deploy

```bash
npm run check          # tsc --noEmit, zero erros
npm test               # vitest; é portão de deploy (vercel-build roda tudo)
git status && git diff --stat
git add <arquivos específicos>
git commit -m "feat: descrição em inglês"
git pull --rebase origin main        # commite antes de puxar
npm run check && npm test            # de novo, o código de outro agente pode ter mudado o contexto
git push origin main
```

Depois do push: acompanhe o deploy até READY e **veja a tela em produção** antes de dizer "corrigido". Tela nova: confira em 375 px. Se quebrou em produção: leia a resposta de `/api/trpc/...` primeiro; `git revert <hash>` e push, nunca force-push; registre no `HANDOFF-HERMES.md` seção 7.

## Segurança genérica (repositório PÚBLICO)

- Nunca escreva em arquivo versionado: valor de variável de ambiente, senha, token, chave, string de conexão, e-mail, telefone, nome de cliente, nome de conta ou projeto de provedor. Nomes de variáveis (`DATABASE_URL`, `JWT_SECRET`...) podem.
- Não descreva em arquivo versionado falha de segurança ainda não corrigida; avise o dono na conversa.
- Segredos ficam no painel da Vercel. Para dev local, `.env` na raiz (está no `.gitignore`).

## Quando parar e perguntar

Mudança que apaga dado, mexe em cobrança ou em e-mail em massa, em permissão de papel, em domínio, ou em qualquer coisa que o checklist não cobre: pare e pergunte ao dono (`HANDOFF-HERMES.md`, seção 14).
