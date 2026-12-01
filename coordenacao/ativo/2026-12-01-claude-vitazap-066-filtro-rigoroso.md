# Vita Zap 0.7.66: filtro de região rigoroso, "Conferir um contato" e bloco "ficaram fora por outra regra"

- **Agente:** claude
- **Início:** 2026-12-01
- **Status:** em andamento
- **Branch:** `claude/magical-fermi-wrdxjy` (main não tocado; reivindicação publicada na branch por ordem do dono)

## Objetivo
Queixa do dono: com "CLIENTE", palavra inteira e região PR, a prévia mostrou 1 entrando e 38 em "revisar" (sem telefone para conferir o DDD), e
contatos que atendem nome e região não entraram sem que ele visse qual regra os tirou. Região passa a ser rigorosa (exclui quem não dá para
conferir), a prévia ganha "Conferir um contato" e um bloco com quem bate com nome e região mas ficou fora por outra regra.

## Arquivos e áreas que vou tocar
- `extensoes/vita-zap/src/shared/filtros.ts`, `exportar.ts` e um módulo novo em `src/shared/` (conferir contato / agrupar por motivo)
- `extensoes/vita-zap/src/sidepanel/Previa.tsx`
- testes de filtros/região/prévia, README, versão 0.7.66

**Não vou tocar em:** CRM Lembretes (raiz do repo), loja Premium, Reativação e Pedir à IA (não usam região).

## Progresso
- [ ] implementação
- [ ] testes e portões
