# Vita Zap 0.7.90: ler o telefone no intervalo da campanha e dizer o porquê na faixa

- **Agente:** claude
- **Início:** 2026-12-08 (BRT)
- **Fim:** <preencha ao concluir>
- **Status:** em andamento
- **Branch:** `claude/magical-fermi-wrdxjy`

## Objetivo

O dono abriu uma conversa durante uma campanha de Reativação e a faixa disse "não achei o telefone desta conversa" sem o painel "Dados do contato" abrir sozinho: a leitura automática estava bloqueada pela campanha e ninguém sabia por quê. Fazer a leitura acontecer no intervalo entre contatos, a faixa explicar o motivo quando não lê, e uma trava esquecida do painel não bloquear por 2 h.

## Arquivos e áreas que vou tocar

- `extensoes/vita-zap/src/content/crm/telefone-automatico.ts`, `src/content/ocupacao.ts`, `src/content/crm/faixa-lead.ts`, `src/content/crm/index.ts`, `src/content/index.ts`
- `extensoes/vita-zap/src/shared/telefone-auto.ts`
- `extensoes/vita-zap/src/sidepanel/executor.ts`, `trava-whatsapp.ts`, `carteira.ts`
- testes novos/ajustados em `extensoes/vita-zap/tests/`, versão (manifest, package.json, package-lock.json)
- `coordenacao/`

**Não vou tocar em:** nada fora de `extensoes/vita-zap` e `coordenacao/`; seletores e cliques ficam como estão.

## Progresso

- [ ] Executor publica `livreAte` na trava do painel no intervalo
- [ ] Content lê no intervalo; decisão pura com motivo
- [ ] Faixa mostra o motivo
- [ ] Trava velha (10 min, com renovação)
- [ ] Executor espera leitura em curso antes de abrir o próximo
- [ ] Testes, build, zip
