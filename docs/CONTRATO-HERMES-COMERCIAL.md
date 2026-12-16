# Contrato Hermes comercial → CRM Lembretes

Ponte para o Hermes de atendimento comercial (triagem no WhatsApp) criar/atualizar leads e tarefas no CRM.
Código: `server/hermesRoutes.ts`, `server/lib/hermes/puro.ts` (regras puras) e `server/lib/hermes/operacoes.ts` (banco).

## Segurança
- `Authorization: Bearer <HERMES_COMERCIAL_SECRET>` (segredo único, ≥16 caracteres; comparação em tempo constante). Ausente/curto = **503** `escopo desativado`; errado = **401**.
- Não reutiliza os `SALES_HERMES_SECRET_*`.
- Kill-switch: `HERMES_COMERCIAL_DESLIGADO=1` → **503** em todas as rotas.
- Corpo ≤ 4 KB (413), limite 20 req/min (escrita) e 30 req/min (leitura) por IP.
- Opcional: `HERMES_COMERCIAL_CRM_USER_ID` = id do usuário do CRM que "é dono" das linhas criadas (padrão 0; não é segredo).
- A tarefa nasce **sem responsável** (`assignedTo` vazio). Nenhum e-mail é enviado pela ponte.

## Rotas
Lead = linha de `tasks`. Telefone casa por `phoneVariants` (com/sem 9, com/sem 55); depois por CNPJ. Nunca cria 2º lead para o mesmo número (INSERT condicional sob `pg_advisory_xact_lock`).

| Rota | Corpo | Resposta |
|---|---|---|
| `POST /api/hermes/lead` | `chat_id`(≤64), `telefone`, `nome?`, `empresa?`, `cnpj?`, `cidade?`, `uf?`(2), `interesse?`(≤300), `toneladas_mes?`(≥0), `tags?`(≤10, ≤40), `email?`, `consentimento_email?` | `{ok, task_id, criado, sequencia_disparada, tags_rejeitadas?, avisos?}` |
| `POST /api/hermes/tarefa` | `chat_id`, `telefone`, `tipo`(`triagem_grande`\|`orcamento`\|`follow_up`\|`retorno`), `resumo`(≤1000), `toneladas?`, `prazo?`(ISO), `tags?` | `{ok, task_id, duplicada}` ou `{ok:false, motivo:'opt_out'}` |
| `POST /api/hermes/interacao` | `chat_id`, `telefone`, `resumo`(≤1000), `categoria`(≤40) | `{ok, task_id, criado}` |
| `GET /api/hermes/lead?telefone=` | — | `{ok, encontrado, task_id?, nome?, status?, ultima_compra?, toneladas_ultimos_12m?}` (sem CPF/CNPJ/telefone/e-mail) |
| `GET /api/hermes/tags` | — | `{ok, tags:[...]}` vocabulário permitido |

### Tarefa
- `toneladas ≥ 30` ou `tipo = triagem_grande`: prioridade `high`, `hotLead`, prazo padrão agora+1h, título `[≥30 t] <t> t Triagem - <nome>`. Senão prioridade `medium`, prazo padrão agora+24h.
- A tarefa é uma linha própria em `tasks` (tags `hermes` e `hermes-tarefa`; esta última a exclui da busca de "lead do número"). O lead recebe uma linha de nota e `hotLead` nas grandes.
- Idempotência: `hermes_idempotencia(chave unique = "<chat_id>:<tipo>", task_id, criado_em)`. Se a tarefa da chave segue `pending`, atualiza notas/prazo e devolve `duplicada:true`; senão cria nova e troca o `task_id` da chave.
- `follow_up` para número em `zap_opt_outs` é recusado (`opt_out`).

### Interação
Append em `tasks.notes` (`[ISO] hermes/<categoria>: <resumo>`), notas ≤5000 (descarta as linhas mais antigas), atualiza `lastContactedAt` e `contactCount`. Sem lead, cria.

### Tags
- Vocabulário = tabela `tags` (catálogo curado pelo admin, `server/db/schema.ts:15`; `tagsRouter.list` em `server/routers/tags.ts:11`). `GET /api/hermes/tags` devolve os nomes.
- Só tags do catálogo são aplicadas (sem diferenciar maiúsculas; vale a grafia do catálogo). As demais voltam em `tags_rejeitadas` com motivo, sem falhar a chamada. `hermes` é sempre acrescentada; tags existentes nunca são removidas (merge).

### E-mail e sequência
- `email` só é gravado se `consentimento_email === true`, formato válido, domínio não bloqueado (`shared/blockedEmailDomains.ts`) e fora de `email_suppressions`. Caso contrário é ignorado e vai em `avisos`. Não marca `emailConfirmed`. Se o lead já tem outro e-mail, não sobrescreve.
- Ao gravar o e-mail, a ponte registra em notas "e-mail coletado pelo Hermes com consentimento em <ISO>" e dispara `runTriggerNow('lead_created')` e `runTriggerNow('tag_added')` para cada tag nova (`server/email/automations.ts:146`). Quem escolhe a sequência são as **regras de automação** já cadastradas no CRM (`automationRules`: gatilho + tags exigidas/excluídas → `enroll_sequence`). Para o Hermes direcionar o cliente, ele aplica a tag que a regra espera. Nenhuma sequência ou conteúdo é criado aqui. `enrollInSequence` respeita `email_suppressions` (`automations.ts:54`).

## Deploy
1. Criar `HERMES_COMERCIAL_SECRET` (≥16 caracteres) na Vercel; opcional `HERMES_COMERCIAL_CRM_USER_ID`.
2. Merge/deploy: a migração cria `hermes_idempotencia` (versão de schema `2026-12-15a`).
