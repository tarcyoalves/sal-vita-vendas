# Vita Zap 0.7.66: filtro de região rigoroso, "Conferir um contato" e bloco "ficaram fora por outra regra"

- **Agente:** claude
- **Início:** 2026-12-01
- **Fim:** 2026-12-01
- **Status:** concluído (branch `claude/magical-fermi-wrdxjy`; main não tocado; `npm run publicar` NÃO rodado)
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
- [x] implementação
- [x] testes e portões

## Resultado
Região rigorosa por padrão (sem UF no nome e sem telefone conhecido = FORA com motivo `sem "PR" no nome e sem telefone conhecido para conferir o DDD`;
`Filtros.regiaoMostrarIncertos` + caixa na Prévia volta ao "revisar"), "Conferir um contato" (busca entre varridos, total e última varredura),
bloco "Batem com o nome e a região, mas ficaram fora por outra regra" (`atendeNomeERegiao`, lista branca de "Incluir mesmo assim", confirmação
para campanha recente, nunca para não enviar mais/grupo/só número/trava). Versão 0.7.66.

## Verificado
`npm run check` 0 erros; `npx vitest run`: só tests/publicacao.test.ts falha (aceito); `npm run build` ok, dist/manifest.json 0.7.66 sem localhost.

## Não verificado / pendente
Nada foi testado no WhatsApp real; a Prévia só foi exercitada em jsdom com contatos fictícios. Não foi possível dizer qual regra tirou os contatos
"Edvaldo/Reginaldo/Helio ... Pr" do dono sem os dados dele: o bloco novo e o "Conferir um contato" existem para isso.

## Armadilhas encontradas
- `incluirContatosAgenda` não passava `telefonePorChave` ao filtro: com região rigorosa todos cairiam fora. Corrigido.
- Reativação e Pedir à IA não usam região (só palavra inteira): nada a mudar neles.
