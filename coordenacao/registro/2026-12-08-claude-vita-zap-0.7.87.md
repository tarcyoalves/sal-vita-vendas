# Vita Zap 0.7.87: filtros da Prévia, números na varredura, backup sem arquivo

- **Agente:** claude
- **Início:** 2026-12-08
- **Fim:** 2026-12-08
- **Status:** concluído (zip local na branch; nada publicado no site nem em `main`)
- **Branch:** `claude/magical-fermi-wrdxjy`

## Objetivo

Filtros da Prévia em seções recolhíveis com resumo de uma linha (e fatiar `Previa.tsx`),
busca de números que faltam no fim da varredura (teto 25), e backup no CRM mais frequente
sem arquivo no computador (extra na sincronização da Carteira, após atualizar, restauração
automática só se a extensão estiver vazia).

## Arquivos e áreas que vou tocar

- `extensoes/vita-zap/src/sidepanel/Previa.tsx`, `FiltrosAvancados.tsx`, `previa/` (novo)
- `extensoes/vita-zap/src/sidepanel/Varredura.tsx`, `buscar-telefones-motor.ts`, `Dados.tsx`, `CrmBackup.tsx`, `CartaoVazio.tsx`, `backup-automatico.ts`, `backup-crm.ts`
- `extensoes/vita-zap/src/background/` (backup-crm, onInstalled)
- `extensoes/vita-zap/src/shared/` (backup-crm, backup-automatico, regras novas)
- `extensoes/vita-zap/tests/`, `README.md`, `public/manifest.json`, `package.json`, `package-lock.json`
- `coordenacao/`

**Não vou tocar em:** `server/`, `client/`, `api/`, `main`, qualquer coisa fora de `extensoes/vita-zap` e `coordenacao/`.

## Progresso

- [x] Filtros da Prévia em seções recolhíveis (`src/sidepanel/previa/`)
- [x] Números na varredura (teto 25)
- [x] Backup extra no CRM, depois de atualizar, restauração automática só se vazia, arquivo desligado por padrão
- [x] Testes, e2e (`dev/e2e/previa.mjs`, `dev/e2e/varredura-numeros.mjs`), build, zip

## Resultado

- **Prévia:** topo só com nome, região, período da última conversa (atalhos 21/45/60/90) e "só minha"; resumo de uma linha com "Limpar"; cinco seções recolhíveis fechadas (selo e abertura automática quando há filtro ativo); explicações longas viraram dica de uma linha com "?". Lógica de `shared/filtros*.ts` intacta; `Previa.tsx` de 1.946 para cerca de 1.670 linhas.
- **Varredura:** opção ligada por padrão "Depois da varredura, buscar os números que faltam (clientes e transportes)": até 25 conversas, só leitura, pausa humana, Parar, trava de ocupação, resumo "Números: N achados, M ficaram para a próxima".
- **Backup:** extra na carona da Carteira (mais de 3 h e conteúdo mudou, no máximo 4 por dia), backup depois de atualizar a extensão, restauração automática só com a extensão vazia, cópia em arquivo desligada por padrão para todos, textos da aba Dados atualizados.

## Commits (só na branch, não estão em `main`)

- `17bdc3eb` backup extra, restauração automática, números na varredura
- (commit seguinte) filtros da Prévia, versão 0.7.87, README, e2e e fechamento da coordenação

## Verificado

- `npm run check` sem erros; `npx vitest run`: 3.020 passando, 1 falha (a esperada `tests/publicacao.test.ts`).
- E2E com a extensão real e o WhatsApp falso: `dev/e2e/previa.mjs` (resumo, seções, atalho, selo, Limpar, capturas) e `dev/e2e/varredura-numeros.mjs` (varredura, 25 números lidos de 30 pendentes, 25 painéis "Dados do contato" abertos e fechados, nada digitado, nada enviado, "Números: 25 achados, 5 ficaram para a próxima.").
- Zip local `/home/user/vita-zap-0.7.87-local.zip`.

## Não verificado / pendente

- WhatsApp real (autoteste do dono depois de instalar), restauração automática contra o servidor real, limite de 6 envios/dia do servidor `main` (lido só pela descrição do pedido).
- O gancho do backup extra só existe no painel: marcações feitas no popover do WhatsApp com o painel fechado só disparam o extra na próxima abertura do painel (as janelas 11:45 e 17:45 continuam).
- Não existe filtro de "Transporte" na Prévia, então não criei a seção com esse nome.
- `HANDOFF-ANTIGRAVITY.md` e a skill `.agents/skills/vita-zap/SKILL.md` ainda descrevem a 0.7.84 e o backup em arquivo ligado: ficam fora do escopo (fora de `extensoes/vita-zap` e `coordenacao/`).

## Armadilhas encontradas

- `<details>` fechado ainda deixa o conteúdo no DOM: testes antigos por texto e por rótulo continuaram passando sem mudança, mas um clique de pessoa precisa abrir a seção antes (o e2e faz isso).
- Dois pedidos de backup ao mesmo tempo viram um só envio (`emAndamento`); o extra e o "depois de atualizar" esperam o envio em curso e reconferem as regras, senão o resultado do primeiro "engolia" o pedido.
- `tests/carteira-arquitetura-080.test.ts` só deixa certos arquivos falarem com a Carteira: a busca de números sobe a Carteira por `sidepanel/carteira.ts`.
- O estado do backup em arquivo antigo (`ligado: true` sem a marca `escolhido`) vale como desligado de propósito.
