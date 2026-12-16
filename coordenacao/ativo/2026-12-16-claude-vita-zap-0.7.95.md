# Vita Zap 0.7.95: calculadora de frete no topo do painel

- **Agente:** claude
- **Início:** 2026-12-16 BRT
- **Fim:** (preencher ao concluir)
- **Status:** em andamento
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

- [ ] Regra pura e testes
- [ ] Serviço `zapFrete.obter` com cache de 30 min
- [ ] Interface no topo do painel e testes jsdom
- [ ] Screenshot, versão, build, zip
