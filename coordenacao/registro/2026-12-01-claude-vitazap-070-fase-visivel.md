# Vita Zap 0.7.70: fase do funil visível em todo lugar

- **Agente:** claude
- **Início/Fim:** 2026-12-01
- **Status:** concluído (branch `claude/magical-fermi-wrdxjy`; main não tocado; `npm run publicar` NÃO rodado)
- **Branch:** `claude/magical-fermi-wrdxjy`

## Objetivo
Queixa do dono: marcou a fase "Negociando" no painel Cliente e ela não aparecia em lugar nenhum. Mostrar a fase na lista de conversas, no cabeçalho, nas abas do funil, no painel Cliente e num bloco "Em negociação" na aba Hoje; guardar `faseDesde`; quem tem fase sempre aparece na aba Clientes.

## Arquivos e áreas
Só `extensoes/vita-zap/` (shared: crm-tipos, crm-store, crm-abas, crm-clientes, crm-contatos; content/crm: linha-extra, cabecalho, painel-cliente, painel-abas, index, estilo; sidepanel: NaFase, Hoje, Clientes, App; manifest, versão, README, testes). Servidor/CRM da raiz NÃO tocado.

## Resultado
Ver README seção 3.16. Defeito achado: a aba Clientes (`apenasClientes`) escondia contato com fase sem "cliente" no nome (e grupos); a gravação da fase estava correta.

## Verificado
`npm run check` 0 erros; `npx vitest run`: só tests/publicacao.test.ts falha (aceito); `npm run build` ok; dist/manifest.json 0.7.70 sem localhost; zip de dist/ em /home/user/vita-zap-0.7.70-local.zip.

## Não verificado / pendente
WhatsApp Web real: posição do selo na linha da lista e no cabeçalho (só HTML sintético).

## Armadilhas encontradas
Tests que clicam no chip de fase por texto exato precisam aceitar o prefixo "✓ " do chip marcado. A visibilidade padrão das abas de funil depende dos contadores: `abasVisiveis/abaEfetiva` recebem `contagens` (sem elas, todas aparecem como antes).
