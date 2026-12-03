# Vita Zap 0.7.81 - abrir conversa certa a partir da lista propria + previa sem nomes de icone

- **Agente:** claude
- **Inicio:** 2026-12-03 BRT
- **Fim:** <ao concluir>
- **Status:** em andamento
- **Branch:** `claude/magical-fermi-wrdxjy`

## Objetivo

Bug urgente da 0.7.80: ao clicar num contato na lista propria (aba "Negociando"), a busca do
WhatsApp e preenchida mas a conversa que fica aberta e a anterior (risco de escrever ao contato
errado). Corrigir a abertura (identidade conferida, lista sai da frente, aviso se falhar) e a
previa da ultima mensagem que mostra nomes de icones ("wds-ic-read").

## Arquivos e areas que vou tocar

- `extensoes/vita-zap/src/content/crm/lista-propria.ts`, `acao-pendente.ts`, `barra-superior.ts`
- `extensoes/vita-zap/src/content/execucao.ts`, `lista.ts`, `varredura.ts`, `abrir-conversa.ts`
- `extensoes/vita-zap/tests/`, README, package.json/lock, manifest (versao 0.7.81)

**Nao vou tocar em:** `server/`, `client/`, `api/`, `main`.

## Progresso

- [ ] reproduzir (harness + vitest)
- [ ] corrigir abertura
- [ ] corrigir previa
- [ ] repassar abas
- [ ] versao 0.7.81, portoes, zip
