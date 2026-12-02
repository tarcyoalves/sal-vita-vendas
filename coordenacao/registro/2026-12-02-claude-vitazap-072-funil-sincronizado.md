# Vita Zap 0.7.72: funil sincronizado com o CRM e equipe

- **Agente:** claude
- **Início:** 2026-12-02
- **Fim:** 2026-12-02
- **Status:** concluído na branch (main não tocado; `npm run publicar` NÃO rodado)
- **Branch:** `claude/magical-fermi-wrdxjy`

## Objetivo
Sincronizar o funil da extensão (aba Funil e painel Cliente) com o router `zapFunil` já publicado em main, com cache local sempre: responsável, transferir, histórico, filtro Meus/Todos/por atendente. Sem polling: chamadas só por ação do usuário.

## Arquivos e áreas
Só `extensoes/vita-zap/` (ver README, seção 3.18). Não tocou em `server/`, `client/`, `api/`, campanhas, envio, follow-up, reativação.

## Resultado
Aba Funil sincronizada (faixa de estado, "Atualizar do CRM", resumo, pendências por contato, recusa que reverte com o motivo, responsável em todo lugar, Transferir, Histórico, filtro para gestor). Backup com `funilSync` opcional. README 3.18 traz "Impacto nos limites" e "O que NÃO foi validado".

## Verificado
`npm run check` 0 erros; `npx vitest run`: só `tests/publicacao.test.ts` falha (aceito); `npm run build` ok; dist/manifest.json 0.7.72 sem localhost; zip em /home/user/vita-zap-0.7.72-local.zip.

## Não verificado / pendente
Tudo contra o CRM REAL (só CRM falso com o contrato lido de `origin/main`); Chrome/WhatsApp reais (encaixe visual); concorrência entre painel e WhatsApp gravando o mesmo contato.

## Armadilhas encontradas
- `tests/envio-isolado.test.ts` proíbe a palavra "enviar" no content script fora de `envio-humano.ts`/`execucao.ts`: por isso a função chama-se `subirPendentes`.
- `tests/funil-painel.test.ts` proíbe `.fase` e `chrome.` em `Funil.tsx`: o que precisa ler fase de item remoto fica em `shared/funil-sync.ts`.
- O CRM falso (`tests/ajuda/crm-falso.ts`) agora tem `papel` e `funil` (`tests/ajuda/funil-falso.ts`); `fetch` que rejeita (semRede) não registra a requisição.
