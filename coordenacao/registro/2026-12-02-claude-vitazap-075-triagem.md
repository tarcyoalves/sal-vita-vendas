# Vita Zap 0.7.75: Triagem depois da varredura (extensão)

- **Agente:** claude
- **Início:** 2026-12-02
- **Fim:** 2026-12-02
- **Status:** concluído na branch (main não tocado pela extensão; `npm run publicar` NÃO rodado). Servidor em main: commit 76776cf
- **Branch:** `claude/magical-fermi-wrdxjy` (main não é tocado pela extensão; `npm run publicar` NÃO será rodado)

## Objetivo
Depois da varredura, separar quem precisa de contato SEM abrir conversas (camada 1, função pura `triar`) e, só sob pedido e só em dois grupos,
analisar até 30 conversas com IA (camada 2, `zapIa.triarConversa` já em main, commit 76776cf). Consulta `zapCrm.situacaoLembretes` 1 vez por varredura.

## Arquivos e áreas que vou tocar
Só `extensoes/vita-zap/`: `src/shared/triagem*.ts` (novos), `src/sidepanel/Triagem*.tsx` (novos), `triagem-motor.ts` (novo), `Hoje.tsx`, `Varredura.tsx`,
`trava-whatsapp.ts`, backup (schema opcional), testes, README, versão 0.7.75.

**Não vou tocar em:** `server/`, `client/`, `api/`, o envio automático, a pasta `dist` publicada.

## Progresso
- [x] código + testes
- [x] build, zip e push da branch

## Resultado
Seção "Triagem da última varredura" no topo da aba Hoje: camada 1 (função pura `triar`, 7 grupos com prioridade e marcas, limiares configuráveis, filtros rápidos desligados por padrão) e camada 2 (IA sob pedido, até 30, só nos grupos "Cliente esperando" e "Negociação parada", trava do WhatsApp dono `triagem`). Uma consulta ao CRM por varredura completa ou "Atualizar". Backup com campo opcional `triagem`. README seção 3.21.

## Verificado
`npm run check` 0 erros; `npx vitest run`: só `tests/publicacao.test.ts` falha (aceito); `npm run build` ok; dist/manifest.json 0.7.75 sem localhost. Testes novos: triagem-{regras,servico,motor,painel,backup,arquitetura}.

## Não verificado / pendente
WhatsApp Web real, IA real, Chrome real, consulta no Neon real (plano de execução), qualidade da classificação.

## Armadilhas encontradas
- `crm-falso.ts` importa o servidor REAL de `server/lib/zapContatos`; esta branch não tem o servidor novo de main, então o falso espelha `zapCrm.situacaoLembretes` e `zapIa.triarConversa` à mão.
- O teste de arquitetura remove comentários antes de procurar marcadores: não use um comentário como âncora de `indexOf`.
- `tests/backup-completo.test.ts` lista as lojas do backup: ao acrescentar uma loja, atualize a lista.
