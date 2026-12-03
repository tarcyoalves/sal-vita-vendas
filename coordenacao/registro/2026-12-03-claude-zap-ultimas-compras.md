# Vita Zap: query zapCrm.ultimasCompras (servidor)

- **Agente:** claude
- **Início:** 2026-12-03
- **Fim:** 2026-12-03
- **Status:** concluído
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

- [x] lógica pura + testes
- [x] procedure + testes de fiação
- [x] portões e publicação

---

## Resultado

Nova query `zapCrm.ultimasCompras`: uma linha por telefone dos leads do próprio atendente, com a última compra faturada, pedidos faturados,
pedidos em aberto e nome curto. Consumida pela extensão Vita Zap 0.7.78 (filtro "Última compra"). O Radar não foi alterado.

## Commits

Ver `git log origin/main` (commit "feat(zap): ultimasCompras query").

## Verificado

- `npm run check` 0 erros; `npm test` 169 arquivos, 2719 testes passando; `npm run build:api` OK (api/bundle.js regenerado).

## Não verificado / pendente

- Nada contra o banco Neon real (testes com banco mockado e SQL conferido). Latência e volume reais de pedidos.

## Armadilhas encontradas

- Pedido sem tarefa do atendente com o mesmo CNPJ (ou vínculo taskId) não tem telefone: não aparece. Igual à carteira do Radar.
- `fat_orders.faturado_em`/`criado_em` são texto: parseados com `new Date`; inválido vira "sem data".
