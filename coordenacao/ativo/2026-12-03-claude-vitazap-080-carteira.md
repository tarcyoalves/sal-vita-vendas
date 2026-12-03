# Vita Zap 0.7.80: Carteira do CRM, etiqueta de cliente x interna, telefone automatico, campanha por etiqueta, editar aba

- **Agente:** claude
- **Início:** 2026-12-03
- **Status:** em andamento
- **Branch:** `claude/magical-fermi-wrdxjy` (extensão; não toca em `main`)

## Objetivo

Extensão passa a usar `trpc.zapCarteira.*` (já em main, 44512b4): etiqueta de cliente x interna, sincronização da carteira, telefone automático,
campanha por etiqueta, editar aba personalizada, backup com pendências.

## Arquivos e áreas que vou tocar

- `extensoes/vita-zap/` (src/, tests/, README.md, package.json, package-lock.json, public/manifest.json)

**Não vou tocar em:** `server/`, `client/`, `api/`, `main`.
