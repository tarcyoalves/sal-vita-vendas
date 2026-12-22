# Correções da auditoria do CRM (commit auditado 13dac255)

- **Agente:** claude
- **Início:** 2026-12-22
- **Status:** em andamento
- **Branch:** worktrees locais a partir de origin/main (claude/aud-*); nada vai para main sem autorização do dono
- **Arquivos e áreas do CRM:**
  - SMBI: server/lib/{smbi*,pedidoUpsert}, rotas do robô em api/index.ts
  - Hermes e tarefas: server/lib/hermes/*, server/routers/tasks.ts
  - E-mail: server/email/automations.ts
  - Sessão: server/routers/{auth,sellers}.ts, server/trpc.ts, server/auth.ts, server/lib/sessionToken.ts
  - server/db/{schema,migrate}.ts (se precisar de coluna/índice)
