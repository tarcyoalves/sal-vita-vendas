# Vita Zap 0.7.85: manutenção apontada pela auditoria do Antigravity

- **Agente:** claude
- **Início:** 2026-12-07 18:00 BRT
- **Fim:** <preencha ao concluir>
- **Status:** em andamento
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

- [ ] dependências
- [ ] autoteste passo 4
- [ ] teste no Windows
- [ ] versão 0.7.85, testes, zip
