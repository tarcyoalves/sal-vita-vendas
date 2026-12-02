# Vita Zap 0.7.71: aba Funil (quadro por etapa)

- **Agente:** claude
- **Início:** 2026-12-02
- **Fim:** 2026-12-02
- **Status:** concluído na branch (main não tocado; `npm run publicar` NÃO rodado)
- **Branch:** `claude/magical-fermi-wrdxjy`

## Objetivo
Pedido do dono: aba "Funil" no painel lateral com quadro em colunas por etapa (Novo, Orçamento, Negociando, Fechado, Perdido), contatos como cartões, sem valor/toneladas/ligação com pedido ou lead. Dados locais (fase, faseDesde). Toda leitura/gravação de fase do quadro passa por um único módulo (`shared/funil.ts`) para a sincronização da 0.7.72.

## Arquivos e áreas que vou tocar
Só `extensoes/vita-zap/`: `src/shared/funil.ts` (novo), `src/shared/hoje.ts` (tipo AbaDoPainel), `src/shared/{crm-contatos,repositorio,repositorio-local}.ts` (método `restaurarFase` para o Desfazer), `src/sidepanel/{Funil.tsx (novo),App.tsx,abas.ts,NaFase.tsx,Hoje.tsx,estilo.css}`, `tests/funil*.test.ts(x)`, versão (package.json, lock, manifest), README.

**Não vou tocar em:** `server/`, `client/`, `api/`, campanhas, envio, follow-up, reativação.

## Progresso
- [x] módulo funil, aba, testes, README, portões, zip


## Resultado
Aba Funil (README seção 3.17): uma etapa por vez em 360 px (padrão) ou colunas lado a lado com arrastar e soltar; cartões, ordem, busca, filtro de lembrete vencido, resumo de parados (3/7/14), mover/tirar com Desfazer de 8 s; link "Abrir o Funil" na aba Hoje. Toda leitura/gravação de etapa passa por `shared/funil.ts` (`montarFunil` + `RepositorioFunil`), pronto para a sincronização da 0.7.72.

## Verificado
`npm run check` 0 erros; `npx vitest run`: só `tests/publicacao.test.ts` falha (aceito); `npm run build` ok; dist/manifest.json 0.7.71 sem localhost; zip em /home/user/vita-zap-0.7.71-local.zip.

## Não verificado / pendente
Chrome real: largura de 360 px a olho, arrastar com o mouse, rolagem lateral do modo largo, "Desfazer" fixo no pé. Sincronização com o servidor: 0.7.72.

## Armadilhas encontradas
Cinco abas por linha na barra do painel: ao entrar "Funil", Follow-up passou para a linha 3 (testes de layout em hoje-regras/hoje-painel). A primeira leitura do repositório pode gravar o padrão (contar gravações só depois de um `carregar()`).
