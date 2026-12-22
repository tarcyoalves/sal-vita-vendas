# Contrato Hermes comercial → CRM Lembretes

Ponte para o Hermes de atendimento comercial (triagem no WhatsApp) criar/atualizar leads e tarefas no CRM.
Código: `server/hermesRoutes.ts`, `server/lib/hermes/puro.ts` (regras puras) e `server/lib/hermes/operacoes.ts` (banco).

## Segurança
- `Authorization: Bearer <HERMES_COMERCIAL_SECRET>` (segredo único, ≥16 caracteres; comparação em tempo constante). Ausente/curto = **503** `escopo desativado`; errado = **401**.
- Não reutiliza os `SALES_HERMES_SECRET_*`.
- Kill-switch: `HERMES_COMERCIAL_DESLIGADO=1` → **503** em todas as rotas.
- Corpo ≤ 4 KB (413), limite 20 req/min (escrita) e 30 req/min (leitura) por IP.
- Opcional: `HERMES_COMERCIAL_CRM_USER_ID` = id do usuário do CRM que "é dono" das linhas criadas (padrão 0; não é segredo).
- Nenhum e-mail é enviado diretamente pela ponte (só os gatilhos da sequência, abaixo).

## Atendente (o dono define; sem sorteio — decisão do dono em 16/12/2026)
- Env `HERMES_ATENDENTE_MODO`: `dono` (**padrão**, ausente ou qualquer valor diferente de `fila`) ou `fila` (sorteio antigo, mantido só como opção).
- **Modo `dono`**: lead e tarefas criados pelo Hermes (`/lead`, `/tarefa`, recompra/reativação) nascem **sem atendente** (`assigned_to` vazio, `user_id` = `HERMES_COMERCIAL_CRM_USER_ID`). Lead que **já tem atendente** (`assigned_to`) continua com ele, inclusive cliente antigo com vendedor de fora do cadastro; suas tarefas nascem nele. Recompra/reativação procura o atendente pelo CNPJ; sem ninguém, fica vazio (não sorteia).
- O dono escolhe com `POST /api/hermes/atendente` (abaixo) e vê as opções em `GET /api/hermes/atendentes`.
- **Modo `fila`** (comportamento anterior): lead sem atendente sorteia entre os vendedores ativos (`sellers.status = 'active'`); `HERMES_FILA_ATENDENTES` (ids de `sellers` separados por vírgula, opcional) restringe a fila; grava `assigned_to` só se ainda estiver vazio e escreve a nota `hermes/origem: lead do WhatsApp comercial (Hermes); atendente pela fila aleatória: <nome>`.
- Toda tarefa traz `origem: WhatsApp comercial (Hermes)` na nota. Respostas de `/lead` e `/tarefa` trazem `atendente` (nome ou null).
- Onde aparece sem atendente: o admin vê todas as tarefas (`tasks.list`), com o filtro "Sem atendente" em Tarefas; atendente comum só vê o que é dele (`assigned_to` ou `user_id`), então a linha sem atendente só aparece para ele se `HERMES_COMERCIAL_CRM_USER_ID` for o id dele.

### GET /api/hermes/atendentes
Vendedores ativos (`sellers.status = 'active'`; ignora `HERMES_FILA_ATENDENTES`). Resposta 200: `{ok:true, atendentes:[{nome, userId}]}` (`userId` 0 = vendedor sem login).

### POST /api/hermes/atendente
Corpo: `{telefone, atendente}`. `telefone` = dígitos com DDI 55; `atendente` = nome digitado pelo dono (comparação sem acento nem caixa; aceita só o primeiro nome se for único entre os ativos).
Efeito: define `assigned_to`/`user_id` do lead desse telefone **e** das tarefas **abertas** (`status = 'pending'`) do Hermes (`hermes-tarefa`) desse contato, por telefone ou pelo CNPJ do lead; tarefas concluídas/canceladas não mudam. **Pode trocar** atendente já definido (decisão do dono; não usa o CAS do sorteio). Grava no lead a nota `hermes/origem: atendente definido pelo dono em <AAAA-MM-DD>: <nome>`.
- 200 `{ok:true, atendente, lead_id, tarefas_atualizadas}`
- 404 `{ok:false, motivo:'lead_nao_encontrado'}`
- 422 `{ok:false, motivo:'atendente_ambiguo'|'atendente_nao_encontrado', opcoes:[nomes ativos]}`
- 400 corpo inválido; 401/503 como as demais rotas.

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
- Tarefa e chave são gravadas no mesmo comando (falha não deixa tarefa sem chave).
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

## F3 — Follow-up (o CRM NÃO envia mensagem; só diz ao Hermes quem acompanhar)
Código: `server/lib/hermes/followup.ts` (puro) e `operacoesFollowup.ts` (banco). Sem migração: o estado fica em **tags** da tarefa (`hermes-fu1`, `hermes-fu2`, `hermes-fu-fim`, `perda-<motivo>`), que não se perdem como as notas (≤5000).

| Rota | Corpo | Resposta |
|---|---|---|
| `GET /api/hermes/followups` | — | `{ok, simulacao, itens:[{task_id, chat_id, telefone, tentativa:1\|2, resumo_curto}], tarefas_vencidas:[{task_id, titulo, vencida_ha_horas, atendente}], fora_da_janela?}` |
| `POST /api/hermes/followups/:id/resultado` | `tentativa`(1\|2), `enviado`(bool), `resposta_cliente?`, `motivo_perda?` | `{ok, simulacao, fechada?, motivo_perda?}`; 404 sem tarefa; 409 tentativa fora de ordem ou tarefa não pendente |

- Candidatas: tarefas `orcamento`/`follow_up` (chave de `hermes_idempotencia`) com tag `hermes-tarefa`, `pending`, com telefone. Tentativa 1 devida a partir de **+2 dias** da criação da tarefa; tentativa 2 a partir de **+5 dias** (só depois da 1). Máx. 2; encerrada (`hermes-fu-fim`/`perda-*`) nunca volta. Máx. 50 itens por chamada.
- **Reserva (só com follow-up ativo):** cada item devolvido fica reservado por **20 h**: outra consulta, reinício ou chamada dupla não o devolve de novo. `enviado:true` conta a tentativa; `enviado:false` libera na hora. Sem resultado (timeout, queda), volta só depois das 20 h: antes de reenviar, o executor deve conferir se a mensagem já saiu. `tarefas_vencidas` não é reservada.
- Janela: só segunda a sexta, 8h00–17h59 America/Fortaleza (UTC-3 fixo; feriados não tratados). Fora dela devolve `itens` e `tarefas_vencidas` vazios com `fora_da_janela:true`.
- Excluídos: número em `zap_opt_outs`; clientes ≥30 t (`hot_lead` ou título `[≥30 t]`): não recebem follow-up automático, aparecem em `tarefas_vencidas` (pendentes `hermes-tarefa` com `hot_lead` e lembrete vencido) para cobrança do atendente. Resposta sem e-mail/CPF/CNPJ.
- Resultado: `enviado:false` só anota (não conta tentativa, volta na próxima consulta). `enviado:true` grava `hermes-fuN`. `resposta_cliente:true` encerra o follow-up (sem perda). 2ª tentativa enviada sem resposta fecha a tarefa (`status completed`) com `perda-sem_resposta`. `motivo_perda` informado fecha com esse motivo. Tentativa repetida/fora de ordem = 409.
- **Simulação**: `HERMES_FOLLOWUP_ATIVO !== '1'` → `simulacao:true` na lista (o Hermes não deve enviar) e o POST só anota `[simulação]` nas notas, sem contar nem fechar.

### Motivo de perda
Enum `preco | frete | prazo | concorrente | sem_resposta | outro`, gravado como tag `perda-<motivo>` + linha em notas (`hermes/followup-resultado: ... perda=<motivo>`). Aceito em `POST /followups/:id/resultado`. (Não foi adicionado à `interacao`: a perda pertence à tarefa de orçamento, não ao lead.) O relatório conta as perdas dos últimos 30 dias por motivo.

## F4 — Inteligência de vendas
Código: `server/lib/hermes/vendas.ts` (puro) e `operacoesFollowup.ts`. Fonte: `fat_orders` com `status='faturado'`, data = `COALESCE(faturado_em, criado_em)` (TEXT; só `YYYY-MM-DD…`), CNPJ/CPF só dígitos (11 ou 14), peso = soma `itens[].pesoKg/1000`.

- Ciclo médio = média dos intervalos entre dias distintos de compra (≥2 compras). Atraso = dias desde a última compra. `recompra_atrasada`: atraso > 1,5 × ciclo. `parado`: atraso > 90 dias. `compra_muito`: média ≥30 t/mês (toneladas dos últimos 12 meses ÷ meses de histórico, máx. 12) ou algum pedido ≥30 t.

| Rota | Corpo | Resposta |
|---|---|---|
| `GET /api/hermes/vendas/relatorio` | — | `{ok, recompra_atrasada:[…20], parados_mais_de_90_dias:[…20], criadas_ultimas_24h:{lead, orcamento, …}, tarefas_30t_vencidas, perdas_por_motivo_30d}`; itens só com nome, cidade/UF, toneladas, dias, ciclo (sem CNPJ, telefone, e-mail). Ranking por toneladas dos últimos 12 meses; um parado não repete na lista de atrasados. |
| `POST /api/hermes/vendas/gerar-tarefas` | `{limite?}`(1–50, padrão 20) | simulação: `{ok, simulacao:true, criaria:[{tipo,titulo,grande}]}`; ativo: `{ok, simulacao:false, criadas, ja_existiam, tarefas}` |

- Cria tarefas `recompra` (atrasado) ou `reativacao` (parado) com tags `hermes`, `hermes-tarefa`, `recompra` (+`reativacao`). `compra_muito` → prioridade alta, `hot_lead`, prazo +1h, título `[≥30 t]`; senão média, +24h. Idempotência por `hermes_idempotencia.chave = vendas:<cnpj>:<tipo>:<AAAA-MM>` (uma por cliente/tipo/mês). Não grava e-mail, não envia nada.
- **Só cria** com `HERMES_RECOMPRA_CRIAR === '1'`; senão devolve o que criaria (`simulacao:true`).

## Variáveis novas
`HERMES_FOLLOWUP_ATIVO` (`1` = follow-up real; ausente = simulação) e `HERMES_RECOMPRA_CRIAR` (`1` = criar tarefas de recompra; ausente = simulação). Ambas opcionais; nenhuma é segredo.
