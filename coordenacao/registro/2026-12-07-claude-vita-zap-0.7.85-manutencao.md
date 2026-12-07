# Vita Zap 0.7.85: manutenção apontada pela auditoria do Antigravity

- **Agente:** claude
- **Início:** 2026-12-07 18:00 BRT
- **Fim:** 2026-12-07 18:40 BRT
- **Status:** concluído
- **Branch:** `claude/magical-fermi-wrdxjy`

## Objetivo

Corrigir os achados de manutenção do relatório de auditoria (somente leitura) do Antigravity de 07/12/2026: dependências do `package.json`, falso "ATENÇÃO" no passo 4 do autoteste e teste de arquitetura que falha no Windows.

## Arquivos e áreas que vou tocar

- `extensoes/vita-zap/package.json`, `extensoes/vita-zap/package-lock.json`
- `extensoes/vita-zap/src/content/autoteste.ts`
- `extensoes/vita-zap/tests/carteira-arquitetura-080.test.ts` e testes de versão
- `extensoes/vita-zap/public/manifest.json` (versão)

**Não vou tocar em:** servidor (`main`), `Previa.tsx`, `servico-crm.ts` (fatiamento fica para depois).

## Progresso

- [x] dependências (`idb`, `superjson`, `zod` declarados; `clsx` e `lucide-react` removidos; descrição atualizada)
- [x] autoteste passo 4 (id das mensagens sem número deixou de ser aviso)
- [x] teste no Windows (`carteira-arquitetura-080` usa `path.relative`)
- [x] pedido do dono: ler o número de TODA conversa individual logo ao abrir (1,2 s; grupo nunca)
- [x] versão 0.7.85, testes (2.888 de 2.889; só a falha de publicação, esperada), zip local

## Resultado

O número é lido sozinho ao abrir qualquer conversa individual. O autoteste não mostra mais aviso amarelo falso no passo 4. A extensão instala em computador limpo (`npm ci` dentro de `extensoes/vita-zap`).

## Pendente

- Validar no WhatsApp real (autoteste e abrir uma conversa sem número).
- `funil-sync-painel.test.ts` passou 3 de 3 rodadas isoladas aqui; a falha relatada pelo Antigravity no Windows não foi reproduzida.
- Fatiar `Previa.tsx` e `servico-crm.ts` quando houver nova rodada nessas telas.
