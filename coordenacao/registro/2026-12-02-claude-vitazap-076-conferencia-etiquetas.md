# Vita Zap 0.7.76: varredura mais precisa (conferência automática) e várias etiquetas do CRM no contato

- **Agente:** claude
- **Início:** 2026-12-02
- **Fim:** 2026-12-02
- **Status:** concluído na branch (main não tocado; `npm run publicar` NÃO rodado)
- **Branch:** `claude/magical-fermi-wrdxjy`

## Objetivo
Pedido do dono: com "Só contatos com conversa já feita por mim", 39 contatos ficaram fora e 38 de 38 tinham mensagem dele.
(A) sinais extras sem abrir conversa, "a conferir" em vez de FORA, conferência automática depois da varredura completa, pausa menor, parada na
primeira mensagem nossa, nova tentativa, resumo, triagem usa os sinais. (B) várias etiquetas do CRM no contato (painel Cliente, lista, filtros,
backup), sincronizando com o lead pelo procedimento que a extensão já usa (`alterarEtiquetas` -> `tasks.update` com `tags`).

## Arquivos e áreas que toquei
Só `extensoes/vita-zap/` (código, testes, README, versão 0.7.76) e esta entrada. Nada em `server/`, `client/`, `api/`, `main`.

## Progresso
- [x] reivindicação publicada
- [x] A) conferência
- [x] B) etiquetas
- [x] testes, build, zip

## Resultado
Ver `extensoes/vita-zap/README.md`, seção 3.22. "A lista não mostra mensagem sua" virou REVISAR ("a conferir"); sinais extras (lead por telefone, equipe,
conferência positiva) fazem o contato entrar; conferência automática depois da varredura completa (60 por rodada, Parar, "Conferir os próximos N");
etiquetas do CRM no painel Cliente com marcação múltipla, sincronizadas com o lead, com pendência e oferta ao vincular.

## Commits
Na branch `claude/magical-fermi-wrdxjy` (ver `git log`).

## Verificado
- `npm run check` — 0 erros
- `npx vitest run` — só `tests/publicacao.test.ts` falha (aceito: exige `npm run publicar`)
- `npm run build` — ok; `dist/manifest.json` 0.7.76 sem `localhost`

## Não verificado / pendente
WhatsApp Web real (leitura que para na primeira mensagem nossa, espera extra, ritmo 0,8-2 s), Chrome real (painel, selo), CRM real (`tags.list`/`tasks.update`
com tags, ids reais), quantos contatos do dono entram só pelos sinais extras. Detalhes na seção 3.22 do README.

## Armadilhas encontradas
- `tests/envio-isolado.test.ts` reprova a palavra "enviar" em qualquer arquivo do content script fora de `envio-humano.ts`/`execucao.ts` (inclusive em texto de tela): use "mandar".
- `tests/seletores-centralizados.test.ts` reprova `querySelector('[aria-label=...]')` no content script; guarde a referência do elemento.
- `tests/triagem-arquitetura.test.ts` trava o texto exato `prepararTriagem(crm, varreduraCompleta(r.avisos ?? []))` em `Varredura.tsx`.
- O ciclo de import `crm-contatos.ts` <-> `etiquetas-crm.ts` foi evitado de propósito (constante `MAX_NOME_ETIQUETA` duplicada, um teste confere).
