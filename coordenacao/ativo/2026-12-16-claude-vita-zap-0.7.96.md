# Vita Zap 0.7.96: pilha de avisos de lembrete e desvincular lead

- **Agente:** claude
- **Início:** 2026-12-16 BRT
- **Fim:** (preencher ao concluir)
- **Status:** em andamento
- **Branch:** `claude/magical-fermi-wrdxjy`

## Objetivo

Pedido do dono: (1) os avisos de lembrete vencido no WhatsApp Web apareciam um por cima do outro, ilegíveis; fazer uma pilha organizada (máx. 3 + "e mais N"), sem repetir. (2) Permitir desvincular um lead vinculado por engano ao contato.

## Arquivos e áreas que vou tocar

- `extensoes/vita-zap/src/content/crm/` (`popover.ts`, `estilo.ts`, `index.ts`, `faixa-lead.ts`, novo módulo de avisos de lembrete)
- `extensoes/vita-zap/src/shared/` (vínculos, recusa, `carteira-remoto.ts`, `alinhar-etiquetas.ts` se preciso)
- `extensoes/vita-zap/src/background/lembretes.ts` (campo extra na mensagem)
- `extensoes/vita-zap/tests/`, README, manifest/package/package-lock (0.7.96)
- `coordenacao/`

**Não vou tocar em:** servidor (`server/`, `main`).

## Progresso

- [ ] Pilha de avisos e testes
- [ ] Desvincular lead e testes
- [ ] Versão, build, zip, screenshot
