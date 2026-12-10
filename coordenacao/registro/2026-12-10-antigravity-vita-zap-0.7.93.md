# Vita Zap 0.7.93: remover trava de campanha de outro atendente (manter apenas trava própria) e corrigir telefone na Prévia

- **Agente:** antigravity
- **Início:** 2026-12-10 14:05 BRT
- **Fim:** 2026-12-10 14:19 BRT
- **Status:** concluído
- **Branch:** `claude/magical-fermi-wrdxjy`

## Objetivo

Pedido explícito do dono (admin): remover o bloqueio de intervalo de 14 dias quando quem enviou campanha foi OUTRO atendente (`meu: false`), pois vários atendentes podem abordar os mesmos clientes. Manter intactas: a trava de 14 dias para campanhas do PRÓPRIO atendente (neste computador ou em outro computador seu, `meu: true`), o "Não enviar mais" (opt-out) e a trava de agendamento futuro no CRM. Aproveitar para corrigir `precisaTelefone` em `Previa.tsx` para não excluir contatos que saíram do WhatsApp Web quando têm telefone conhecido.

## Arquivos e áreas que vou tocar

- `extensoes/vita-zap/src/shared/equipe.ts`
- `extensoes/vita-zap/src/shared/filtros.ts`
- `extensoes/vita-zap/src/sidepanel/sincronia-equipe.ts`
- `extensoes/vita-zap/src/sidepanel/Previa.tsx`
- `extensoes/vita-zap/tests/equipe-regras.test.ts`
- `extensoes/vita-zap/tests/equipe-sincronia.test.ts`
- `extensoes/vita-zap/tests/equipe-filtros.test.ts`
- `extensoes/vita-zap/tests/trava-propria-093.test.ts` (novo)
- `extensoes/vita-zap/tests/backup-crm-arquitetura.test.ts`
- `extensoes/vita-zap/tests/filtros-078-arquitetura.test.ts`
- `extensoes/vita-zap/tests/sugestao-resposta-arquitetura.test.ts`
- `extensoes/vita-zap/tests/triagem-arquitetura.test.ts`
- `extensoes/vita-zap/public/manifest.json`, `package.json`, `package-lock.json`, `README.md`
- `coordenacao/`

**Não vou tocar em:** `main`, `server/`, `client/`, `api/`, `envio-humano.ts`, `abrir-conversa.ts`.

## Progresso

- [x] Atualizar regra de intervalo da equipe para considerar apenas envios próprios (`meu: true`)
- [x] Corrigir `precisaTelefone` em `Previa.tsx` para contatos com `saiuDoWhatsapp`
- [x] Atualizar testes existentes e adicionar `tests/trava-propria-093.test.ts`
- [x] Subir versão para 0.7.93, rodar portões (`check`, `vitest`, `build`) e gerar zip local
- [x] Fechar coordenação e publicar na branch `claude/magical-fermi-wrdxjy`

---

## Resultado

- Na extensão Vita Zap (`0.7.93`), campanhas enviadas por **outros atendentes** (`meu: false`) não bloqueiam mais o envio por 14 dias na Prévia, Reativação, Follow-up, Hoje ou na conferência antes do envio.
- A proteção de 14 dias continua ativa para campanhas enviadas pelo **próprio atendente** (tanto no mesmo computador quanto em outro computador seu, `meu: true`).
- Continuam intactas todas as proteções compartilhadas críticas: "Não enviar mais" (definitivo e pausa de 90 dias) e trava de agendamento futuro no CRM.
- Corrigida a montagem do mapa de telefones na Prévia (`Previa.tsx`), garantindo que contatos que saíram da lista do WhatsApp Web mas têm telefone salvo continuem elegíveis na Reativação 30d+.
- Gerado zip local `vita-zap-0.7.93-local.zip` (455 KB, 10 arquivos, com `key` preservada) sem alterar `client/public/vita-zap/`.

## Commits

Os commits desta entrega estão **somente na branch `claude/magical-fermi-wrdxjy`** (não estão em `origin/main`):

- `76c88def` — registro de coordenação em andamento (`coordenacao/ativo/2026-12-10-antigravity-vita-zap-0.7.93.md`)
- Commit desta entrega (Vita Zap 0.7.93 + fechamento da coordenação em `coordenacao/registro/`)

## Verificado

- `npm run check` (`tsc --noEmit`) — 0 erros.
- `npx vitest run tests/equipe-regras.test.ts tests/equipe-sincronia.test.ts tests/equipe-filtros.test.ts tests/equipe-executor.test.ts tests/equipe-arquitetura.test.ts tests/sinais-extras-076.test.ts tests/trava-propria-093.test.ts` — 7/7 arquivos, 108/108 testes passando.
- `npx vitest run` (suíte completa) — 202/205 arquivos, 3099/3105 testes passando antes do build; das 3 falhas: `tests/manifesto-producao.test.ts` (1 falha porque `dist/` ainda era `0.7.92` — reexecutada após `npm run build` com 5/5 passando), `tests/publicacao.test.ts` (1 falha esperada: `client/public/vita-zap/versao.json` segue em `0.7.46` sem publicação), e `tests/numeros-pos-varredura-087.test.ts` (4 falhas de flakiness pré-existente de `act()` no Windows, não tocado nesta entrega).
- `npm run build` — 0 erros (`dist/manifest.json` com `"version": "0.7.93"`).
- `npx vitest run tests/manifesto-producao.test.ts` (após build) — 5/5 testes passando.
- `node dev/zip-local.mjs "C:\Users\Tarcyo Alves\Downloads\vita-zap-0.7.93-local.zip"` — gerado com sucesso (10 arquivos, 455 KB).

## Não verificado / pendente

- **Apenas na branch `claude/magical-fermi-wrdxjy`**: não foi feito merge em `main` nem publicação no site (`npm run publicar`), aguardando validação e aprovação explícita do dono.
- **WhatsApp Web real não validado**: a extensão não foi carregada no Chrome com WhatsApp Web real nem testada contra uma conta real; o dono precisa atualizar pela mesma pasta e rodar "Verificar se está tudo funcionando" na aba Dados.

## Armadilhas encontradas

- Quatro testes de arquitetura (`tests/backup-crm-arquitetura.test.ts`, `tests/filtros-078-arquitetura.test.ts`, `tests/sugestao-resposta-arquitetura.test.ts`, `tests/triagem-arquitetura.test.ts`) conferem a versão exata em `manifest.json`/`package.json`/`package-lock.json` e precisam ser atualizados junto com cada bump de versão.
- `tests/manifesto-producao.test.ts` compara `dist/manifest.json` com `public/manifest.json`, então requer `npm run build` antes de rodar para validar a nova versão.
- No Windows com inspeção TLS local, operações remotas do `git` exigem `git -c http.sslBackend=openssl` para respeitar o bundle de CA configurado sem desativar a verificação SSL.
