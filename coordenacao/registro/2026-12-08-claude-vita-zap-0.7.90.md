# Vita Zap 0.7.90: número no intervalo da campanha, alinhamento de etiquetas contato/lead, selos sem cobrir a prévia

- **Agente:** claude
- **Início:** 2026-12-08 (BRT)
- **Fim:** 2026-12-08 (BRT)
- **Status:** concluído (zip local; nada publicado no site)
- **Branch:** `claude/magical-fermi-wrdxjy`

## Objetivo

Três pedidos do dono na mesma versão: (1) a faixa dizia "não achei o telefone desta conversa" durante uma campanha de Reativação e o painel Dados não abria sozinho; (2) etiqueta de cliente marcada antes do vínculo não aparecia no popover "Etiquetas do lead" (caso Thainara); (3) selos da lista desenhados por cima da prévia (caso Milson).

## Arquivos e áreas que toquei

- `extensoes/vita-zap/src/content/crm/` (`telefone-automatico`, `faixa-lead`, `faixa-selos`, `linha-extra`, `index`), `src/content/ocupacao.ts`, `src/content/index.ts`, `src/content/selectors.ts`
- `extensoes/vita-zap/src/shared/` (`telefone-auto`, `alinhar-etiquetas` novo, `carteira-sync`, `crm-remoto`)
- `extensoes/vita-zap/src/sidepanel/` (`executor`, `trava-whatsapp`, `carteira`)
- testes novos e ajustados; versão (manifest, package.json, package-lock.json)

## Resultado

- Leitura do número no intervalo: o Executor publica `livreAte` (próximo contato menos 15 s) na trava do painel; o content lê se sobrar 12 s ou mais e nenhuma operação estiver em andamento agora. O pedido `abrirEColar` espera até 8 s uma leitura em curso (`marcarLendoDados`).
- A faixa mostra a linha do motivo ("esperando o intervalo da campanha", "já tentei hoje...", "varredura em andamento", "você está digitando", "painel usando o WhatsApp", "operação acabou de terminar", "já li nos últimos 7 dias"), vinda da função pura `decidirLeituraAutomatica`.
- Trava velha: só vale se renovada há menos de 10 min (antes 2 h). Para isso o painel renova a trava a cada minuto enquanto alguém a segura (intervalo em `trava-whatsapp.ts`, não em `carteira.ts`, por causa do teste "nada periódico" da Carteira).
- Alinhamento contato/lead (`src/shared/alinhar-etiquetas.ts`): só adiciona; etiqueta de cliente do contato vai ao lead (`alterarEtiquetas`), tag do lead que existe no catálogo vira etiqueta de cliente no contato; interna nunca vai ao lead; reservadas e pendências de remoção respeitadas. Roda uma vez por par contato+lead (registro `vz.crm.etiquetasAlinhadas`) ao abrir a faixa, ao vincular (qualquer caminho passa por `aplicar`) e no envio da Carteira (até 30 contatos por envio, só leads do cache local).
- Selos: medida pela borda de baixo de `[data-testid="cell-frame-secondary"]` (seletor novo `previaDaLinha` em `selectors.ts`); linha real sem prévia desenhada = sem medida = faixa lateral; remedida a cada ciclo (já existente). A lista própria das abas desenha os selos na própria linha, não sobre a do WhatsApp, e não muda.

## Commits

Ver `git log` da branch (o hash final está no relatório da sessão).

## Verificado

- `npm run check` sem erros; `npx vitest run`: tudo passa, exceto `tests/publicacao.test.ts` (esperado).
- Testes novos: `telefone-intervalo-090`, `alinhar-etiquetas-090`, `selos-previa-090`.
- `npm run build` e zip local gerados.

## Não verificado / pendente

- Nada rodado no WhatsApp real nem no WhatsApp falso de `dev/e2e/` (sem rodar Playwright nesta sessão).
- Alinhamento: ajustei 4 testes antigos (`etiquetas-crm-076`, `telefone-carteira-083`) porque agora a tag do lead que está no catálogo também chega ao contato, como pedido.
- A heurística do espaço livre da faixa depende de `cell-frame-secondary` continuar existindo; sem ele e sem o cartão, cai no fallback por texto.

## Armadilhas encontradas

- `painel-cliente.ts` só pode chamar `alterarEtiquetas`, `catalogoTags`, `leadDoContato` (teste em `conferencia-auto-076`): a lógica nova ficou em `shared/alinhar-etiquetas.ts` e é chamada por `content/crm/index.ts` e `carteira-sync.ts`.
- `sidepanel/carteira.ts` e demais módulos da Carteira não podem ter `setInterval`.
- A prévia real do WhatsApp pode não ter nenhum nó de texto (só "✓✓" e emojis em `<img>`): medir só por texto deixava a faixa cair em cima dela.
