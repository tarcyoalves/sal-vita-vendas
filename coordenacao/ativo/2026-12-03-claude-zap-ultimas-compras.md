# Vita Zap: query zapCrm.ultimasCompras (servidor)

- **Agente:** claude
- **Início:** 2026-12-03
- **Fim:** (preencher ao concluir)
- **Status:** em andamento
- **Branch:** `claude/zap-ultima-compra` (worktree separada), publicada em `main`

## Objetivo

Filtro "Última compra" da prévia do Vita Zap 0.7.78: nova query `zapCrm.ultimasCompras`, uma consulta só, com a última compra
faturada por telefone dos clientes/leads DO PRÓPRIO atendente (mesma regra de pedidos da "Minha carteira" do Radar). Só leitura,
sem tabela, coluna ou índice novo.

## Arquivos e áreas que vou tocar

- `server/routers/zapCrm.ts` (procedure nova, sem mexer nas existentes)
- `server/lib/zapUltimasCompras.ts` (novo, lógica pura)
- `tests/zap-ultimas-compras.test.ts` (novo)
- `api/bundle.js` (regenerado), `ESTADO-DO-PROJETO.md`

**Não vou tocar em:** `extensoes/vita-zap`, `server/routers/prospectingRadar.ts` (comportamento do Radar não muda).

## Progresso

- [ ] lógica pura + testes
- [ ] procedure + testes de fiação
- [ ] portões e publicação
