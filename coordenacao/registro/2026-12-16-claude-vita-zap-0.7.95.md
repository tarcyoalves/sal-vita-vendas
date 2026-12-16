# Vita Zap 0.7.95: calculadora de frete no topo do painel

- **Agente:** claude
- **Início:** 2026-12-16 BRT
- **Fim:** 2026-12-16 BRT
- **Status:** concluído (na branch; não vai para `main`)
- **Branch:** `claude/magical-fermi-wrdxjy`

## Objetivo

Pedido do dono: bloco discreto abaixo do logo "Vita Zap", sempre acessível em qualquer aba, onde o atendente digita o frete do motorista (R$ por tonelada) e vê o frete para o cliente por tonelada e por embalagem, em cada cenário (carga batida, paletizada, descarga pela salina; separados, nunca somados), conforme o prazo escolhido. Só frete, sem preço de produto. Fatores, adicionais e embalagens vêm do CRM (`zapFrete.obter`; o lado do servidor é de outro agente, em paralelo). Repositório público: nenhum valor de negócio no código nem em teste.

## Arquivos e áreas que vou tocar

- `extensoes/vita-zap/src/shared/frete.ts` (regra pura), `servico-frete.ts` (chamada ao CRM), `leads.ts`, `servico-crm.ts`, `crm-remoto.ts` (chave de cache)
- `extensoes/vita-zap/src/sidepanel/CalculadoraFrete.tsx`, `App.tsx`, `estilo.css`
- `extensoes/vita-zap/tests/` (frete novos, versão), `dev/e2e/frete.mjs`, README, manifest/package/package-lock (0.7.95)
- `coordenacao/`

**Não vou tocar em:** servidor (`server/`, `main`), nenhuma tabela, nenhum SCHEMA_VERSION.

## Progresso

- [x] Regra pura e testes
- [x] Serviço `zapFrete.obter` com cache de 30 min
- [x] Interface no topo do painel e testes jsdom
- [x] Screenshot, versão, build, zip

---

## Resultado

Bloco "Frete" recolhido logo abaixo do logo "Vita Zap", em qualquer aba: frete do motorista (R$/t, aceita vírgula), prazo e tabela por cenário (batida, paletizada, descarga, separados) com "por t" e uma coluna por embalagem (cartões se houver mais de 3 embalagens). Dados do CRM (`zapFrete.obter`), cache de 30 min, sem timer. Sem login ou sem tabela: mensagens claras. Nenhum valor de negócio no código.

## Commits

- `34ebc9e9` — feat(vita-zap): bump to 0.7.95 with freight calculator at the top of the side panel (branch `claude/magical-fermi-wrdxjy`, não em `main`)

## Verificado

- `npm run check` — 0 erros
- `npx vitest run` — 3151 passam; falham `tests/publicacao.test.ts` (esperado) e `tests/pedido-painel.test.ts` (assunto vazio; falha igual no HEAD 0.7.94, sem relação)
- `node dev/e2e/frete.mjs` (extensão real, painel de 360 px, tabela fictícia no cache): sem rolagem horizontal, topo intacto

## Não verificado / pendente

- Contra o servidor real: o router `zapFrete` é do outro agente (`main`); aqui só o CRM falso.
- Com o WhatsApp real aberto.

## Armadilhas encontradas

- O proxy do `LeadsCRM` manda argumento `undefined` como `null` pela mensagem do Chrome: método com parâmetro opcional precisa aceitar `null` (`freteObter(null)` tem teste).
