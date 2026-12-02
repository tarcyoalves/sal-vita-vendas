# Vita Zap 0.7.75: Triagem depois da varredura (extensão)

- **Agente:** claude
- **Início:** 2026-12-02
- **Status:** em andamento
- **Branch:** `claude/magical-fermi-wrdxjy` (main não é tocado pela extensão; `npm run publicar` NÃO será rodado)

## Objetivo
Depois da varredura, separar quem precisa de contato SEM abrir conversas (camada 1, função pura `triar`) e, só sob pedido e só em dois grupos,
analisar até 30 conversas com IA (camada 2, `zapIa.triarConversa` já em main, commit 76776cf). Consulta `zapCrm.situacaoLembretes` 1 vez por varredura.

## Arquivos e áreas que vou tocar
Só `extensoes/vita-zap/`: `src/shared/triagem*.ts` (novos), `src/sidepanel/Triagem*.tsx` (novos), `triagem-motor.ts` (novo), `Hoje.tsx`, `Varredura.tsx`,
`trava-whatsapp.ts`, backup (schema opcional), testes, README, versão 0.7.75.

**Não vou tocar em:** `server/`, `client/`, `api/`, o envio automático, a pasta `dist` publicada.

## Progresso
- [ ] código + testes
- [ ] build, zip e push da branch
