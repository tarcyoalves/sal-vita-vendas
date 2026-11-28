# Sales AI: cópia diária do CRM no banco da Loja

- **Agente:** claude
- **Início:** 2026-11-28 BRT
- **Fim:** 2026-11-28 BRT
- **Status:** concluído (publicado com autorização do dono)
- **Branch:** `claude/sales-espelho-crm` (vai para `main` só com autorização do dono)

## Objetivo

O Sales AI consultava o banco do CRM a cada envio (descadastros e último e-mail de campanha), o que
mantém o Neon do CRM acordado a janela inteira. Passa a usar uma cópia diária no banco da Loja, feita
no ciclo do começo da janela. Cópia com mais de 24 h bloqueia o envio. A tarefa no CRM para o
atendente (`ciclo.ts`, saída CRM) não muda.

## Arquivos e áreas que vou tocar

- `server/lib/sales/consultas.ts`, `server/lib/sales/ciclo.ts`, novo `server/lib/sales/espelhoCrm*.ts`
- `server/db/schema.ts` (tabela `sales_crm_espelho` no fim), `server/db/salesMigrate.ts`, `tests/schema-version.lock.json`
- `tests/sales-espelho-crm.test.ts` (novo), docs do Sales AI, `api/bundle.js`

**Não vou tocar em:** banco do CRM (só leitura, uma vez por dia), executor, envio.

## Resultado

- Commit `65b45a6`, merge em `main`. `server/lib/sales/espelhoCrm{,Puro}.ts`, tabela `sales_crm_espelho`
  no banco da Loja, passo `espelho_crm` primeiro no ciclo. Cópia vale 24 h, renova após 20 h, histórico 31 dias.
- `suprimidosCrm` e `ultimoEnvioMarketing` leem a cópia; sem cópia válida = null = envio recusado.

## Verificado

- `npm run check`; vitest 155 arquivos / 2437 testes. Postgres local com CRM e Loja separados: sem cópia
  bloqueia; cópia certa (descadastro, datas, campanha de 60 dias fora); 2º ciclo não acorda o CRM;
  geração mais velha não vira vigente; cópia de 25 h bloqueia; renovação libera.

## Não verificado

- Em produção a cópia só roda quando o ciclo rodar (depende dos segredos do Hermes na Vercel).
- Descadastro feito no CRM leva até 24 h para valer no Premium.
