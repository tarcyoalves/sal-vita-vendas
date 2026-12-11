# Vita Zap 0.7.94: corrigir rolagem/varredura, gravação em lote, memória comercial CRM e 7 categorias da Reativação 30d+

- **Agente:** antigravity
- **Início:** 2026-12-11 16:02 BRT
- **Fim:** <preencha ao concluir>
- **Status:** em andamento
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
- `extensoes/vita-zap/src/sidepanel/Previa.tsx`
- `extensoes/vita-zap/tests/memoria-reativacao-094.test.ts` (novo)
- `extensoes/vita-zap/tests/backup-crm-arquitetura.test.ts`, `filtros-078-arquitetura.test.ts`, `sugestao-resposta-arquitetura.test.ts`, `triagem-arquitetura.test.ts`
- `extensoes/vita-zap/public/manifest.json`, `package.json`, `package-lock.json`, `README.md`
- `coordenacao/`

**Não vou tocar em:** `main`, `server/`, `client/`, `api/`, `envio-humano.ts`, `abrir-conversa.ts`.

## Progresso

- [ ] Corrigir `rolagem.ts` e `varredura.ts`
- [ ] Criar `memoria-comercial.ts` e sincronia local em `memoria-crm.ts`
- [ ] Atualizar `filtros.ts` e `Previa.tsx` (7 categorias, precedência, pré-checagens)
- [ ] Subir versão para 0.7.94, rodar testes e build, gerar zip local
- [ ] Fechar coordenação e publicar em `claude/magical-fermi-wrdxjy`
