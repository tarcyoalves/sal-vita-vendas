# Vita Zap 0.7.91: bloqueio permanente de envios (lista negra) na aba Clientes

- **Agente:** claude
- **Início:** 2026-12-08 18:10 BRT
- **Fim:** (preencher ao concluir)
- **Status:** em andamento
- **Branch:** `claude/magical-fermi-wrdxjy`

## Objetivo

Pedido do dono: na aba Clientes, opção de bloqueio permanente de envios (lista negra), com possibilidade de reverter. Reaproveita o "Não enviar mais" (0.7.68): `shared/bloqueio.ts`, `EscolherBloqueio`, loja `naoEnviar`, sincronia com a equipe/CRM. Sem mudar quem é respeitado pelos envios.

## Arquivos e áreas que vou tocar

- `extensoes/vita-zap/src/sidepanel/Clientes.tsx` (botão, selo, filtro "Bloqueados")
- `extensoes/vita-zap/src/sidepanel/EscolherBloqueio.tsx`, `src/shared/bloqueio.ts` (só se preciso)
- testes novos em `extensoes/vita-zap/tests/`
- versão 0.7.91 (manifest, package.json, package-lock.json, testes de versão)

**Não vou tocar em:** servidor/CRM (`main`), regras de envio, `src/content`.

## Progresso

- [ ] reivindicação publicada
- [ ] implementação e testes
- [ ] build, zip, commit e push
