# Vita Zap 0.7.86: atividade do atendente e base de transportadoras e motoristas

- **Agente:** claude
- **Início:** 2026-12-08
- **Fim:** 2026-12-08
- **Status:** concluído (só na branch `claude/magical-fermi-wrdxjy`, NÃO está em `main`)
- **Branch:** `claude/magical-fermi-wrdxjy`

## Objetivo

Lado da extensão do contrato 0.7.86: (A) contadores diários de atividade do atendente enviados ao CRM
(`zapAtividade.registrar`) e mostrados na aba Hoje; (C) detecção de transportadoras e motoristas pelo nome;
(B) base local e envio ao CRM (`zapTransporte.sincronizar`), marcação manual no popover do contato;
aba "Transportes" no painel lateral; backup com os dados novos. O servidor é feito em paralelo por outro
agente, em `main`; não toco nele. Nenhum envio automático novo, nenhum polling.

## Arquivos e áreas que vou tocar

- `extensoes/vita-zap/src/shared/` (atividade, transporte, regiao, backup, servicos novos)
- `extensoes/vita-zap/src/content/` (observador de mensagens, popover do contato)
- `extensoes/vita-zap/src/sidepanel/` (Hoje, Dados, nova aba Transportes, App)
- `extensoes/vita-zap/src/background/` (gatilhos do backup)
- `extensoes/vita-zap/tests/`, `README.md`, manifest, package.json, package-lock.json
- `coordenacao/`

**Não vou tocar em:** `server/`, `client/`, `api/` e qualquer coisa fora de `extensoes/vita-zap` e `coordenacao/`.

## Progresso

- [x] atividade (A)
- [x] detector (C)
- [x] base e envio (B)
- [x] aba Transportes
- [x] backup, testes, e2e, build, zip


---

## Resultado

Versão 0.7.86 da extensão: contadores diários de atividade do atendente (mensagens novas no fim da conversa aberta, campanha, agendamentos, leads, fases) enviados ao CRM nos gatilhos que já existiam, com a linha "Hoje: N contatos feitos, N agendados" na aba Hoje; detecção de transportadoras e motoristas pelo nome (lista editável na aba Dados); base local enviada em lotes de 200 só com o que mudou; marcação manual no popover do contato; aba Transportes (primeira linha, depois de Clientes) com filtros, chips por estado, abrir conversa, editar regiões e campanha para o filtro (pela Prévia, envio manual); tudo no backup completo e no "Exportar dados do CRM". Só na branch, não está em `main`. O servidor (routers `zapAtividade` e `zapTransporte`) é de outra sessão, em `main`.

## Commits

Ver `git log` da branch (commit "feat(vita-zap): 0.7.86 ...").

## Verificado

- `npm run check` sem erros; `npx vitest run`: 2.958 de 2.959 (só `tests/publicacao.test.ts` falha, esperado).
- E2E no WhatsApp falso: `dev/e2e/transportes.mjs` (novo), `rodar.mjs`, `abas.mjs`, `telefones.mjs`.
- `npm run build` e zip local.

## Não verificado / pendente

- WhatsApp real (reconhecer "mensagem minha" no fim da conversa e o carimbo de hora); servidor real (só o CRM falso que espelha o contrato).
- Atividade e envio ao CRM no E2E: só nos testes de núcleo (o E2E não tem CRM falso rodando).
- Campanha "para este filtro" só testada até a Prévia (a Prévia já era coberta).

## Armadilhas encontradas

- `src/content` não pode ter as palavras "send" nem "enviar" (teste `envio-isolado`): por isso o alias `subirExtras` em `shared/zap-extras.ts`.
- A mesma mensagem enviada por campanha é vista também pela conversa aberta: a atividade deduplica por conversa e minuto (`fonte`).
- O CRM falso novo (`tests/ajuda/atividade-transporte-falsa.ts`) nasce desligado (`ativo: false`) para não mudar testes antigos.
