# Importador do Radar de Cargas (base aberta de CNPJ da Receita)

Preenche a tabela `radar_establishments` a partir
dos arquivos abertos de CNPJ que a Receita Federal publica. **Cada perfil grava num banco:**
`--perfil cargas` no banco do CRM (`DATABASE_URL`) e `--perfil premium` **só** no banco da Loja
(`ORDERS_DATABASE_URL`). O Premium nunca grava no banco do CRM. Roda **na VPS do dono**,
por fora da Vercel, uma vez por mês — não existe API gratuita que liste empresas por
CNAE e cidade (ver `PLANO-RADAR-CARGAS.md`, item 2 da tabela de correções).

## Onde baixar

Confira o caminho atual no portal de dados abertos do CNPJ antes de baixar — a URL
abaixo é a que se acredita correta em 2026-09, mas a Receita já mudou esse endereço
antes:

```
https://arquivos.receitafederal.gov.br/dados/cnpj/dados_abertos_cnpj/AAAA-MM/
```

Baixe e descompacte:

- `Estabelecimentos0.zip` até `Estabelecimentos9.zip` (10 arquivos)
- `Empresas0.zip` até `Empresas9.zip` (10 arquivos)

Você **não precisa** dos outros arquivos do pacote (Sócios, Simples, CNAEs, Municípios,
Naturezas, Qualificações, Motivos) — o importador só lê Estabelecimentos e Empresas.

**Espaço em disco:** a base completa descompactada passa de 15 GB. Baixe e
descompacte num disco com espaço de sobra; depois de rodar o importador, os arquivos
`.zip` e os `.ESTABELE`/`.EMPRECSV` podem ser apagados (o resultado já está no banco).

## O que o script faz

1. **Passo 1** — lê todos os arquivos `...ESTABELE` linha a linha (streaming, sem
   carregar em memória) e mantém só quem: está com situação cadastral **ativa**, tem UF
   dentro do `--ufs` pedido, e tem CNAE principal ou secundário em `RADAR_ALL_CNAES`
   (`shared/radar.ts`).
2. **Passo 2** — lê os arquivos `...EMPRECSV` e completa razão social e porte dos CNPJs
   básicos coletados no passo 1. Quem não aparece em Empresas fica com o nome fantasia
   (ou "NÃO INFORMADO") no lugar da razão social.
3. Imprime um resumo (linhas por UF, por segmento, descartes por motivo, tamanho
   estimado em MB) e, se não for `--dry-run`, grava no banco em lotes (upsert por
   `cnpj`) e depois **apaga** da tabela quem é das UFs importadas mas ficou de fora
   desta leva (`source_release` diferente — empresa fechou, mudou de CNAE, ou saiu do
   raio pesquisado).

A lógica de parsing e filtro (com testes) está em
`server/lib/radar/receitaParse.ts`; este script só cuida de ler arquivo, CLI e banco.

## Comandos

Sempre rode primeiro com `--dry-run` para conferir os números antes de gravar:

```bash
cd sal-vita-vendas
npx tsx scripts/radar/import-receita.ts --dir /caminho/para/receita-2026-09 --ufs PR,SC,RS --release 2026-09 --dry-run
```

Conferido o resumo, rode de verdade (sem `--dry-run`):

```bash
npx tsx scripts/radar/import-receita.ts --dir /caminho/para/receita-2026-09 --ufs PR,SC,RS --release 2026-09
```

Também aceita arquivos explícitos em vez de `--dir` (útil para testar com um só
arquivo dos dez):

```bash
npx tsx scripts/radar/import-receita.ts \
  /caminho/K3241.K03200Y0.D40913.ESTABELE \
  /caminho/K3241.K03200Y0.D40913.EMPRECSV \
  --ufs PR --release 2026-09 --dry-run
```

### Opções

| Opção | Obrigatória | Para quê |
|---|---|---|
| `--dir <pasta>` | sim (ou arquivos explícitos) | pasta com os arquivos descompactados; o script pega os que têm `ESTABELE` ou `EMPRECSV` no nome |
| `--ufs PR,SC,RS` | sim | UFs a importar — comece pequeno, o Neon free tier é 512 MB por banco (CRM ou Loja, conforme o perfil) |
| `--release 2026-09` | sim | mês da base, grava em `source_release` |
| `--dry-run` | não | só mostra o resumo, não grava nada |
| `--max-mb 150` | não (padrão 150) | o script recusa gravar se a estimativa de tamanho passar disso |
| `--force-size` | não | grava mesmo passando de `--max-mb` |
| `--perfil cargas\|premium` | não (padrão `cargas`) | qual público importar (ver seção Perfil Premium). `ambos` não existe mais: os perfis gravam em bancos diferentes |
| `--incluir-secundario` | não | só com `--perfil premium`: aceita também a atividade **secundária** da empresa (padrão: só a principal). Conservas e temperos continuam só pela principal |
| `--segmentos-premium a,b,c` | não | só com `--perfil premium`: restringe o Premium a essas chaves de segmento (ver abaixo). Padrão: todos, menos os opt-in de volume alto |
| `--skip-cleanup` | não | não apaga os registros antigos das UFs importadas. A limpeza também é pulada sozinha quando há menos de 10 arquivos `ESTABELE` (base incompleta), para não apagar empresas que estão nos arquivos que faltam |

### Proteções

- **Não roda a limpeza se o passo 1 não achou nada.** Se `--dir` estiver errado (pasta
  vazia, ou arquivos de outro layout), o script para antes de apagar o que já existia
  no banco para aquelas UFs.
- **Recusa gravar se a estimativa de tamanho passar de `--max-mb`.** Avisa antes de
  estourar o banco (CRM ou Loja).

## Perfil Premium (`--perfil`): caixa de 10 kg para lojas naturais, empórios, granel…

O mesmo importador alimenta dois perfis, **cada um no seu banco** (tabela `radar_establishments` nos dois):

| `--perfil` | Banco | O que mantém |
|---|---|---|
| `cargas` (padrão) | CRM (`DATABASE_URL`) | Comportamento de sempre: CNAEs de `RADAR_ALL_CNAES` (`shared/radar.ts`). |
| `premium` | Loja (`ORDERS_DATABASE_URL`, e só ela) | Ativa, dentro de `--ufs`, com CNAE Premium (principal ou secundário) de `PREMIUM_SEGMENTS` (`shared/radarPremium.ts`) **e** que passe na regra de nome (CNAE genérico exige palavra-chave no nome fantasia ou na razão social: natural, empório, granel, cerealista, fit…). |

**Regra de atividade (desde 28/11/2026).** Por padrão só conta a atividade **principal** da empresa
(`cnae_principal`). A simulação com a regra antiga, que aceitava a secundária, trouxe 40 a 50% de empresas
fora do público, a maior parte em conservas: restaurante, mercado e padaria com "fabricação de conservas"
como atividade secundária. Com `--incluir-secundario` a secundária também conta, menos em `conservas` e
`temperos_especiarias`, que só entram pela principal. Farmácias e drogarias (CNAE principal 4771701,
4771702, 4771703) nunca entram. O arquivo `--save-filtered` grava a versão da regra (`premium@3`): um
arquivo feito com a regra antiga (inclusive `premium@2`, que não tem a contagem de e-mail) é recusado e
precisa ser gerado de novo.

A tabela do banco da Loja é criada pela migração do Sales AI (`server/db/salesMigrate.ts`) e lida
pela ponte de vendas (`server/lib/sales/ponte.ts`). Sem `ORDERS_DATABASE_URL` o perfil premium
recusa gravar (o `--dry-run` não conecta em banco). O robô de enriquecimento é do Radar de Cargas e
trabalha no banco do CRM: o Premium usa só o contato que a Receita publica.

**E-mail do cadastro (desde 29/11/2026).** Com `--perfil premium`, ao ler a Receita o importador conta, em
**todos** os estabelecimentos das UFs pedidas (qualquer CNAE e situação), quantas empresas diferentes (CNPJ
básico) usam cada e-mail; filiais da mesma empresa contam uma vez. Resultado por linha: 1 = só esta empresa,
2 = duas ou mais. A contagem vai para a tabela `sales_radar_email_receita` do banco da Loja (`cnpj`, `email`,
`empresas_com_email`, `source_release`, `verificado_em`); depois de cada importação saem as linhas de empresa
que deixou o Radar ou trocou de e-mail. A ponte só marca o e-mail como `receita_unica` se a contagem for 1 e
e-mail e release baterem; a elegibilidade ainda recusa contador, nome de pessoa, webmail sem o nome da
empresa no endereço e e-mail compartilhado (`docs/SALES-AI.md`, regra 9). O dry-run imprime, por segmento,
"aproveitáveis / com e-mail / total (webmail com o nome da empresa: N)" e a contagem dos motivos de recusa
(nenhum e-mail é impresso). A regra do webmail é avaliada no envio, com o nome gravado da empresa: mudar a
regra não exige regravar o Radar.

Primeira onda: RN, CE, PB e PE. **Sempre comece pelo dry-run** — ele mostra a contagem por segmento
Premium e o tamanho estimado contra os 512 MB do Neon free tier do banco da Loja (dividido com pedidos e o Sales AI):

```bash
npx tsx scripts/radar/import-receita.ts --dir /caminho/para/receita-2026-11 --perfil premium --ufs RN,CE,PB,PE --release 2026-11 --dry-run --save-filtered ./filtrado-premium-2026-11.ndjson
# conferido o resumo (e o % dos 512 MB), grave sem reler a Receita:
npx tsx scripts/radar/import-receita.ts --from-filtered ./filtrado-premium-2026-11.ndjson --perfil premium --ufs RN,CE,PB,PE --release 2026-11
```

### Segmentos Premium e `--segmentos-premium`

Segmentos (chaves de `PREMIUM_SEGMENTS` em `shared/radarPremium.ts`): `loja_natural`, `granel_cerealista`,
`mercado_natural`, `restaurante_saudavel`, `marmita_saudavel`, `padaria_artesanal`, `temperos_especiarias`,
`conservas`, `suplementos`, `churrascaria` — e os quatro **opt-in**, de volume alto:

| Opt-in | CNAE | Regra de nome |
|---|---|---|
| `minimercado` | 4712100 | nenhuma (todo minimercado/mercearia/armazém) |
| `acougue_casa_de_carnes` | 4722901 | nenhuma |
| `peixaria` | 4722902 | nenhuma |
| `hortifruti` | 4724500 | nenhuma |

**Sem `--segmentos-premium`, esses quatro NÃO são importados.** Para incluí-los (ou para importar só alguns
segmentos), liste as chaves:

```bash
# padrão (sem os opt-in)
npx tsx scripts/radar/import-receita.ts --dir ./receita-2026-11 --perfil premium --ufs RN --release 2026-11 --dry-run
# só suplementos e açougues
npx tsx scripts/radar/import-receita.ts --dir ./receita-2026-11 --perfil premium --segmentos-premium suplementos,acougue_casa_de_carnes --ufs RN --release 2026-11 --dry-run
```

- Chave desconhecida ou lista vazia = erro (nada roda). `--segmentos-premium` com `--perfil cargas` também.
- `minimercado` e `mercado_natural` usam o MESMO CNAE (4712100); quem casa os dois ganha os dois segmentos.
  Para ter `mercado_natural` sem `minimercado`, use o padrão. `minimercado` importa todo 4712100 da UF.
- **Faça um dry-run por UF antes de gravar** (uma UF por vez; comece pela menor): o resumo imprime a contagem
  por segmento (inclusive os que acharam 0) e `Estimativa por segmento premium (linhas · ~MB)`, além do total
  contra os 512 MB do Neon free tier do banco da Loja. Uma empresa em dois segmentos conta nos dois, então
  a soma por segmento passa do total. Se passar de `--max-mb`, o script recusa gravar.
- O arquivo `--save-filtered` guarda a seleção de segmentos: `--from-filtered` com outra seleção é recusado.
- A limpeza só apaga empresas cujos CNAEs são todos de segmentos escolhidos (e não sustentam outro segmento). Rodar o padrão por cima de uma
  importação com opt-ins não apaga açougues/peixarias/hortifrútis; também por isso uma rodada só com
  `minimercado` (CNAE compartilhado com `mercado_natural`) não limpa nada. Para tirar um opt-in do banco, apague as linhas à mão.
- **`suplementos` tem risco alto de alegação de saúde.** O CNAE (4729699) é o mesmo de `loja_natural`; o que o
  separa é o nome (suplemento, whey, nutri, natural, saúde só no nome fantasia). Academias continuam vetadas.
  Qualquer mensagem para esse segmento fala só de origem, sabor e processo do sal — nada de saúde, dieta ou desempenho.

Cuidados:
- O arquivo `--save-filtered` guarda o perfil; gravar com outro `--perfil` é recusado.
- Os perfis não se tocam: cada um grava e limpa só no seu banco. Uma empresa que serve aos dois aparece
  nos dois bancos, cada uma com os CNAEs do seu perfil.
- A regra de nome roda depois do passo 2 (precisa da razão social), então o passo 1 lê mais linhas do
  que sobram no fim; o resumo imprime "X de Y passaram na regra de CNAE + nome".
- O enriquecimento (e-mail/site/telefone) continua sendo o robô de sempre; candidatos Premium são
  lidos por `server/lib/radar/premiumCandidatos.ts` (somente leitura).

## Ler os ~20 GB uma vez só (`--save-filtered` / `--from-filtered`)

Ler os 10 arquivos leva de 25 a 35 minutos. Sem esta opção, o dry-run e a gravação leem tudo duas vezes.
O dry-run pode salvar o resultado já filtrado (algumas centenas de milhares de linhas) e a gravação lê
desse arquivo em segundos:

```bash
# 1) Dry-run que também salva o filtrado (não grava no banco)
npx tsx scripts/radar/import-receita.ts --dir ./receita-2026-09 --ufs PR,SC,RS --release 2026-09 --dry-run --save-filtered ./filtrado-2026-09.ndjson

# 2) Depois do OK do dono: grava a partir do arquivo, sem reler a Receita
set -a; source ~/.env-radar; set +a
npx tsx scripts/radar/import-receita.ts --from-filtered ./filtrado-2026-09.ndjson --ufs PR,SC,RS --release 2026-09
```

O script **recusa** o arquivo se `--release`, `--ufs` ou a lista de CNAEs-alvo (`shared/radar.ts`) forem
diferentes dos usados ao gerá-lo, ou se ele estiver truncado. Nesse caso, gere de novo com `--save-filtered`.
Apague o `.ndjson` depois de gravar (tem dados de empresas; não vai para o repositório).

## `DATABASE_URL` e `ORDERS_DATABASE_URL` na VPS

O script lê `DATABASE_URL` (perfil cargas) e `ORDERS_DATABASE_URL` (perfil premium) só do
ambiente. Para o Premium, deixe num arquivo à parte que **não** tenha `DATABASE_URL`, assim um
engano de perfil não acha o banco errado. Nunca coloque a connection string num
arquivo deste repositório (ele é **público**). Na VPS, uma forma simples:

```bash
# uma vez, fora do repositório git (ex.: /root/.env-radar, permissão 600)
echo 'DATABASE_URL=postgres://...' > ~/.env-radar
chmod 600 ~/.env-radar

# ao rodar
set -a; source ~/.env-radar; set +a
npx tsx scripts/radar/import-receita.ts --dir ... --ufs PR,SC,RS --release 2026-09
```

(O script também lê um `.env` na raiz do repositório, se existir, via `dotenv` — mas
esse `.env` já está no `.gitignore`; não confie só nisso na VPS, prefira um arquivo
fora do repositório como acima.)

## Cron mensal sugerido

A Receita publica a base nos primeiros dias do mês. Um cron simples (ajuste o caminho
e o mês/UFs):

```cron
# todo dia 5 às 3h da manhã, hora do servidor
0 3 5 * * cd /caminho/para/sal-vita-vendas && set -a && source ~/.env-radar && set +a && npx tsx scripts/radar/import-receita.ts --dir /caminho/para/receita-mais-recente --ufs PR,SC,RS --release "$(date +\%Y-\%m)" >> /var/log/radar-import.log 2>&1
```

Ajuste manualmente `--dir` para a pasta do mês baixado (o script não baixa nada
sozinho) e confira o log antes de considerar rodado.

## LGPD

- Só ficam no banco estabelecimentos **ativos** e cujo CNAE está na lista de segmentos
  compradores de sal (`shared/radar.ts`) — não é uma cópia da base inteira.
- MEI e empresário individual são pessoas físicas; ainda assim o dado gravado é o
  mesmo que a Receita já publica como aberto (CNPJ, endereço comercial, telefone e
  e-mail informados ao Cadastro Nacional).
- Cada linha registra `source_release` (mês da base) — dá para saber a origem e a
  idade do dado.
- As exclusões que o CRM já respeita (`task_deletion_logs` por CNPJ/telefone,
  `email_suppressions`) são cruzadas **na hora da busca** pelo router
  `prospectingRadar` (não aqui no importador) — quem pediu para não ser contatado
  continua marcado mesmo depois de uma nova importação.
- O envio de mensagem é sempre manual (link `wa.me` que o atendente clica) — este
  importador nunca dispara nada, só alimenta uma lista para o atendente escolher.
