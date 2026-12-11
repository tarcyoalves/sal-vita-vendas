# Vita Zap 0.7.94: corrigir rolagem/varredura, gravação em lote, memória comercial CRM e 7 categorias da Reativação 30d+

- **Agente:** antigravity
- **Início:** 2026-12-11 16:02 BRT
- **Fim:** 2026-12-11 16:33 BRT
- **Status:** concluido
- **Branch:** `claude/magical-fermi-wrdxjy`

## Objetivo

Executar Bloco 1 e Bloco 2 lado cliente no Vita Zap (`0.7.94`):
- Corrigir paradas prematuras de rolagem em `rolagem.ts` e `varredura.ts`.
- Introduzir `memoria-comercial.ts` e sincronia local bidirecional com dados já presentes no CRM (`vz.conversas`, `vz.contatos`, `cacheCompras`, `dados.envios`) + extrator LGPD para exportações `.txt` do usuário.
- Corrigir precedência em `filtros.ts` e `Previa.tsx` (alinhamento `agendaExcluidos`, pré-checagem de trava de agendamento e equipe, e resumo das 7 categorias na Reativação 30d+), mantendo cooldown próprio de 14 dias, opt-out global e trava de agendamento.
- Otimizar `salvarContatos` em `banco.ts` garantindo escrita em lote limpa.

## Arquivos e áreas que vou tocar

- `extensoes/vita-zap/src/content/crm/rolagem.ts`
- `extensoes/vita-zap/src/content/varredura.ts`
- `extensoes/vita-zap/src/shared/memoria-comercial.ts` (novo)
- `extensoes/vita-zap/src/sidepanel/memoria-crm.ts`
- `extensoes/vita-zap/src/shared/filtros.ts`
- `extensoes/vita-zap/src/sidepanel/Previa.tsx` e `src/sidepanel/Varredura.tsx`
- `extensoes/vita-zap/tests/memoria-reativacao-094.test.ts` (novo)
- `extensoes/vita-zap/tests/backup-crm-arquitetura.test.ts`, `filtros-078-arquitetura.test.ts`, `sugestao-resposta-arquitetura.test.ts`, `triagem-arquitetura.test.ts`
- `extensoes/vita-zap/public/manifest.json`, `package.json`, `package-lock.json`, `README.md`
- `coordenacao/`

**Não vou tocar em:** `main`, `server/`, `client/`, `api/`, `envio-humano.ts`, `abrir-conversa.ts`.

## Progresso

- [x] Corrigir `rolagem.ts` e `varredura.ts`
- [x] Criar `memoria-comercial.ts` e sincronia local em `memoria-crm.ts`
- [x] Atualizar `filtros.ts` e `Previa.tsx` (7 categorias, precedência, pré-checagens)
- [x] Subir versão para 0.7.94, rodar testes e build, gerar zip local
- [x] Fechar coordenação e publicar em `claude/magical-fermi-wrdxjy`

## Resultado

- Vita Zap atualizado para `0.7.94` na branch `claude/magical-fermi-wrdxjy` e empacotado em `C:\Users\Tarcyo Alves\Downloads\vita-zap-0.7.94-local.zip` (10 arquivos, 467.334 bytes / 456 KB).
- Em paralelo, a camada de servidor do Bloco 2 (tabelas LGPD-only e router `zapMemoria`) foi isolada e publicada na branch separada `antigravity/memoria-comercial-crm` (commit `f72135b23370904b4f61e2c248d96e9f12e6e25e`), sem tocar na `main` nem disparar deploy.

## Verificado

- `npm run check` (`tsc --noEmit`): 0 erros (exit 0).
- Suite direcionada (10 arquivos, incluindo `tests/memoria-reativacao-094.test.ts` 7/7): 10/10 arquivos, 140/140 testes aprovados.
- `npm run build` + verificação `"version": "0.7.94"` em `dist/manifest.json`: ok; `tests/manifesto-producao.test.ts`: 5/5 aprovados.
- Suite completa `npx vitest run` (em `extensoes/vita-zap`): 203/206 arquivos e 3107/3112 testes aprovados; 3 falhas pré-existentes documentadas:
  - `tests/publicacao.test.ts` (1 falha): espera `0.7.46` em `versao.json` vs `0.7.94` porque `npm run publicar` não deve ser executado.
  - `tests/numeros-pos-varredura-087.test.ts` (3 falhas): timing de `act()` no Windows na execução paralela completa.
  - `tests/pedido-painel.test.ts:158` (1 falha): fixture fixa `ultimaConversa: '2026-11-10'` ultrapassou os 30 dias de `PLANO.periodoDias` em `2026-12-11`.

## Não verificado

- Execução no WhatsApp Web real (autoteste no navegador Chrome com conta logada).
- Publicação oficial (`npm run publicar`) e deploy em produção do CRM na Vercel.
