# Vita Zap 0.7.69: guardar melhor, não perder campanha antiga, tudo mais didático

- **Agente:** claude
- **Início/Fim:** 2026-12-01
- **Status:** concluído (branch `claude/magical-fermi-wrdxjy`; main não tocado; `npm run publicar` NÃO rodado)
- **Branch:** `claude/magical-fermi-wrdxjy`

## Objetivo
Backup automático diário em arquivo (chrome.downloads), período do follow-up configurável (21/45/60/90), "Situação agora", mensagem de zero com a causa, campanhas guardadas, avisos nomeados nos Automáticos, cartão de extensão vazia.

## Arquivos e áreas
Só `extensoes/vita-zap/` (shared: backup-automatico, situacao-followup, followup, banco, automaticos; sidepanel: downloads, backup-automatico, CartaoVazio, Followup, Automaticos, Dados, App, followup-motor; manifest, versão, README, testes). Servidor/CRM da raiz NÃO tocado.

## Resultado
Ver README seção 3.15. Backup gerado no painel (Blob + chrome.downloads, único módulo `sidepanel/downloads.ts`), permissão `downloads` nova no manifesto.

## Verificado
`npm run check` 0 erros; `npx vitest run`: só tests/publicacao.test.ts falha (aceito); `npm run build` ok; dist/manifest.json 0.7.69 com "downloads", sem localhost.

## Não verificado / pendente
Chrome real: download automático, pedido da nova permissão ao recarregar, "Perguntar onde salvar" ligado no Chrome. Backup não inclui contatos/notas do CRM local (têm backup próprio).

## Armadilhas encontradas
Backup vazio sobrescreveria o arquivo bom do mesmo dia da semana: por isso extensão vazia não grava. `ResumoRodada.lidas` agora não conta erro geral (teste ajustado). Testes que fixavam a lista de permissões do manifesto (automaticos-arquitetura, historico-sumindo) ganharam "downloads". Testes que montam o App precisam de IDBFactory novo por teste (o painel não fecha a conexão).
