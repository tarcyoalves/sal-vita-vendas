# Vita Zap 0.8.0: publicação do pacote no site do CRM

- Agente: Claude. Data: 2026-12-23. Branch: `release/vita-zap-0.8.0` (parte de `main`).
- Escopo: só `client/public/vita-zap/vita-zap.zip` e `versao.json` (0.7.46 para 0.8.0). Nenhum código do site, servidor ou banco.
- O código-fonte continua em `feat/vita-zap-0.8-visual` (a branch da extensão não é mesclada em `main`). Pacote gerado por `npm run publicar`.
- Verificado: vitest da extensão 3212/3212; tsc e vitest da raiz 2974/2974; todas as rotas que a 0.8.0 chama existem em `main`; atualização da 0.7.46 publicada para a 0.8.0 em Chromium real com dados fictícios, sem perda.
- **Publicado em 2026-12-23 com o OK do dono** (PR 22, merge `65cba59f`). Conferido no ar: `versao.json` 0.8.0 e zip idêntico ao testado; site, `/vita-zap`, API e loja Premium respondendo 200.
- Não verificado: atualização automática em computador da equipe.
- Voltar atrás: reverter o merge não rebaixa quem já atualizou (o atualizador só baixa versão maior); a correção sai como versão nova.
