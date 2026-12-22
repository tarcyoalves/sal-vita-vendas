# Registro: auditoria de sessão (CRM Lembretes)
- Quem: Claude. Branch `claude/aud-sessao`, sem push.
- Feito: token fora do corpo para páginas do CRM (a extensão Vita Zap continua recebendo), JWT sem `pv`
  recusado, aviso de `JWT_SECRET` curto, `sellers.updateRole` sem hash.
- Atenção: a extensão depende do token em `auth.login`/`auth.me` e do Bearer em `server/trpc.ts`. Não remover.
