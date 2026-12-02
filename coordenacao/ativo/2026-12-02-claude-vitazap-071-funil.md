# Vita Zap 0.7.71: aba Funil (quadro por etapa)

- **Agente:** claude
- **Início:** 2026-12-02
- **Fim:** (preencher ao concluir)
- **Status:** em andamento
- **Branch:** `claude/magical-fermi-wrdxjy`

## Objetivo
Pedido do dono: aba "Funil" no painel lateral com quadro em colunas por etapa (Novo, Orçamento, Negociando, Fechado, Perdido), contatos como cartões, sem valor/toneladas/ligação com pedido ou lead. Dados locais (fase, faseDesde). Toda leitura/gravação de fase do quadro passa por um único módulo (`shared/funil.ts`) para a sincronização da 0.7.72.

## Arquivos e áreas que vou tocar
Só `extensoes/vita-zap/`: `src/shared/funil.ts` (novo), `src/shared/hoje.ts` (tipo AbaDoPainel), `src/sidepanel/{Funil.tsx (novo),App.tsx,abas.ts,NaFase.tsx,Hoje.tsx,estilo.css}`, `tests/funil*.test.ts(x)`, versão (package.json, lock, manifest), README.

**Não vou tocar em:** `server/`, `client/`, `api/`, campanhas, envio, follow-up, reativação.

## Progresso
- [ ] módulo funil, aba, testes, README, portões, zip
