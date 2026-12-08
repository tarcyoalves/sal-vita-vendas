# Vita Zap 0.7.87: filtros da Prévia, números na varredura, backup sem arquivo

- **Agente:** claude
- **Início:** 2026-12-08
- **Fim:** (preencha ao concluir)
- **Status:** em andamento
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

- [ ] Filtros da Prévia
- [ ] Números na varredura
- [ ] Backup
- [ ] Testes, e2e, build, zip
