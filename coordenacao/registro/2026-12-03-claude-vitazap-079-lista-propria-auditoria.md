# Vita Zap 0.7.79: lista própria nas abas por etiqueta/funil, selos na busca e auditoria funcional

- **Agente:** claude
- **Início:** 2026-12-03
- **Fim:** 2026-12-03
- **Status:** parcial (na branch; nada publicado)
- **Branch:** `claude/magical-fermi-wrdxjy` (extensão; não toca em `main`)

## Objetivo

1. Abas personalizadas (por etiqueta/fase) e abas do funil mostravam só as linhas que o WhatsApp tinha renderizadas (lista virtualizada),
   enquanto o contador contava pelos dados guardados. Passam a mostrar uma lista própria da extensão, com a mesma função de seleção do contador.
2. Selo da lista não aparecia em resultado de busca e o modo lateral era quase invisível.
3. Auditoria funcional completa com WhatsApp falso (harness Playwright) e correção dos defeitos claros.

## Arquivos e áreas que vou tocar

- `extensoes/vita-zap/src/content/crm/` (index.ts, novo lista-propria.ts, linha-extra.ts, faixa-selos.ts, estilo.ts)
- `extensoes/vita-zap/src/shared/crm-abas.ts`
- `extensoes/vita-zap/tests/`, `README.md`, `package.json`, `package-lock.json`, `public/manifest.json`
- correções pontuais que a auditoria achar, dentro de `extensoes/vita-zap/`

**Não vou tocar em:** `server/`, `client/`, `api/`, `main`.

## Progresso

- [x] lista própria + testes
- [x] selos (busca, lateral, atraso)
- [x] auditoria e correções
- [x] portões, zip

---

## Resultado

Lista própria nas abas por etiqueta/funil/Acompanhar/chip (contador e lista pela mesma função), selo em resultado de busca, bolinhas no modo lateral, telefone preenchido no painel Cliente, seletor "+ tag" da Prévia só adiciona, backup completo passou a levar as anotações do CRM da extensão, botão "Recuperar etiquetas perdidas" (aba Dados; vários arquivos e backups do CRM; só adiciona). README 3.25. Auditoria (84 itens: 78 ok, 0 defeitos abertos, 6 não testáveis) no scratchpad da sessão.

## Verificado

- `npm run check` 0 erros; `npx vitest run`: única falha `tests/publicacao.test.ts` (site publica 0.7.46); `npm run build`.
- Harness Playwright com WhatsApp falso virtualizado (60 conversas) e CRM falso.

## Não verificado / pendente

WhatsApp Web real (posição da lista própria, bolinhas), IA do CRM, anexos. Perda de etiquetas do dono: causa não reproduzida (nenhum caminho automático de remoção); backups antigos não têm etiquetas de contato. Abas Não lidas/Aguardando/Precisa seguem na lista nativa. Não há "editar aba".

## Armadilhas encontradas

- Os backups completos não levavam `vz.contatos`/`vz.etiquetas` (só o arquivo "Exportar dados do CRM").
- O envio só roda depois de confirmar em Dados "número com mais de 30 dias".
- O teste `backup-crm-arquitetura` restringe quem chama `backupCrmListar` (agora inclui RecuperarEtiquetas.tsx).
