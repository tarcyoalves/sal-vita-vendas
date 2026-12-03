# ⚠️ LEIA ESTE ARQUIVO ANTES DE QUALQUER COISA

**Última atualização:** 27/10/2026
**Este é o ponto de entrada do estado do projeto.** Junto com ele, leia
**`HANDOFF-HERMES.md`**: regras de trabalho, portões de qualidade e os erros reais já
cometidos por IA neste repositório. Várias sessões de IA paralelas já se atrapalharam
aqui — os dois arquivos dizem o que é verdade hoje.

---

## 1. As 6 regras que NÃO podem ser quebradas

1. **Nunca misture os dois produtos.** São dois sistemas no mesmo repo. Nunca coloque
   tela do Premium dentro do CRM de lembretes nem vice-versa (detalhe na seção 2).
2. **Nunca afirme no site que o sal não tem aditivo.** A embalagem declara dois
   (seção 4). Já quebramos isso uma vez.
3. **Nunca faça alegação de saúde** ("mais saudável", "menos sódio", "faz bem para X").
4. **Nunca prometa número de minerais** ("+80", "84+") sem laudo laboratorial em mãos.
5. **Nunca dispare WhatsApp frio automatizado** nem e-mail frio pelo domínio principal.
6. **Confirme antes de `git push --force`** em qualquer branch. Sessões paralelas já se
   sobrescreveram (seção 6).

---

## 2. Dois produtos, um repositório

| | Sal Vita **Premium** | **CRM de Lembretes** |
|---|---|---|
| Domínio | `premium.salvitarn.com.br` | `lembretes.salvitarn.com.br` |
| O que é | Loja: landing, checkout, pedidos, frete, recuperação de vendas, B2B | SaaS interno: atendentes, tarefas, lembretes, e-mail marketing, faturamento |
| Páginas | `SalVitaLanding`, `SalVitaAdmin`, `SalVitaRecovery`, `TrackOrder`, `Atacado`, `B2bLeads` | `Tasks`, `Attendants`, `Clients`, `EmailMarketing`, `AdminDashboard`, ... |
| Banco | `ORDERS_DATABASE_URL` | `DATABASE_URL` |

**Como o roteamento decide:** `client/src/App.tsx` olha o `hostname`. Se for host premium,
entra num bloco `if (isPremium)` com checagem explícita de `path` e renderiza **sem
`AppShell`**. Qualquer outro host cai no `<Router>` genérico com `AppShell` (a barra
lateral do CRM).

> **Erro já cometido:** um agente criou o admin B2B em `/admin/b2b-leads` dentro do
> `AppShell` — ou seja, o painel do produto Premium apareceu dentro do CRM de lembretes.
> Se você for criar tela do Premium: adicione um branch dentro de `if (isPremium)` **e**
> um rewrite no `vercel.json` para os dois hosts (`premium.` e `www.premium.`).

**Painel administrativo do Premium é UM SÓ.** `SalVitaAdmin.tsx` → `AdminShell` reúne
Pedidos + Recuperação + Leads B2B em abas, com um login e um header. As três URLs
(`/sal-vita-admin`, `/sal-vita-recovery`, `/sal-vita-b2b`) renderizam o mesmo componente;
a URL só escolhe a aba inicial. Não recrie login/header por página.

---

## 3. Stack e deploy

React 19 + TypeScript + Vite · **wouter** (nunca react-router-dom) · **tRPC** + TanStack
Query · Tailwind + shadcn/ui · Express serverless na Vercel (`api/index.ts`) · Drizzle +
Neon Postgres · JWT em cookie HttpOnly.

- **Deploy:** `git push origin main` → Vercel publica sozinha (~2 min).
- **Antes de todo push:** `npx tsc --noEmit` e o build do Vite. Se `node_modules` não
  existir no checkout, rode `npm install` antes.
- **`api/bundle.js` PRECISA continuar versionado.** A Vercel só registra `/api/*` como
  função se o bundle já existir no clone. Já removeram uma vez e derrubaram a API em
  produção por ~6 min.
- **Typecheck está em zero erros e é portão de deploy** (desde 13/08). Se `npx tsc
  --noEmit` acusar algo, é seu — não é baseline. `tsconfig.json` cobre só
  `client/src`, `server` e `api`; `sallog/` e `tests/` estão excluídos de propósito.
- **Se o typecheck acusar módulo faltando** (`Cannot find module 'qrcode'` e afins),
  provavelmente é o checkout local desatualizado, não o código: rode `npm install`. O
  CI usa `npm ci`, que instala o lockfile inteiro.

---

## 4. Conformidade do produto — a embalagem manda

Arte da embalagem 1 kg (auditada em 11/08/2026). **O produto está conforme; o site é que
estava errado.**

```
INGREDIENTES: Cloreto de Sódio, Iodato de Potássio e
              Antiumectante INS-535 (Ferrocianeto de Sódio).
Iodo: 2.500 µg/100 g  =  25 mg/kg   (faixa legal 15–45 ✓)
Sódio: 39.000 mg/100 g
Rótulo traz: "Este produto é enriquecido com 15 mg a 45 mg de iodo por quilograma."
Verso: "com dezenas de minerais traço naturais"   ← redação conservadora
Selo frontal: "+80 MINERAIS NATURAIS PRESERVADOS"  ← contradiz o verso
```

**Consequências que o site precisa respeitar:**

| Não escreva | Por quê | Escreva |
|---|---|---|
| "iodo natural do oceano" | Sal marinho natural tem 0,1–2 mg/kg; o mínimo legal é 15. O iodo é **iodato adicionado**. | "iodado conforme a legislação (25 mg/kg)" |
| "nenhum químico/aditivo adicionado", "zero aditivos" | Há dois aditivos no rótulo | "nenhum mineral traço é retirado" |
| "não empedra naturalmente" | Quem evita o empedramento é o antiumectante INS-535 | "umidade característica do processo" |
| "+80 minerais" / "84+ minerais" | Alegação objetiva de composição, sem laudo. O próprio verso diz "dezenas". | "minerais traço naturais" |
| "sem processos que alterem a composição mineral" | O iodato altera | "sem refino que remova os minerais traço" |
| Atacar o refinado por "adicionar químicos para evitar umidade" | Autocontraditório — o nosso também tem | "o refino remove os minerais traço" |

**O diferencial verdadeiro e vendável:** origem em Mossoró/RN (95% do sal brasileiro),
secagem por evaporação solar, ausência de refino industrial (os minerais traço ficam),
granulometria, umidade característica, embalagem zip lock com janela.

Também evite **"100% natural"** como descrição do produto. Descreva o processo
("evaporação solar", "secagem ao sol") — o produto passa por seleção, moagem, iodação e
embalagem.

### Precedentes reais da ANVISA (leia antes de escrever copy)

| Data | O que aconteceu | Lição |
|---|---|---|
| 21/01/2026 | Recolhimento do lote 901124 do sal **Marfim**, reprovado no ensaio de **teor de iodo** (LACEN-DF), via RE nº 219. | A fiscalização testa iodo em sal de verdade. O da Sal Vita está em 25 mg/kg. |
| **07/08/2026** | **Proibição de 6 produtos** (Quanqton Ocean Salts, Sal Integral Quanqton, Sal Perfeito, New Quantic, Endurance e um chamado literalmente **"Sal Marinho Integral"**), publicada no DOU. | Ver abaixo — é o precedente mais relevante. |

**O caso de 07/08/2026 em detalhe.** A proibição não foi pelo nome nem pelo conceito de
"sal integral". Foi pela combinação de três coisas:

1. **Fabricante desconhecido / clandestino**
2. **Sem registro sanitário**
3. **Alegações terapêuticas**: prevenção de cãibras e fadiga muscular, reposição mineral
   em treinos, hidratação celular por eletrólitos, recuperação após esforço, equilíbrio
   do sistema nervoso e muscular.

A ANVISA foi explícita: **alimento não pode ser anunciado com indicação terapêutica nem
promessa de prevenir problema de saúde** — isso é exclusivo de medicamento e exige
comprovação científica.

**Por que a Sal Vita é um caso diferente:** o rótulo identifica produtor (CNPJ
11309104000107) e distribuidor (A S Comércio e Moagem de Sal Ltda, CNPJ
51.422.900/0001-68) com endereço completo em Mossoró — o oposto do perfil clandestino
punido. E o site não faz nenhuma alegação terapêutica (auditado em 11/08/2026: zero).

> ⚠️ **Item aberto para o dono:** a proibição girou em torno de **falta de registro
> sanitário**. Confirme com o produtor a situação de regularização sanitária do produto e
> a licença do estabelecimento. Isso é documental, não é copy — e nenhuma IA consegue
> verificar por código.

**Não vale a pena chegar perto.** Mesmo sem promessa terapêutica explícita, evite a
família semântica que a ANVISA acabou de atacar: "reposição mineral", "eletrólitos",
"minerais essenciais para o organismo", "energia", "hidratação", ou listar minerais com a
função de cada um no corpo. Fale de **sabor, textura, origem e processo** — que é onde a
marca é forte e onde não há risco nenhum.

**Se um dia sair um laudo** enumerando os elementos, aí sim dá para voltar com número de
minerais. Até lá, não.

---

## 5. O que está feito

**Consumo do Neon: regras (27/10/2026 — CRM Lembretes; plano grátis = 100 CU-h/mês, banco dorme após 5 min SEM consulta)**
- **Expediente padrão** (`shared/expediente.ts`, America/Fortaleza, fim exclusivo): seg–sex 07:30–18:30, sáb 08:00–12:00,
  domingo fechado. `VITE_EXPEDIENTE` (`07:00-19:00` = faixas todos os dias; `sempre` = nunca pausa; inválido = não pausa)
  sobrescreve. `VITE_*` é embutida no build: mudar exige novo deploy.
- **Polling só com usuário ativo E expediente aberto:** `refetchInterval: ativo && expediente ? N : false`. Ativo
  (`shared/usuarioAtivo.ts`, `client/src/lib/useUsuarioAtivo.ts`) = mouse/teclado/toque/scroll/foco nos últimos 10 min E aba
  visível. Aba esquecida aberta não faz polling. Ao voltar a ficar ativo, `useRefetchAoReativar` (AppShell) invalida as queries
  principais (um refetch imediato).
- **Intervalos (nunca < 5 min, salvo o diálogo de cadastro SMBI aberto, 15 s):** `pendingApproval` (AppShell, AdminDashboard) e
  `smbiRoboStatus` 5 min; `deletionLogs`, `workSessions.current` e `tasks.reminders` 10 min. **Efeito:** aprovações pendentes
  podem aparecer com até 5 min de atraso se ninguém der foco/clique (mutações relevantes e o foco na aba invalidam). Fora do
  expediente/inativo não há polling de lembretes; os já carregados seguem disparando pelo relógio local e a aba recarrega ao reativar.
- **Heartbeat da sessão de trabalho:** a cada 10 min (sessão ativa + aba visível, não exige expediente); o servidor trata como
  esquecida a sessão de dia anterior sem sinal há > 25 min (`STALE_SIGNAL_MS` em `server/lib/workHours.ts`).
- `tasks.list` e `faturamento.getAll` NÃO rodam em polling (abrir tela / foco após 5 min / mutação). Robô SMBI: só 08–11 e 14–17
  (`SMBI_JANELA`). Painel TV desligado. `/api/db-health` não toca o banco. Migração lazy.
- **Pendente (não mexido, para medir):** webhooks de e-mail Resend/Brevo (`api/index.ts`) escrevem no banco a qualquer hora, inclusive
  de madrugada; cada evento acorda o compute por >= 5 min (0,25 CU x ~5 min).
- **Painel Neon (grátis):** compute min = max = 0,25 CU (sem autoscaling); "Suspend compute after" no padrão 5 min (não desativar);
  sem réplicas de leitura nem branches com compute ativo.

**Expediente das telas e Painel TV desligado (19/10/2026 — CRM Lembretes; padrão de horário e intervalos atualizados acima)** — Para o Neon dormir à noite,
o cliente para o polling periódico fora do expediente. A primeira
carga ao abrir a tela continua normal; o polling retoma sozinho (reavalia a cada
minuto e ao voltar o foco da aba, sem chamar o servidor). Código: `shared/expediente.ts`,
`client/src/lib/useExpediente.ts`.
- **Pausam fora do expediente:** `smbiRoboStatus` (SmbiRoboPanel), contadores do AppShell
  (`pendingApproval`, `deletionLogs`), `pendingApproval` do AdminDashboard, `workSessions.current` (ActiveTimer), `tasks.reminders`.
- **NÃO pausa, de propósito:** o heartbeat de `workSessions` do ActiveTimer — roda só com sessão ATIVA e aba
  visível; o servidor fecha sessão esquecida no último sinal de vida e rejeita sessão sem sinal há >25 min, então
  parar no fim do expediente cortaria as horas de quem trabalha mais tarde.
- **Painel TV desligado por padrão:** `/tv` mostra "Painel TV desligado" e não consulta nada. Para religar,
  defina `VITE_TV_PAINEL_ATIVO=1` na Vercel e faça novo deploy; ligado, ainda só consulta no expediente. As rotas
  `tv.*` do servidor e o código do painel continuam intactos.

**Janela do robô SMBI (19/10/2026 — CRM Lembretes)** — O Neon Free estourou porque o robô
chamava o CRM a cada ~2 min, 24h. Agora `GET /api/smbi/pedidos` (exceto `?id=`/`?simular=1`)
e `POST /api/smbi/heartbeat` só tocam o banco em 08:00–11:00 e 14:00–17:00
(America/Fortaleza); fora disso respondem 200 com fila vazia e `foraDaJanela: true`.
Configurável por `SMBI_JANELA` (`sempre` desliga). O robô da VPS NÃO precisa mudar. A tela
mostra "Robô fora do horário" em vez de "sem sinal". Código: `shared/smbiJanela.ts`. Exige
rebuild do `api/bundle.js` na integração. Contrato: `docs/CONTRATO-ROBO-CRM.md`.

**Login da loja Premium isolado do banco do CRM (19/10/2026, branch `worktree-agent-a1e4ec0cf71a3d124`, ainda
não integrado em `main`)** — O painel `SalVitaAdmin` não usa mais `trpc.auth` (tabela `users` do CRM). Agora
usa `trpc.premiumAuth.{login,me,logout}`, sem consultar banco: um único admin da loja, credencial em duas
variáveis de ambiente da Vercel:
- `PREMIUM_ADMIN_EMAIL` — e-mail do admin da loja;
- `PREMIUM_ADMIN_PASSWORD_HASH` — hash da senha (formato do `hashPassword` de `server/auth.ts`, PBKDF2-SHA512 310k).
Se qualquer uma faltar, o login responde "Login da loja não configurado" e nunca aceita senha vazia.
**Gerar/trocar a senha:** `npm run premium:hash` (digite a senha, sem eco; ou `printf '%s' "$SENHA" | npm run premium:hash --silent`),
copie a linha impressa para `PREMIUM_ADMIN_PASSWORD_HASH` na Vercel (Settings → Environment Variables) e faça redeploy.
Trocar o hash ou o e-mail derruba as sessões abertas da loja. Nunca escreva a senha nem o hash em arquivo do repo.
Cookie próprio (`sal-vita-premium-session`) e JWT com `aud: 'premium'` sem `id`: token da loja não vale no CRM e vice-versa.
`premiumStaffProcedure` (admin da loja OU admin/gerente do CRM) e `premiumAdminProcedure` (admin da loja OU admin do CRM)
protegem `shipping` (admin), `recovery`, `b2b` e `premiumEmailMarketing`; as públicas (cliente final) não mudaram.
Com sessão da loja, requisições só da loja nem tocam no banco do CRM. Testes: `tests/premium-auth.test.ts`.

**Produto SMBI 55 (08/10/2026 — CRM Lembretes)** — De-para autorizado pelo Tarcyo:
`SAL CHURRASCO COM IODO VITA 25 KG` → `55`, saco de 25 kg. Incluído no catálogo
CRM e no arquivo de catálogo instalado do robô na VPS. Typecheck, 652 testes
Vitest, build do cliente, teste puro do de-para real do robô e 15 testes do robô
passaram. Nenhum pedido criado e nenhum banco alterado. O processo do robô
ativo desde 05/10 ainda precisa de reinício expressamente autorizado para carregar
o catálogo novo; a inclusão em arquivo não prova reconhecimento pelo processo vivo.

**Migração no build (28/09/2026)** — `scripts/migrate-build.ts` roda `ensureTablesExist`,
`ensureOrdersTablesExist` e `ensureB2bTablesExist` no build de produção da Vercel, sem limite
de tempo; falha só é impressa (`[migrate:build] FALHOU`), não derruba o deploy. Caso N.

**Radar de Cargas (25–26/09/2026 — CRM)** — `/radar-cargas`, menu "Radar de Cargas".
Plano e decisões em `PLANO-RADAR-CARGAS.md`.
- Atendente informa cidade da carga, raio e saldo de sacos; a tela lista empresas ATIVAS
  dos CNAEs compradores de sal no raio (linha reta), marca quem já está no CRM (e com
  quem) e quem foi excluído antes (com o motivo), confirma o CNPJ ao vivo na BrasilAPI,
  gera rascunho de mensagem (IA com trava de conformidade, ou texto fixo) e cria a
  tarefa com link `wa.me` para envio **manual**. Não dispara automação de e-mail.
- Base: tabela `radar_establishments`, preenchida pelo importador
  `scripts/radar/import-receita.ts` (base aberta da Receita, roda na VPS).
- Scraping: fila `radar_enrichment` consumida pelo robô Python/Scrapling
  `scripts/radar/enricher/` (VPS): buscador → site → Google Maps → Instagram/Facebook
  públicos. Não resolve captcha nem faz login; pausa a fonte bloqueada. Links raspados
  só entram se forem http(s).
- IA: provedor opcional `antigravity` (3 variáveis `ANTIGRAVITY_*`) primeiro na cadeia
  de todo o CRM; sem elas, nada muda.
- IA, reserva (18/11/2026): quando TODOS os provedores da cadeia (`server/lib/llm.ts`) falham, o log traz UMA linha-resumo
  `[ROTULO] cadeia inteira falhou: prov=status,...` (só provedor e status, nunca conteúdo nem chave). Se todos aparecem com 404 ou
  400, o mais provável é um modelo aposentado: `GROQ_MODEL`, `CEREBRAS_MODEL`, `OPENROUTER_MODEL` e `NVIDIA_MODEL` (variáveis da
  Vercel) precisam apontar para modelos VIGENTES do provedor; se o modelo sair do ar a IA do CRM inteira cai. Os padrões do código
  (`DEFAULT_MODELS`) não foram trocados: conferir nome de modelo exige olhar o painel de cada provedor. Quem confere é o dono.
- **Fluxo (26/09):** a busca é uma lista; o atendente contata do card e só depois
  transforma em tarefa ou descarta. Descartes são permanentes (histórico em
  `radar_lead_events`, só admin/gerente restaura).
- **Correções de servidor da auditoria (28/11/2026)** — `coordenacao/registro/2026-11-28-claude-buscador-servidor.md`:
  telefone compartilhado (>= 4 empresas) não gera mais "Já no CRM"/CONFLICT/cliente ativo (casa só por CNPJ);
  tarefa cancelada não bloqueia o lead; atendente PODE descartar com "pediu para não ser contatado" (decisão do
  dono) e só o admin restaura esse descarte, com confirmação; `convert` recusa cliente ativo para atendente;
  conversão só herda contato do próprio atendente; clique repetido em 10 min não soma; `clients` ativos entram
  no cliente ativo (por telefone próprio); trava de IA por palavra inteira; ORDER BY da busca com desempate.
- **Nada disso foi rodado contra o banco de produção nem contra a base real da Receita**
  — só typecheck, testes (143 Vitest + 48 pytest) e tela com dados de teste.

**Infra e portões (13/08/2026 — PRs #12 e #13)**
- **Typecheck é portão de verdade** (`a29da9e` + `#12`). Os 153 erros foram zerados
  deletando ~6.300 linhas de código órfão, e `tsconfig.json` passou a excluir `sallog/`
  e `tests/`. O bloqueio efetivo está no `buildCommand` do `vercel.json`, porque a Vercel
  publica no push e não passa pelo Actions; o workflow `typecheck.yml` faz o erro
  aparecer no PR antes disso.
- **Deploy voltou a funcionar.** O `a29da9e` tinha levado o `buildCommand` a 262
  caracteres e a API da Vercel corta em 256 — o job `typecheck` passava e só o `deploy`
  quebrava, ou seja o portão recém-criado nunca guardou um deploy. O build agora mora no
  script `vercel-build` do `package.json` e o `buildCommand` é `npm run vercel-build`.
  **Os binários são chamados por nome, não por `node_modules/.bin/`** — a forma explícita
  falha no Windows e deixava o build irrodável localmente.
- **`server/db/ordersDb.ts` não é mais fail-open.** Em produção recusa subir sem
  `ORDERS_DATABASE_URL`; o fallback para `DATABASE_URL` só vale em dev.
- **`GET /api/orders-health` exige `CRON_SECRET`** (mesmo padrão fail-closed dos crons).
  Não é probe passivo: roda DDL e devolve o layout do schema. Nada no frontend o consome.
- **`GET /api/db-health` devolve só `{db:"ok"}`.** Antes entregava a mensagem do driver
  (que carrega host, database e role) e o tempo de ida e volta; os dois vão para o log.
- **Três gitlinks removidos** (`.claude/skills/get-shit-done` e dois
  `.claude/worktrees/agent-*`). Eram repos git aninhados commitados sem `.gitmodules`, e
  faziam todo job do Actions terminar com `fatal: No url found for submodule path` +
  exit 128. Regra no `.gitignore` não desrastreia o que já está no index — precisa de
  `git rm --cached`.

**Premium**
- Landing redesenhada (versão anterior preservada em `/classic`).
- Copy alinhada à conformidade (commits `6caaee9`, `175b97a`).
- Frete server-authoritative; token opaco de rastreio (sem telefone na URL).
- Confirmação de pagamento idempotente (`UPDATE ... WHERE payment_status='awaiting' RETURNING`) nos dois caminhos — webhook e reconcile.
- Reconcile valida o valor pago antes de confirmar.
- Cron de abandoned-cart agendado; portão de conectividade do WhatsApp para não queimar as tentativas de recuperação com o WA fora do ar.
- Pareamento de WhatsApp por QR pelo próprio painel.
- **Painel Admin Unificado Redesenhado (SaaS Profissional)**:
  - `SalVitaAdmin.tsx`, `SalVitaRecovery.tsx` e `B2bLeads.tsx` redesenhados com Tailwind CSS e `lucide-react` (zero visual de IA).
  - Esteira visual de progresso (Order Stepper em 5 etapas: `Criado` ➔ `Pago` ➔ `Etiqueta` ➔ `Enviado` ➔ `Entregue`).
  - Busca inteligente por Cliente, Telefone, CPF, E-mail, Cidade, Pedido # ou Rastreio + Filtros por período temporais.
  - Seleção por checkbox + Barra flutuante no rodapé para emissão de etiquetas em lote no Melhor Envio (`batchGenerateLabels`) e exportação CSV.
  - Disparo de rastreio direto pelo WhatsApp do servidor na VPS (`sendTrackingWhatsApp`).
  - Varredura de bugs: tratamento defensivo de valores nulos em telefones/CPFs e prevenção de `NaN` em métricas financeiras.
- **Sistema Completo de E-mail Marketing (Sal Vita Premium)**:
  - 13 tabelas criadas no banco de dados do Premium (`ORDERS_DATABASE_URL`).
  - Reserva atômica de cota com `FOR UPDATE` (`reserveDailyQuota` em `marketingQuota.ts`), eliminando o bug de reset por cold start.
  - Gestão multi-conta em cascata (Resend 1..5 + Brevo 1..5) e suporte a Teste A/B de assunto.
  - Montagem de público (`buildAudience`) a partir de compradores (`site_orders`), carrinhos (`abandoned_carts`) e leads B2B (`contacts` + `companies`).
  - Disparos em lote resilientes com claim `FOR UPDATE SKIP LOCKED` e reciclagem de reservas órfãs.
  - Conformidade LGPD total — Opção (b): Opt-out e webhook de bounce/queixa propagam silenciosamente em todas as tabelas de supressão do grupo (`email_suppressions` Premium, `email_suppressions` CRM, `suppression_list` B2B).
  - Suporte a RFC 8058 One-Click Unsubscribe (GET & POST) com links em SSL `https://www.premium.salvitarn.com.br`.
  - Webhook Svix HMAC com verificação de assinatura time-safe (`timingSafeEqual`).
  - Motor de sequências drip (`sequenceEngine.ts`) com condições de engajamento (`if_opened`, `if_clicked`), loops e motor de regras de automação.
  - Orçamento de tempo estrito (45s) no cron diário `/api/cron/email-daily`.
  - Aba **"E-mail Marketing"** integrada ao `AdminShell` do Sal Vita Premium (`SalVitaEmailMarketing.tsx`).
  - ⚠️ **Correção de 13/08 sobre este bloco.** A entrega original (`3c678a4`) **sobrescreveu
    o router de e-mail marketing do CRM** (`server/routers/emailMarketing.ts`, 2.544 → 356
    linhas; o CRM perdeu 59 das 65 procedures em produção), deixou as 24 procedures do
    Premium como `publicProcedure`, e o descadastro tinha XSS refletido, aceitava `?email=`
    e só buscava token no banco do Premium. Tudo corrigido em `c7e77aa`: o Premium passou
    para o router próprio `premiumEmailMarketing`, todas as procedures viraram
    `staffProcedure`, e o descadastro exige token e busca nos dois bancos. A afirmação de
    "conformidade LGPD total" acima só passou a ser verdade depois dessa correção.

**CRM de Lembretes (12/08 a 09/09/2026)**
- **E-mail marketing do CRM restaurado** (`c7e77aa`) — ver correção no bloco do Premium acima.
- **`/documentos` com backend real** (`dcc97fa`). A versão original (12 commits,
  `3e2831f`..`3295925`) guardava tudo no `IndexedDB` do navegador: cada pessoa via só os
  próprios anexos. Agora: tabelas `catalog_documents`, `catalog_images` e `catalog_specs` +
  router `catalog`. Listagem traz só metadados; o arquivo é baixado sob demanda. Limite de
  2,5 MB checado nos dois lados. Migração única do que estava preso no navegador.
- **Especificações técnicas inventadas removidas** (`fe9bad0`). Pureza "NaCl ≥ 98,5%" e
  afins tinham sido inventados (`f209d05`) e iam para o cliente via WhatsApp. Agora ficam
  vazias ("não informado") até o dono preencher com dado de laudo.
- **Faturamento:** data de embarque escolhida ao faturar, comissão no mês do embarque
  (`bc26db4`), e "desfazer faturamento" nas três telas (`8667607`).
- **Vitest como portão** (`f1ca8ef`, `9e3d632`): `npm test` roda no `vercel-build` e no CI.
  22 testes (competência do faturamento e parsing de datas).
- **Bootstrap do admin sem senha fixa** (`8fbc8a4` + `dab1c15`): `admin123` saiu do
  repositório. Sem `INITIAL_ADMIN_*` o bootstrap fica desligado; configuração parcial vai
  para o log em vez de derrubar a API.
- **Crash da página de progresso corrigido** (`3ab6027`): `e.trim is not a function`,
  porque datas do tRPC chegam como `Date` e um `tasks as any[]` escondia isso do typecheck.
- **Filtros de Tarefas:** tags com modo qualquer/todas, estado, cidade, busca ampliada,
  painel recolhível com chips de filtros ativos.
- **Arquivos de outro projeto removidos** (24/09): `HANDOFF (1).md` e
  `antigravityonboardingHANDOFF.md` eram do Vita Construções, entraram por `3c678a4` e
  mandavam "nunca publique em `main`" — o oposto deste repositório.

**B2B — Sprint 1 (fundação)**
- 6 tabelas (`companies`, `contacts`, `public_sources`, `consent_records`, `suppression_list`, `audit_logs`) via `ensureB2bTablesExist()`.
- Página pública `/atacado` + `POST /api/b2b/inbound` com dedup (CNPJ → e-mail →
  telefone), suppression, consentimento e audit log.
- Admin de leads como aba do painel Premium.
- Planejamento em `PLANO-PROSPECCAO-B2B.md` (estratégia) e
  `PLANO-FINAL-EXECUCAO-B2B.md` (execução por sprints).

**Avisos informativos do admin (Neon)**
- Cards fixos no Dashboard do admin, só leitura (sem banco/API). Para editar ou incluir
  avisos: `client/src/lib/avisosAdmin.ts` (`AVISOS_ADMIN`, data em YYYY-MM-DD). Somem 7 dias
  após a data; "Entendi" oculta por navegador (localStorage).

**Migração de schema preguiçosa (20/10/2026)**
- `api/index.ts` não migra mais no carregamento do módulo. `ensureCrmSchema` (CRM) e
  `ensureOrdersSchema` (loja = orders + B2B) rodam na 1ª requisição que precisa daquele banco,
  memoizadas por instância (`server/lib/schemaPreguicoso.ts`); falha permite nova tentativa com
  backoff (5 s, 15 s, 60 s, 120 s). Quem precisa de quê: `server/lib/schemasNecessarios.ts`
  (função pura, testada em `tests/schema-preguicoso.test.ts`).
- Robô SMBI fora da janela (`GET /pedidos`, `POST /heartbeat`) e `premiumAuth.*` não conectam em
  banco nenhum. Rota nova em `api/index.ts` precisa de regra em `schemasNecessarios.ts` (o teste
  reprova rota sem regra) e de `await` do schema depois da autenticação dela.
- Continua valendo: `SCHEMA_VERSION` + caminho rápido, `migrate:build` e `/api/orders-health`
  (força `ensureOrdersTablesExist(true)`). `/api/health` não acorda banco; `/api/db-health` acorda
  o CRM de propósito (`SELECT 1`).

**Pós-venda e confirmação de entrega da Loja Premium (27/10/2026)**
- E-mail de pós-venda humanizado ("Chegou tudo bem com seu Sal Vita, {nome}?") disparado automaticamente quando o pedido atinge status `delivered` (via tracking webhook ou ao marcar "Marcar Entregue" no painel).
- Botões no card do pedido no admin (`SalVitaAdmin.tsx`):
  - "Enviar pós-venda (e-mail)" com modal de confirmação e disparo transacional imediato via tRPC `shipping.sendPostPurchaseEmail`.
  - "Pós-venda no WhatsApp" abrindo conversa formatada diretamente no celular do cliente com orientações de uso e zíper zip lock.
- Respeita regras estritas da ANVISA (sem alegações de saúde, sem alegações de aditivos), com instruções reais de conservação do fecho zip lock e canal de suporte.
- Testado em `tests/premium-pos-venda.test.ts` (100% dos testes aprovados).

---

### Sal Vita Sales AI — venda B2B da caixa de 10 kg (28/11/2026, branch `claude/sales-ai-b2b`)
Mapa técnico, regras e variáveis em **`docs/SALES-AI.md`**. Contrato do Hermes em
`docs/CONTRATO-HERMES-VENDAS.md`; habilidades em `docs/HERMES-SKILLS-VENDAS.md`; executor da VPS em
`scripts/sales/`. Nasce DESLIGADO (modo simulação, canal fechado, vendedor virtual e simulador
desligados). Resend e Brevo **nunca** para prospecção (as políticas proíbem). Painel em
`premium.salvitarn.com.br/sal-vita-vendas`.

### Segurança do CRM: CSP em vigor, dependências e dupla verificação do admin (02/12/2026)
Registro: `coordenacao/registro/2026-12-02-claude-seguranca-crm.md`. Só o CRM; loja Premium e Vita Zap intactos.
- **CSP em vigor no host `lembretes.salvitarn.com.br`** (rota própria em `vercel.json`, com `has` de host): `default-src 'self'`;
  scripts só `'self'` + hash sha256 dos 2 scripts inline de `client/index.html`; estilos `'unsafe-inline'` + `fonts.googleapis.com`;
  fontes `fonts.gstatic.com`; imagens `https:` (URLs de imagem digitadas pelo usuário no editor de e-mail e na assinatura) + `data:` +
  `blob:`; `connect-src 'self'` + `fonts.googleapis.com` (cache do service worker). Mais uma Report-Only estrita ao lado.
  O host premium segue com a CSP mínima de antes. `tests/csp-crm.test.ts` trava a política e varre os domínios do cliente: domínio
  novo no código sem classificação reprova o build. **Só valem os cabeçalhos dentro de `routes`** (o bloco `headers` é ignorado).
  Mudou o script inline de `client/index.html`? O teste manda atualizar o hash em `vercel.json`.
- **Dependências:** `npm audit --omit=dev` de 7 achados (1 crítico, 4 altos, 2 moderados) para 2 altos (zod e openai, ver pendências).
  `tar`, `glob` e `minimatch` (só via `@capacitor/cli`, sem uso em produção) travados por `overrides` nas primeiras versões corrigidas.
- **Dupla verificação (TOTP, RFC 6238) para admin**, sem dependência nova (`server/lib/totp.ts`, fluxo em `totpFluxo.ts`, banco em
  `totpDb.ts`). Colunas novas em `users`: `totp_secret_enc` (AES-256-GCM; chave de `TOTP_ENC_KEY` se existir, senão derivada de
  `JWT_SECRET`), `totp_enabled_at`, `totp_recovery_hashes` (HMAC de 8 códigos), `totp_last_step` (anti-reuso). Tela **Segurança da
  conta** (`/seguranca`, menu do admin), aviso vermelho no Dashboard enquanto o admin não ativar, e a chave "Exigir dupla verificação
  para administradores" (`app_settings.require_admin_totp`, **desligada**): ligada, admin sem TOTP só alcança `/seguranca`
  (`server/lib/authGate.ts`). Login: `auth.login` com senha certa e TOTP ativo responde `PRECONDITION_FAILED` e NÃO emite cookie; o
  2º passo reenvia `auth.login` com `totpCode` (código do app ou de recuperação). 5 erros (por usuário, janela de 15 min, tabela
  `auth_attempts`, falha fechada) bloqueiam. Mesmo código não vale duas vezes. **Emergência:** `auth.emergencyReset` aceita
  `desligarDuplaVerificacao: true` (caixa na tela "Chave secreta") e desliga o TOTP do admin junto com a redefinição de senha.
  Se `JWT_SECRET`/`TOTP_ENC_KEY` mudar depois de ativar, o segredo cifrado deixa de abrir: use um código de recuperação ou a
  emergência. **Vita Zap:** a extensão não foi alterada. Atendente (TOTP é só admin) entra como sempre. Admin com TOTP não consegue
  o login com senha dentro da extensão (ela mostra a mensagem do servidor, erro 412): deve entrar no site e usar "Conectar" na
  extensão, que reaproveita o cookie da sessão (`conectarPelaSessao`).

### Funil do Vita Zap no CRM (02/12/2026)
Área separada (`zap_funil`, `zap_funil_historico`, router `zapFunil`; lógica em `server/lib/zapFunil.ts`): fase do funil
(novo, orcamento, negociando, fechado, perdido) por contato, um responsável por contato, transferência com histórico.
Não toca em `tasks`, sem valor/toneladas. **Impacto nos limites (Neon Free):** nenhum cron nem polling; só roda quando a
extensão chama; poucas queries indexadas por chamada, tabelas pequenas. **O que NÃO foi medido:** compute/latência reais,
concorrência real e a migração em banco real. Contrato e decisões: `coordenacao/registro/2026-12-02-claude-zap-funil.md`.

## 6. Pendências — em ordem de urgência

### 🔴 Só o dono resolve (fora do código)
0000. **Crédito, multiempresa e demais mudanças de 08–15/10/2026:** ver `docs/HERMES-CRM-LEMBRETES-OUT-2026.md`
   (resumo para a IA) e `docs/ANALISE-CREDITO.md`. Dono: aprovar o visual no modo simulado, depois ligar
   `CREDITO_PROVEDOR=boavista_apifull` + `APIFULL_API_TOKEN` e fazer 1 consulta real; Hermes: mapear a resposta
   real e construir o executor da VPS para a multiempresa.
000. **Segurança (hardening de 15/10/2026, commits até `9b234f7`):**
   - **Brevo:** no painel (Transactional → Webhooks) tirar `?secret=` da URL e mandar o segredo
     por `Authorization: Bearer` ou `X-Webhook-Secret`. Quando o log
     `[brevo-webhook] segredo recebido pela URL` parar de aparecer, definir
     `WEBHOOK_ALLOW_QUERY_SECRET=0` na Vercel e trocar o valor de `BREVO_WEBHOOK_SECRET`.
     Se o painel do Brevo não aceitar cabeçalho, a URL continua funcionando.
   - **CSP:** a política completa está em `Content-Security-Policy-Report-Only` (não bloqueia).
     Abrir lembretes e premium com o console do navegador aberto; sem violações, trocar para
     `Content-Security-Policy` e então avaliar tirar `'unsafe-inline'`.
   - **Primeiro deploy após drizzle-orm 0.45 / neon 0.10:** conferir `[migrate:build] ok` e que
     login, Tarefas e Faturamento carregam. Conferir que `lastLoginIp` grava o IP real (não
     "desconhecido") — premissa de que `x-vercel-forwarded-for` chega à função.
   - Pendências de código (baixo risco, não feitas): allowlist de MIME em
     `server/routers/catalog.ts` (`assertDataUrl`/`fileType`); `/api/db-stats` usa
     `ADMIN_RESET_SECRET` (dar segredo próprio); teto diário no `recovery.chat` público;
     e-mail do admin inicial no log de `server/db/migrate.ts:51` (mascarar na próxima migração);
     dev: tailwind 3 e drizzle-kit ainda trazem 11 vulnerabilidades só de desenvolvimento.
00. **Antes de ligar anúncios (auditoria de 14/10/2026):**
   - ✅ **Domínio sem www adicionado na Vercel pelo dono em 14/10/2026** — certificado emitido
     e verificado (200, `/meu-pedido`, `/privacidade` e o webhook do MP respondem). O aviso
     "DNS Change Recommended" é opcional: o CNAME genérico `cname.vercel-dns.com` funciona.
   - **`FB_CAPI_TOKEN` NÃO está configurado** — confirmado no log de produção em 14/10
     (`[capi] FB_CAPI_TOKEN not configured — Purchase for order 10004 not sent`). Sem ele a Meta
     não recebe compras pelo servidor. Gerar no Gerenciador de Eventos (API de Conversões →
     Gerar token) e adicionar na Vercel (Production), depois redeploy.
   - ✅ **Webhook do Mercado Pago corrigido em 14/10 (`115b8e7`)**: a assinatura era calculada
     errada e TODO aviso de pagamento era recusado (401). Primeiro pedido real (#10004, PIX
     R$ 63,45) confirmado após a correção, com WhatsApp entregue. Se aparecer
     `HMAC signature mismatch` no log, o `MERCADO_PAGO_WEBHOOK_SECRET` da Vercel não é o do
     painel do MP (não bloqueia mais, só avisa).
   - Fazer **uma compra real de teste com cartão** (PIX já validado), conferindo: o cartão volta
     para `www…/meu-pedido`, chegam WhatsApp e e-mail, e a compra aparece no Gerenciador de
     Eventos da Meta ("Servidor" e "Navegador" deduplicados).
   - Confirmar que alguém lê e registra os pedidos de "PARAR" no WhatsApp: a página
     `/privacidade` diz que a equipe registra (não há tratamento automático no código).
   - Criativos: não usar a foto com o selo "+80 MINERAIS" nem alegações de saúde/minerais.
0. **Loja — dados e confirmações pedidos na auditoria de 07/10:** depoimentos reais com
   autorização (a seção foi removida por não ter origem rastreável); situação do registro
   sanitário do produto (a frase "registrado MAPA" foi removida); arte da embalagem — o
   selo frontal "+80 MINERAIS NATURAIS" contradiz o verso ("dezenas de minerais traço")
   e aparece na foto do produto no site; política escrita de troca/devolução e prazo real
   de postagem; política de privacidade (LGPD: CPF, endereço, pixel); imagem 1200×630
   para compartilhamento; confirmar a tabela de frete estimado usada quando o Melhor Envio
   cai; confirmar se o cartão em até 3× tem juros para o cliente.
1. **Rotacionar a API key do WhatsApp.** O HEAD já está limpo (`vps-wa-patch.sh` e
   `vps-wa-qr-patch.sh` hoje leem `$WA_API_KEY` do ambiente), **mas o literal continua
   no histórico e o repositório é público** — limpar o arquivo não revoga a chave.
   Trocar a chave é o que resolve; reescrever o histórico (`git filter-repo`) é o passo
   seguinte. *Correção de 13/08: o commit é `e0cc24c`, não `767565a` — este último é só
   um changelog. Verificado varrendo todas as versões do arquivo no histórico.*
2. **TLS do domínio sem `www`.** `premium.salvitarn.com.br` (sem www) apresenta
   certificado emitido só para `www.premium...`. Quem digita sem www não abre o site.
   *Reconferido em 13/08: continua falhando (`SEC_E_WRONG_PRINCIPAL`); com `www` responde
   200.*
3. **Setar `B2B_NOTIFY_EMAIL`** na Vercel — sem isso o aviso de lead novo do `/atacado`
   não chega.
3b. **Integração SMBI — senha configurada e testada em 28/09.** `SMBI_SYNC_SECRET` está na
   Vercel (Production) e em `/home/ubuntu/.secrets/smbi.env` na VPS (permissão 600); o teste
   da VPS deu 401 sem senha e 200 com senha. **Falta o robô** `smbi_criar_pedido_express.mjs`
   ler esse arquivo e consumir `/api/smbi/*` (contrato em `docs/INTEGRACAO-SMBI.md`).
   Para trocar a senha: gerar outra e substituir nos dois lugares, depois redeploy.
   Pendência de desenho: `SMBI_PRODUTOS_CATALOGO` não está ligado aos produtos do CRM —
   o robô mapeia pelo nome.
   **28/09 noite:** robô `smbi-crm-sync.service` PARADO e desabilitado depois de criar
   pedidos antigos (HANDOFF §7 caso N). Filtro do botão restaurado; religar só com ordem
   do dono.
3a. **Radar de Cargas — ligar na VPS** (sem isso a tela abre vazia):
   rodar `scripts/radar/import-receita.ts` (ver `scripts/radar/README.md`; começar por
   PR, SC, RS com `--dry-run`), instalar o robô `scripts/radar/enricher/` (README lá) e,
   se quiser o Gemini, setar `ANTIGRAVITY_BASE_URL`/`_API_KEY`/`_MODEL` na Vercel.
   Validar a lista de CNAEs em `shared/radar.ts` (o 4789-0/04 traz pet shop).

### 🟠 Código, ainda aberto
*(02/12/2026, segurança do CRM)* **a) zod e openai com falha conhecida em produção** (`npm audit --omit=dev`, 2 altos): zod só
   é corrigido a partir da 4.6.6 (salto de major; a última 3.x, 3.25.76, continua afetada) e o `openai` aparece só por depender dele.
   Decidir a migração para zod 4 (muda mensagens e alguns tipos) e `openai` 5+/7 em tarefa própria, com testes dos routers.
   **b) Segredos de webhook (Brevo e monitoramento) ainda na URL:** mover para cabeçalho exige mudar o painel do Brevo junto; não feito.
   **c) Posse das tarefas por nome do atendente:** trocar para o id do atendente (migração e backfill); não feito.
   **d) Ligar "Exigir dupla verificação":** o dono precisa primeiro ativar a própria (Segurança da conta) e só depois ligar a chave.
   **e) Não testado em navegador real:** CSP em vigor (ver o console do Chrome em login, tarefas, e-mail marketing, documentos, PWA),
   leitura do QR por aplicativo autenticador real e o fluxo de login com TOTP na produção.
*Reconferido no código em 07/10/2026 (auditoria da loja Premium). Itens resolvidos
saíram desta lista e estão no registro `coordenacao/registro/2026-10-07-claude-auditoria-loja-premium.md`.*

4. **Sem outbox para efeitos pós-pagamento.** O pedido vira `confirmed` antes de
   `confirmOrderPaid()`. Os passos já têm try/catch individual (lote 2 de 06/10), mas se
   a função serverless morrer no meio, o retry do webhook é barrado pelo guard
   idempotente e o cliente pode ficar sem aviso. Correção: coluna
   `confirmation_sent_at` + o cron reprocessar confirmados com ela nula (exige migração —
   ver HANDOFF §7 casos M e N antes).
5. **Webhook do Mercado Pago é fail-open no HMAC** quando falta o segredo ou os headers.
   **Proposital**: fechar sem o dono confirmar que `MERCADO_PAGO_WEBHOOK_SECRET` está na
   Vercel pode barrar pagamento real. O risco é baixo (status e valor vêm da API do MP,
   não da notificação). Para fechar: confirmar a variável e então exigir assinatura.
6. **Cupom:** o desconto é concedido no checkout e o contador só sobe no pagamento.
   Desde 07/10 o excesso não passa calado — o pedido ganha `[REVISAR]` nas notas — mas
   ainda é possível conceder além do limite. Reserva atômica no `createOrder` resolveria.
7. **Migrações rodam sob demanda (lazy) na 1ª requisição que usa o banco** (ver nota em 5); `ensureTablesExist` engole a maioria dos erros, então falha do CRM não gera nova tentativa — só a da loja (passos `ok:false`) gera.
8. **CSP nunca foi aplicada às páginas** *(achado em 07/10)*. O `vercel.json` usa o formato
   antigo `routes`, e nesse modo a Vercel **ignora a chave `headers`**: CSP, X-Frame-Options e
   HSTS com `includeSubDomains` declarados ali nunca chegaram ao navegador (só o HSTS padrão
   da Vercel). Desde 07/10, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`,
   `Permissions-Policy` e o cache imutável de `/assets` vão por rotas com `continue: true`.
   **A CSP ficou de fora de propósito:** a que está escrita quebraria o checkout — o
   `connect-src` não inclui `viacep.com.br` (a landing busca o CEP direto do navegador).
   Para ligar: ajustar `connect-src`/`img-src`, testar o checkout inteiro em
   `Content-Security-Policy-Report-Only` primeiro, e só então aplicar. O bloco `headers` do
   `vercel.json` continua lá mas não tem efeito; a API recebe CSP pelo Helmet.
9. **`client/index.html` é compartilhado.** O CRM recebe título e `noindex` por script e,
   desde 07/10, `robots.txt` próprio (`Disallow: /`) e nenhum pixel. Crawlers que não
   executam JS ainda veem o `<head>` da loja no host do CRM.
10. **Cobertura de testes:** 639 testes (07/10). A loja tem testes de regras puras e
    "guards" que leem o código-fonte; nenhum teste executa o handler do webhook nem o
    `createOrder` contra um banco simulado.
10a. **Importação de planilha marca e-mail como confirmado** *(achado em 26/09)* —
    confirmar com o dono antes de mudar.
11. **Schema sem foreign keys declaradas.**
11a. **Loja — pendências da auditoria de 07/10** (detalhes no registro):
    reconciliação de pagamento só roda 1×/dia junto com o cron de carrinho (pedido pago com
    webhook perdido pode esperar até 24 h); `trackCart` público permite agendar mensagens
    de recuperação para qualquer telefone (1 cadência por número a cada 30 dias); rastreio
    aceita telefone completo como alternativa ao token; rate limit em memória (por
    instância serverless); dinheiro em float/texto; carrinhos abandonados sem pedido nunca
    são apagados (LGPD — apagar dado é decisão do dono).
12. **Vita Zap (extensão do WhatsApp Web)** *(versão 0.7.45, 30/10/2026)* — implementada em
    extensoes/vita-zap/ (projeto separado; CRM na barra do WhatsApp Web, lembretes de follow-up,
    campanhas, atalhos de reagendamento 30d/45d/60d, tags do CRM, busca limpa de contatos e pausa na varredura).
    v0.7.45: segurança P0 (restrição de optional_host_permissions), teto de 5.000 contatos únicos na varredura e proteção de homônimos sem telefone.
    Publicada no site do CRM em /vita-zap. Plano: docs/PLANO-CAMPANHAS-WHATSAPP.md.
12a. **Vita Zap: sugestão de resposta com IA, lado servidor** *(02/12/2026)* — `zapIa.sugerirResposta` (logado),
    `zapIa.estadoSugestaoResposta` (logado) e `zapIa.definirSugestaoResposta` (admin). **Desligada por padrão**: o interruptor é a
    linha `zap_ia_sugestao_resposta` em `app_settings` (sem tabela nem coluna nova; sem linha = desligado), ligado no card
    "Vita Zap: sugestão de resposta com IA" em `/ai-settings`. A IA só devolve 1–2 textos (até 400 caracteres); nada envia. Máscara de
    CPF/CNPJ/telefone/e-mail/PIX/dígitos longos no servidor (`server/lib/zapIaResposta.ts`), trava `textoSugeridoSeguro` + regras extras
    (sem número+unidade ou promessa que não esteja na conversa), conteúdo nunca logado. Limite 60 pedidos/dia por usuário.
    **Impacto nos limites:** cada clique em "Sugerir resposta"/"Outra" = 1 chamada à cadeia de IA (≤ ~400 tokens de saída, prompt de
    ~1–2 mil tokens); 60/dia/usuário × atendentes ativos é o teto, e só gasta se o admin ligar e o atendente ativar. O contador do
    limite é em memória por instância serverless (zera no cold start e não é compartilhado entre instâncias): é freio, não garantia.
    Prazo total 25 s (8 s por provedor). Sem tabela de uso de IA no sistema: só uma linha `[ZAP_IA_SUGESTAO]` nos logs da Vercel
    (usuário, dia, tamanho enviado, provedor; nunca conteúdo). Leitura do interruptor = 1 `SELECT` em `app_settings` por chamada.
    **O que NÃO foi medido:** qualidade/tom das sugestões com IA real, taxa de sugestões reprovadas pela trava, latência real da
    cadeia, consumo real de cota dos provedores, comportamento do contador com várias instâncias.
12b. **Vita Zap: Triagem, lado servidor** *(02/12/2026, extensão 0.7.75)* — dois procedimentos novos, só aditivos (nada existente mudou):
    `zapCrm.situacaoLembretes` (logado) devolve numa só consulta os lembretes FUTUROS e VENCIDOS dos leads do próprio atendente
    (`meusLeadsFilter`, inclusive para o admin; pendentes, lembrete ligado, com telefone; vencido só se não convertido), até 3000 itens
    com `truncado`; usa as colunas/índices que `tasks` já tem (sem tabela, coluna nem `SCHEMA_VERSION` novos). `zapIa.triarConversa`
    (logado) classifica UMA conversa sob pedido: `intencao`, `precisaContatoAgora` sim/nao/talvez, `motivo`, `acaoSugerida`
    (responder/lembrete/fase/nao_enviar/nada), `dataSugeridaLembrete?`, `faseSugerida?`. Mesmas proteções de `sugerirResposta` (máscara de
    CPF/CNPJ/telefone/e-mail/PIX, conteúdo nunca logado, `textoSugeridoSeguro` nos textos devolvidos, prazo 25 s). Por que não reusar
    `avaliarReativacao`: ela força "delicado" quando o cliente falou por último, que é exatamente o caso da triagem. Lógica em
    `server/lib/zapIaTriagem.ts`. Não depende do interruptor da sugestão de resposta.
    **Impacto nos limites:** `situacaoLembretes` = 1 `SELECT` por varredura completa ou clique em "Atualizar" (sem polling, sem cron);
    `triarConversa` = 1 chamada à cadeia de IA por conversa analisada (≤ 350 tokens de saída), só sob clique, até 30 por pedido na
    extensão; teto de 200/dia por usuário (contador em memória por instância serverless: freio, não garantia). Log: uma linha
    `[ZAP_IA_TRIAGEM]` (usuário, dia, tamanho, provedor; nunca conteúdo).
    **O que NÃO foi medido:** plano de execução da consulta no Neon real (índice em `reminder_date` não confirmado), qualidade da
    classificação com IA real, latência da cadeia.

12c. **Vita Zap: backup automático no CRM, lado servidor** *(03/12/2026; a extensão que o usa é a 0.7.77)* — router novo `zapBackup`
    (`server/routers/zapBackup.ts`, regras em `server/lib/zapBackup.ts`, SQL em `server/lib/zapBackupStore.ts`) e tabelas novas
    `zap_backups` (cópia gzip em `dados BYTEA`), `zap_backup_partes` (envio em andamento) e `zap_backup_limite` (contador diário).
    `enviar` (logado) recebe o gzip em base64 em partes de até 3 MB (a Vercel Hobby corta o corpo em 4,5 MB), monta na última parte,
    confere tamanho, SHA-256, cabeçalho gzip e tamanho original, e grava. Máximo 8 MB comprimidos por cópia; 6 envios/dia por usuário
    (contador no banco); conteúdo idêntico ao já guardado só renova a data. Retenção a cada gravação: as 4 últimas por usuário e teto
    global de 50 MB (apaga a mais antiga de quem tem mais cópias; a mais recente de cada usuário nunca sai; só toca em `zap_backups`).
    Partes órfãs (> 1 h) são apagadas no início de cada envio (sem cron). `listarMeus` (metadados), `baixar` (uma parte por chamada, até
    ~2,8 MB em base64; atendente só o próprio, admin/gerente qualquer um) e `resumoEquipe` (admin/gerente). Tela: seção "Backups do
    Vita Zap" em Atendentes (só admin): situação por atendente, alerta "sem backup há mais de 2 dias" e botão Baixar (gera o .json).
    Também corrigido em `migrate.ts`: o `INSERT INTO tags ... SELECT unnest(tags) FROM tasks` rodava antes do `ADD COLUMN tags` e
    quebrava em banco sem a coluna; agora roda depois (teste estático em `tests/zap-backup.test.ts`).
    **Impacto nos limites:** Neon armazenamento: cada cópia comprimida deve ficar em centenas de KB (medida sintética: 1,8 MB de JSON
    viram 135 KB, 7%; dado real comprime menos, estimar até ~0,5 MB); 4 cópias x ~10 atendentes ≈ 5 a 20 MB, com teto duro de 50 MB
    (10% dos 0,5 GB; o banco já usa ~150 MB). Neon compute: ~1 escrita por atendente, 2x/dia, em ~8 a 12 consultas curtas (horários
    11:45 e 17:45, em geral com o banco já acordado); sem polling, sem cron. Vercel: cada requisição ≤ ~3,1 MB; função roda
    segundos. Banco de Neon transfere ~2x o tamanho da cópia por envio (parte gravada e relida na montagem).
    **O que NÃO foi medido:** latência e custo em CU-h no Neon real; comportamento do `bytea` de 8 MB pelo driver HTTP do Neon
    (testado apenas em PGlite com o mesmo SQL e em memória); tamanho real das cópias dos atendentes.
    v0.7.78 (servidor, 03/12/2026): query **`zapCrm.ultimasCompras`** (protectedProcedure, só leitura, sem tabela/coluna/índice) para o filtro
    "Última compra" da prévia do Vita Zap. Devolve, dos leads DO PRÓPRIO atendente (meusLeadsFilter, inclusive admin) com telefone e dos pedidos do
    PRÓPRIO vendedor (mesma regra de pedidos da carteira do Radar; o Radar não mudou), uma linha por telefone:
    `{telefone (DDD+número, sem 55), ultimaCompraEm (pedido faturado; faturadoEm, senão criadoEm) | null, totalPedidos (faturados), pedidosEmAberto, nomeCliente (até 40)}`
    + `truncado` + `consultadoEm`. Limite 5000 telefones; leitura até 20000 leads/pedidos. Lógica pura em `server/lib/zapUltimasCompras.ts`,
    testes em `tests/zap-ultimas-compras.test.ts`. **Impacto nos limites:** 3 `SELECT` curtos por chamada (vendedor, leads, pedidos; sem ler `itens`),
    só quando a extensão gera a prévia com o filtro ligado ou o atendente clica em Atualizar (cache de 30 min na extensão); sem polling, sem cron.
    Resposta ≤ ~5000 linhas (~600 KB no pior caso). **O que NÃO foi medido:** latência e custo em CU-h no Neon real; volume real de pedidos por vendedor.
12d. **Vita Zap: Carteira (servidor + tela do CRM)** *(03/12/2026; a extensão que a usa é de outro trabalho)* — o que o atendente marca na
    extensão (fase, etiquetas COMERCIAIS, notas, vínculo com lead) fica gravado no CRM e o admin/gerente administra tudo em
    `/admin/carteira-vitazap` ("Carteira Vita Zap", item de menu para admin, gerente e atendente; o atendente só vê/edita a própria).
    **Regra do dono:** o contato entra na carteira se (a) está vinculado a um lead/tarefa, OU (b) tem fase no funil, OU (c) tem pelo menos uma
    etiqueta comercial (id do catálogo `tags`). Etiqueta interna da extensão (ex.: "CORRETORES DE SAL") nunca sobe: a extensão só manda ids do
    catálogo, e contato que não passa na regra é ignorado (nada gravado). Etiqueta de cliente nova na extensão: `zapCarteira.criarEtiqueta`.
    **Decisão de modelo:** `zap_funil` foi AMPLIADO (não há tabela 1:1) — o contato já tinha chave, responsável, histórico e isolamento
    atendente×staff ali. Colunas aditivas: `etiquetas INTEGER[]`, `notas JSONB`, `ultima_conversa_em`, `task_id`, `cidade`, `uf`; e `tags.origem`
    ('crm' padrão | 'vitazap'). "Na carteira" é DERIVADO das colunas (`server/lib/zapCarteiraSql.ts`), sem flag guardada; contato com etiqueta ou
    lead (mesmo sem fase) não fica "livre" para outro atendente pegar (`podeAlterarLinha`/`planejarSalvar` ganharam `noCarteira`; o
    comportamento antigo é o mesmo quando ele é falso). `zapFunil.listar` continua sem `desde` só com quem tem fase e com os MESMOS campos
    (teste fixa isso); com `desde`, linhas só de carteira chegam como `fase: null`, que a extensão antiga ignora. Migração: `ensureZapCarteira()`
    (ALTERs `IF NOT EXISTS` + GIN em `etiquetas` + índice parcial em `task_id`) chamada por `ensureZapFunil`; `ensureRecentSchema` agora também
    confere as 6 colunas e `tags.origem`; `SCHEMA_VERSION` = `2026-12-03b`; o índice por responsável já existe (`zap_funil_resp_atualizado_idx`
    começa por `responsavel_user_id`). Excluir uma etiqueta do catálogo (`tags.delete`) tira o id dos contatos.
    **Router `zapCarteira`** (sem polling; `server/routers/zapCarteira.ts`, regras puras em `server/lib/zapCarteira.ts`): `criarEtiqueta`,
    `sincronizar` (lote 200), `listar` (extensão puxa o que o admin mudou; paginado por id), `remover`, e para a tela `listarTudo` (50 por página),
    `detalhe`, `editar`, `buscarLeads`, `exportarCsv` (só staff; UTF-8 BOM, `;`). Mesmas regras de posse do funil: contato de outro responsável
    recusa o atendente ("já é acompanhado por FULANO"); staff altera e o responsável continua. Etiquetas do contato com lead do PRÓPRIO atendente
    são espelhadas em `tasks.tags` (mantendo as do lead; nunca "Email Confirmado"/"ativo"); a gravação é direta e NÃO dispara as automações de
    e-mail "tag adicionada" de `tasks.update`. Notas: id estável vindo da extensão, 2000 caracteres, 50 por contato (excesso vira aviso, não erro).
    **Limites:** 20.000 contatos na carteira (recusa com mensagem), 30 etiquetas por contato, catálogo até 500 etiquetas.
    **Impacto nos limites (Neon Free):** sem cron nem polling; só roda quando a extensão sincroniza (ao mudar uma marcação, em lote) ou o admin
    abre a tela. Armazenamento: ~1 KB por contato típico (linha ~350 B + ~450 B de 2 notas curtas + índices ~200 B) → **5.000 contatos ≈ 5 MB**,
    20.000 ≈ 20 MB (de 500 MB; hoje ~150 MB usados). Teto teórico pesado: 50 notas × 2.000 caracteres = 100 KB por contato (comprimido pelo
    TOAST), improvável; acompanhe o tamanho da tabela. Leitura: `sincronizar` = 3–5 `SELECT` curtos + 1 `count(*)` (só se há contato novo; varre
    até 20.000 linhas) + 1 `INSERT`/`UPDATE` por contato; `listarTudo` normal = 1 `count` + 1 página de 50 + leads/pedidos só desses 50;
    **ordenar por última compra, "sem comprar há N dias" e exportar leem a carteira inteira (até 20.000 linhas) e até 20.000 leads e pedidos**
    (compute maior; só admin/gerente, ao filtrar). **O que NÃO foi testado:** nada contra o Neon real (banco mockado; SQL gerado conferido em
    trechos), a migração em banco real, a tela no navegador (só `tsc`/build), concorrência real, latência/CU-h, e a extensão (outro agente).
    Contrato completo e decisões: `coordenacao/registro/2026-12-03-claude-carteira-vitazap.md`.

### 🔵 Operacional
12. Pedidos com PIX inline (sem `mpPreferenceId`) não aparecem em `listOrders`.
13. Frete da caixa de 10 kg saiu R$ 200,88 (PAC p/ SP) — mais caro que o produto. Decisão
    comercial, não bug.
14. B2B Sprints 2–4 (pipeline comercial, prospecção manual assistida, outbound) não
    começaram. Domínio secundário só é necessário no Sprint 4.

---

## 7. Estado do Git — atenção

**`origin/main` é a linhagem de produção.** É o que a Vercel publica.

A divergência que assustava em 11/08 se resolveu: `origin/claude/sharp-fermat-nY6Bf`
está hoje **0 commits à frente e 397 atrás** da `main` (verificado em 13/08). Não tem
nada exclusivo — pode ser apagada sem perder trabalho. O mesmo vale para a maioria das
27 branches remotas, quase todas `claude/*` de sessões antigas.

**Antes de commitar:** rode `git fetch origin main` e `git log --oneline -3`. A cópia
local em `Downloads/sal-vita-vendas-atual` já ficou 4 commits atrás sem ninguém notar.

**Não force-push em `main`.** Se precisar publicar, abra PR: o workflow `typecheck` roda
no PR e a Vercel gera preview, então dá para verificar antes do merge — foi assim que os
PRs #12 e #13 foram validados.

---

## 8. Os outros arquivos .md

Leia sob demanda, não todos:

| Arquivo | Para quê |
|---|---|
| `CLAUDE.md` | Convenções de código, estrutura de pastas, variáveis de ambiente |
| `HANDOFF.md` | Diário longo de sessões; detalhes da VPS/WhatsApp e erros já cometidos |
| `RELATORIO-PREMIUM-2026-08-09.md` | Auditoria da loja (12 achados) — a mais recente |
| `RELATORIO-AUDITORIA-PREMIUM.md` | Auditoria anterior (02/07); os 3 críticos já foram corrigidos |
| `PLANO-PROSPECCAO-B2B.md` | Estratégia B2B completa (25 partes) |
| `PLANO-FINAL-EXECUCAO-B2B.md` | Execução B2B por sprints + prompt do agente executor |
| `FATURAMENTO_PLAN.md`, `REMINDER_IMPLEMENTATION.md` | Módulos do CRM de lembretes |
| **`HANDOFF-HERMES.md`** | **Regras de trabalho para qualquer agente: fluxo, portões, erros já cometidos, permissões** |
| **`coordenacao/`** | **Quem está trabalhando em quê agora (`ativo/`) e o histórico de cada sessão (`registro/`)** |
| `AGENTS.md`, `GEMINI.md` | Porta de entrada para agentes — apontam para o `HANDOFF-HERMES.md` |
| `CLAUDE_PROMPT.md` | Config antiga de ferramenta de IA |
| `RETOMAR.md`, `SESSAO-2025-05-25.md` | Históricos antigos, provavelmente obsoletos |

---

## 9. Coordenação entre IAs e fim de sessão

**Outras IAs trabalham neste repositório ao mesmo tempo.** O protocolo completo está em
`coordenacao/README.md`. Resumo:

- **Antes de começar:** leia `coordenacao/ativo/` (quem está trabalhando em quê agora) e
  as últimas entradas de `coordenacao/registro/`. Crie a sua reivindicação e **publique
  antes de alterar código**. Nunca toque arquivos da reivindicação de outro agente.
- **Ao terminar:** preencha a reivindicação e mova para `coordenacao/registro/`. Depois
  atualize **este arquivo**: o que concluiu vai para a seção 5 e sai da seção 6; registre
  qualquer armadilha nova. Se você quebrou alguma das 6 regras da seção 1 e aprendeu algo,
  escreva lá — foi assim que essa lista nasceu.

`coordenacao/registro/` guarda o detalhe de cada sessão; este arquivo guarda o resumo do
que é verdade hoje.
