// Importador offline da base aberta de CNPJ da Receita Federal para `radar_establishments`.
// Roda na VPS do dono, uma vez por mês, contra arquivos já baixados e descompactados.
//
// BANCOS SEPARADOS (28/11/2026): `--perfil cargas` grava no banco do CRM (DATABASE_URL);
// `--perfil premium` grava SÓ no banco da Loja (ORDERS_DATABASE_URL), na tabela de mesmo nome
// criada por server/db/salesMigrate.ts. O Premium nunca cai no banco do CRM, nem como reserva.
// Ver `scripts/radar/README.md` para o passo a passo e `PLANO-RADAR-CARGAS.md` para o
// porquê. A lógica de parsing/filtro fica em `server/lib/radar/receitaParse.ts` (testada
// por `tests/radar-import.test.ts`) — este arquivo só cuida de I/O, CLI e banco.
//
// Uso:
//   npx tsx scripts/radar/import-receita.ts --dir ./receita-2026-09 --ufs PR,SC,RS --release 2026-09 --dry-run
//   npx tsx scripts/radar/import-receita.ts --dir ./receita-2026-09 --ufs PR,SC,RS --release 2026-09
//
// Perfil (padrão `cargas`, comportamento original). O perfil Premium (caixa de 10 kg para
// lojas naturais, empórios, granel etc.) usa a regra de nome de shared/radarPremium.ts:
//   npx tsx scripts/radar/import-receita.ts --dir ./receita-2026-11 --perfil premium --ufs RN,CE,PB,PE --release 2026-11 --dry-run
// (o perfil Premium exige ORDERS_DATABASE_URL para gravar; o --dry-run não conecta em banco)
// Por padrão só a atividade PRINCIPAL conta; `--incluir-secundario` aceita a secundária (nunca em
// conservas e temperos). Farmácias (4771-7) nunca entram.
// `--segmentos-premium a,b,c` restringe o perfil. Padrão = todos, MENOS os opt-in de volume alto
// (minimercado, acougue_casa_de_carnes, peixaria, hortifruti). Ex.: --segmentos-premium suplementos,minimercado
//
// Também aceita arquivos explícitos em vez de --dir:
// Para não reler os ~20 GB duas vezes (dry-run e depois gravação), o dry-run pode salvar o
// resultado filtrado e a gravação lê esse arquivo em segundos:
//   ... --dir ./receita-2026-09 --ufs PR,SC,RS --release 2026-09 --dry-run --save-filtered ./filtrado-2026-09.ndjson
//   ... --from-filtered ./filtrado-2026-09.ndjson --ufs PR,SC,RS --release 2026-09
// (o arquivo é recusado se release, UFs ou a lista de CNAEs-alvo não baterem).
//
//   npx tsx scripts/radar/import-receita.ts K3241.K03200Y0.D40913.ESTABELE K3241.K03200Y0.D40913.EMPRECSV --ufs PR --release 2026-09
import 'dotenv/config';
import { createReadStream, createWriteStream } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import path from 'node:path';

import { neon } from '@neondatabase/serverless';
import { and, inArray, ne, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/neon-http';

import {
  createPass1Accumulator,
  createPass2Accumulator,
  createContadorEmailsReceita,
  mergeEstabelecimentosComEmpresas,
  type RadarEstablishmentRow,
} from '../../server/lib/radar/receitaParse';
import * as schema from '../../server/db/schema';
import { radarEstablishments, salesRadarEmailReceita } from '../../server/db/schema';
import { ehWebmail, motivosEmailReceita } from '../../server/lib/sales/elegibilidade';
import { RADAR_ALL_CNAES, segmentsForCnaes } from '../../shared/radar';
import { PREMIUM_OPT_IN_SEGMENT_KEYS, PREMIUM_SEGMENTS, premiumSegmentsFor, type PremiumSegmentKey } from '../../shared/radarPremium';
import {
  aplicarPerfil,
  parsePerfil,
  parseSegmentosPremium,
  perfilTag,
  premiumCnaesProprios,
  resumoPorSegmentoPremium,
  targetCnaesForPerfil,
  type RadarPerfil,
} from '../../server/lib/radar/premiumImport';
import { linhaFiltradaValida, motivoFiltradoInvalido, type FilteredMeta } from '../../server/lib/radar/filteredFile';

interface Args {
  dir: string | undefined;
  explicitFiles: string[];
  ufs: string[];
  release: string;
  dryRun: boolean;
  maxMb: number;
  forceSize: boolean;
  skipCleanup: boolean;
  saveFiltered: string | undefined;
  fromFiltered: string | undefined;
  perfil: RadarPerfil;
  /** Segmentos Premium escolhidos (--segmentos-premium); só vale com perfil premium. */
  segmentosPremium: PremiumSegmentKey[];
  /** --incluir-secundario: aceita a atividade secundária (menos conservas e temperos). Só premium. */
  incluirSecundario: boolean;
}

function parseArgs(argv: string[]): Args {
  const explicitFiles: string[] = [];
  let dir: string | undefined;
  let ufsRaw: string | undefined;
  let release: string | undefined;
  let dryRun = false;
  let maxMb = 150;
  let forceSize = false;
  let skipCleanup = false;
  let saveFiltered: string | undefined;
  let fromFiltered: string | undefined;
  let perfilRaw: string | undefined;
  let segmentosRaw: string | undefined;
  let incluirSecundario = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case '--dir':
        dir = argv[++i];
        break;
      case '--ufs':
        ufsRaw = argv[++i];
        break;
      case '--release':
        release = argv[++i];
        break;
      case '--dry-run':
        dryRun = true;
        break;
      case '--max-mb':
        maxMb = Number(argv[++i]);
        break;
      case '--force-size':
        forceSize = true;
        break;
      case '--skip-cleanup':
        skipCleanup = true;
        break;
      case '--save-filtered':
        saveFiltered = argv[++i];
        break;
      case '--from-filtered':
        fromFiltered = argv[++i];
        break;
      case '--perfil':
        perfilRaw = argv[++i];
        break;
      case '--segmentos-premium':
        segmentosRaw = argv[++i] ?? '';
        break;
      case '--incluir-secundario':
        incluirSecundario = true;
        break;
      default:
        if (arg.startsWith('--')) {
          throw new Error(`Argumento desconhecido: ${arg}`);
        }
        explicitFiles.push(arg);
    }
  }

  if (!fromFiltered && !dir && explicitFiles.length === 0) {
    throw new Error('Informe --dir <pasta> (com os arquivos descompactados) ou os caminhos dos arquivos.');
  }
  const ufs = (ufsRaw ?? '')
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  if (ufs.length === 0) {
    throw new Error('Informe --ufs, ex.: --ufs PR,SC,RS');
  }
  if (!release || !/^\d{4}-\d{2}$/.test(release)) {
    throw new Error('Informe --release no formato AAAA-MM, ex.: --release 2026-09');
  }
  if (!Number.isFinite(maxMb) || maxMb <= 0) {
    throw new Error('--max-mb precisa ser um número positivo.');
  }

  if (fromFiltered && saveFiltered) throw new Error('Use --save-filtered OU --from-filtered, não os dois.');
  const perfil = parsePerfil(perfilRaw);
  if (segmentosRaw !== undefined && perfil === 'cargas') {
    throw new Error('--segmentos-premium só vale com --perfil premium.');
  }
  if (incluirSecundario && perfil !== 'premium') {
    throw new Error('--incluir-secundario só vale com --perfil premium.');
  }
  const segmentosPremium = parseSegmentosPremium(segmentosRaw);
  return { dir, explicitFiles, ufs, release, dryRun, maxMb, forceSize, skipCleanup, saveFiltered, fromFiltered, perfil, segmentosPremium, incluirSecundario };
}

/** Classifica arquivos pelo nome, como a Receita nomeia os arquivos dentro dos zips
 * (`...ESTABELE`, `...EMPRECSV`) — não assume a numeração (`Estabelecimentos0..9`). */
async function resolveFiles(args: Args): Promise<{ estabelecimentos: string[]; empresas: string[] }> {
  const candidates = [...args.explicitFiles];
  if (args.dir) {
    const entries = await readdir(args.dir);
    for (const name of entries) candidates.push(path.join(args.dir, name));
  }

  const estabelecimentos: string[] = [];
  const empresas: string[] = [];
  for (const file of candidates) {
    const st = await stat(file).catch(() => null);
    if (!st || !st.isFile()) continue;
    const base = path.basename(file).toUpperCase();
    if (base.includes('ESTABELE')) estabelecimentos.push(file);
    else if (base.includes('EMPRECSV')) empresas.push(file);
  }
  return { estabelecimentos, empresas };
}

async function forEachLine(filePath: string, onLine: (line: string) => void): Promise<void> {
  const stream = createReadStream(filePath, { encoding: 'latin1' });
  const rl = createInterface({ input: stream, crlfDelay: Infinity });
  for await (const line of rl) {
    onLine(line);
  }
}

function byteLen(s: string | null | undefined): number {
  return s ? Buffer.byteLength(s, 'utf8') : 0;
}

/**
 * Estimativa grosseira do espaço que as linhas vão ocupar no Postgres: soma os bytes
 * dos campos de texto (o que mais pesa) mais uma sobrecarga fixa por linha (tupla,
 * índices, colunas numéricas/timestamp, MVCC). Não é exata — serve só para decidir se
 * vale a pena checar antes de gravar centenas de milhares de linhas num banco de 512 MB
 * (Neon free tier: o do CRM no perfil cargas, o da Loja no perfil premium).
 */
const PER_ROW_OVERHEAD_BYTES = 150;

function estimateSizeMb(rows: readonly RadarEstablishmentRow[]): number {
  let bytes = 0;
  for (const r of rows) {
    bytes += PER_ROW_OVERHEAD_BYTES;
    bytes +=
      byteLen(r.cnpj) +
      byteLen(r.razaoSocial) +
      byteLen(r.nomeFantasia) +
      byteLen(r.cnaePrincipal) +
      r.cnaesAlvo.reduce((sum, c) => sum + byteLen(c), 0) +
      byteLen(r.endereco) +
      byteLen(r.cep) +
      byteLen(r.telefone1) +
      byteLen(r.telefone2) +
      byteLen(r.email) +
      byteLen(r.porte) +
      byteLen(r.dataInicio) +
      byteLen(r.uf);
  }
  return bytes / (1024 * 1024);
}

const BATCH_SIZE = 500;

/** Variável de ambiente do banco de cada perfil. O Premium NUNCA usa DATABASE_URL (banco do CRM). */
function variavelDoBanco(perfil: RadarPerfil): 'DATABASE_URL' | 'ORDERS_DATABASE_URL' {
  return perfil === 'premium' ? 'ORDERS_DATABASE_URL' : 'DATABASE_URL';
}

async function conexaoDoPerfil(perfil: RadarPerfil) {
  if (perfil === 'cargas') {
    // Import dinâmico de propósito: `server/db/index.ts` lê `DATABASE_URL` assim que é
    // carregado. Um import estático quebraria `--dry-run` sem a variável definida.
    return (await import('../../server/db')).db;
  }
  // Conexão própria, e não `server/db/ordersDb.ts`: fora de produção aquele módulo cai para
  // DATABASE_URL, e aqui isso gravaria o Premium no banco do CRM.
  const url = process.env.ORDERS_DATABASE_URL?.trim();
  if (!url) throw new Error('ORDERS_DATABASE_URL não está definida: o perfil premium só grava no banco da Loja.');
  return drizzle(neon(url), { schema });
}

async function writeToDatabase(rows: RadarEstablishmentRow[], release: string, ufs: readonly string[], cleanup: boolean, perfil: RadarPerfil, segmentos: readonly PremiumSegmentKey[]): Promise<void> {
  const db = await conexaoDoPerfil(perfil);
  console.log(perfil === 'premium' ? 'Banco: Loja (ORDERS_DATABASE_URL).' : 'Banco: CRM (DATABASE_URL).');
  const listaSql = (cnaes: readonly string[]) => sql`ARRAY[${sql.join(cnaes.map((c) => sql`${c}`), sql`, `)}]::text[]`;
  // Ao regravar, preserva os CNAEs que esta rodada não procurou (no Premium: segmentos opt-in
  // gravados numa rodada anterior; no CRM: linhas antigas de antes da separação dos bancos).
  const meusCnaes = targetCnaesForPerfil(perfil, segmentos);
  const cnaesAlvoSet = sql`excluded.cnaes_alvo || ARRAY(SELECT x FROM unnest(radar_establishments.cnaes_alvo) AS x WHERE x <> ALL(${listaSql(meusCnaes)}))`;

  console.log(`Gravando ${rows.length} linha(s) em lotes de ${BATCH_SIZE}...`);
  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const batch = rows.slice(i, i + BATCH_SIZE).map((r) => ({
      cnpj: r.cnpj,
      razaoSocial: r.razaoSocial,
      nomeFantasia: r.nomeFantasia,
      cnaePrincipal: r.cnaePrincipal,
      cnaesAlvo: r.cnaesAlvo,
      municipioIbge: r.municipioIbge,
      uf: r.uf,
      endereco: r.endereco,
      cep: r.cep,
      telefone1: r.telefone1,
      telefone2: r.telefone2,
      email: r.email,
      porte: r.porte,
      dataInicio: r.dataInicio,
      sourceRelease: release,
    }));

    // Upsert multi-linha parametrizado: `excluded.<coluna>` refere a linha da própria
    // inserção que colidiu — é o jeito padrão do Postgres/Drizzle de fazer upsert em
    // lote (um `set` com valor fixo aplicaria a MESMA linha para todo mundo do lote).
    await db
      .insert(radarEstablishments)
      .values(batch)
      .onConflictDoUpdate({
        target: radarEstablishments.cnpj,
        set: {
          razaoSocial: sql`excluded.razao_social`,
          nomeFantasia: sql`excluded.nome_fantasia`,
          cnaePrincipal: sql`excluded.cnae_principal`,
          cnaesAlvo: cnaesAlvoSet,
          municipioIbge: sql`excluded.municipio_ibge`,
          uf: sql`excluded.uf`,
          endereco: sql`excluded.endereco`,
          cep: sql`excluded.cep`,
          telefone1: sql`excluded.telefone1`,
          telefone2: sql`excluded.telefone2`,
          email: sql`excluded.email`,
          porte: sql`excluded.porte`,
          dataInicio: sql`excluded.data_inicio`,
          sourceRelease: sql`excluded.source_release`,
          importedAt: sql`now()`,
        },
      });

    console.log(`  ${Math.min(i + BATCH_SIZE, rows.length)}/${rows.length}`);
  }

  if (perfil === 'premium') await gravarConferenciaEmail(db, rows, release);

  if (!cleanup) {
    console.log('Limpeza de registros antigos PULADA (--skip-cleanup ou base incompleta).');
    if (perfil === 'premium') await limparConferenciaOrfa(db);
    return;
  }
  console.log('Removendo registros antigos das UFs importadas (empresa fechou, saiu do CNAE, ou a base mudou)...');
  // Cada perfil só apaga o que é seu. Premium só apaga linhas cujos CNAEs são TODOS da seleção
  // desta rodada (e não sustentam outro segmento): uma rodada padrão não apaga o que veio de um
  // segmento opt-in (açougue, peixaria...) numa rodada anterior.
  const meuEscopo = perfil === 'cargas'
    ? sql`${radarEstablishments.cnaesAlvo} && ${listaSql(RADAR_ALL_CNAES)}`
    : sql`${radarEstablishments.cnaesAlvo} <@ ${listaSql(premiumCnaesProprios(segmentos))}`;
  await db
    .delete(radarEstablishments)
    .where(and(inArray(radarEstablishments.uf, [...ufs]), ne(radarEstablishments.sourceRelease, release), meuEscopo));
  if (perfil === 'premium') await limparConferenciaOrfa(db);
  console.log('Limpeza concluída.');
}

type ConexaoBanco = Awaited<ReturnType<typeof conexaoDoPerfil>>;

/** Grava, no banco da Loja, a contagem do e-mail de cada empresa na base inteira da Receita das UFs
 * (`sales_radar_email_receita`). Linha sem e-mail ou sem contagem não grava nada. */
async function gravarConferenciaEmail(db: ConexaoBanco, rows: readonly RadarEstablishmentRow[], release: string): Promise<void> {
  const conferidas = rows.filter((r) => r.email && typeof r.emailEmpresasReceita === 'number');
  if (conferidas.length === 0) {
    console.log('Conferência de e-mail: nenhuma linha com contagem (arquivo sem contagem?). Nenhum e-mail fica elegível.');
    return;
  }
  for (let i = 0; i < conferidas.length; i += BATCH_SIZE) {
    const lote = conferidas.slice(i, i + BATCH_SIZE).map((r) => ({
      cnpj: r.cnpj, email: r.email as string, empresasComEmail: r.emailEmpresasReceita as number, sourceRelease: release,
    }));
    await db.insert(salesRadarEmailReceita).values(lote).onConflictDoUpdate({
      target: salesRadarEmailReceita.cnpj,
      set: {
        email: sql`excluded.email`,
        empresasComEmail: sql`excluded.empresas_com_email`,
        sourceRelease: sql`excluded.source_release`,
        verificadoEm: sql`now()`,
      },
    });
  }
  console.log(`Conferência de e-mail gravada: ${conferidas.length.toLocaleString('pt-BR')} empresa(s).`);
}

/** Apaga a conferência de empresa que saiu do Radar ou trocou de e-mail. */
async function limparConferenciaOrfa(db: ConexaoBanco): Promise<void> {
  await db.execute(sql`
    DELETE FROM sales_radar_email_receita s
    WHERE NOT EXISTS (SELECT 1 FROM radar_establishments r WHERE r.cnpj = s.cnpj AND r.email = s.email)
  `);
}

async function lerDaReceita(args: Args): Promise<{ rows: RadarEstablishmentRow[]; baseCompleta: boolean }> {
  const { estabelecimentos, empresas } = await resolveFiles(args);

  if (estabelecimentos.length === 0) {
    throw new Error('Nenhum arquivo ESTABELE encontrado (nome deve conter "ESTABELE").');
  }
  if (empresas.length === 0) {
    console.warn('Aviso: nenhum arquivo EMPRECSV encontrado (nome deve conter "EMPRECSV") — razão social ficará "NÃO INFORMADO" ou o nome fantasia.');
  }

  console.log(`Estabelecimentos: ${estabelecimentos.length} arquivo(s).`);
  console.log(`Empresas: ${empresas.length} arquivo(s).`);
  if (args.perfil !== 'cargas') {
    console.log(`Segmentos premium: ${args.segmentosPremium.join(', ')}`);
    console.log(args.incluirSecundario
      ? 'Atividade: principal E secundária (--incluir-secundario; conservas e temperos só pela principal). Farmácias fora.'
      : 'Atividade: só a PRINCIPAL (padrão; use --incluir-secundario para aceitar a secundária). Farmácias fora.');
  }
  console.log(`Perfil: ${args.perfil} · UFs: ${args.ufs.join(', ')} · Release: ${args.release}${args.dryRun ? ' · --dry-run' : ''}`);

  const ufsSet = new Set(args.ufs);
  const pass1 = createPass1Accumulator({ ufs: ufsSet, targetCnaes: targetCnaesForPerfil(args.perfil, args.segmentosPremium) });
  // Premium: conta quantas empresas de TODA a base das UFs usam cada e-mail (provável contador).
  const contador = args.perfil === 'premium' ? createContadorEmailsReceita(ufsSet) : null;
  for (const file of estabelecimentos) {
    console.log(`Lendo ${file}...`);
    await forEachLine(file, contador ? (l: string) => { pass1.addLine(l); contador.addLine(l); } : pass1.addLine);
  }

  console.log('--- Resumo do passo 1 (estabelecimentos) ---');
  console.log(`Linhas lidas: ${pass1.stats.linesScanned.toLocaleString('pt-BR')}`);
  console.log(`Candidatas ao pré-filtro de CNAE: ${pass1.stats.candidateLines.toLocaleString('pt-BR')}`);
  console.log(`Mantidas: ${pass1.stats.kept.toLocaleString('pt-BR')}`);
  console.log('Descartadas por motivo:', pass1.stats.skipped);

  const pass2 = createPass2Accumulator(pass1.cnpjBasicos);
  for (const file of empresas) {
    console.log(`Lendo ${file}...`);
    await forEachLine(file, pass2.addLine);
  }

  console.log('--- Resumo do passo 2 (empresas) ---');
  console.log(`Linhas lidas: ${pass2.stats.linesScanned.toLocaleString('pt-BR')}`);
  console.log(`CNPJs básicos casados: ${pass2.stats.matched.toLocaleString('pt-BR')} de ${pass1.cnpjBasicos.size.toLocaleString('pt-BR')}`);

  const { rows, semEmpresa } = mergeEstabelecimentosComEmpresas(pass1.rows, pass2.empresasByBasico);
  if (semEmpresa > 0) {
    console.log(`Sem correspondência em Empresas (razão social = nome fantasia ou "NÃO INFORMADO"): ${semEmpresa.toLocaleString('pt-BR')}`);
  }
  // A Receita divide os estabelecimentos em 10 arquivos (Estabelecimentos0..9). Com
  // menos que isso, a limpeza apagaria as empresas que estão nos arquivos que faltam.
  // Perfil Premium: a regra de nome precisa da razão social, que só existe aqui.
  const filtradas = aplicarPerfil(rows, args.perfil, args.segmentosPremium, args.incluirSecundario);
  if (args.perfil !== 'cargas') {
    console.log(`Perfil ${args.perfil}: ${filtradas.length.toLocaleString('pt-BR')} de ${rows.length.toLocaleString('pt-BR')} passaram na regra de CNAE + nome.`);
  }
  if (contador) {
    console.log(`Conferência de e-mail: ${contador.stats.linhasComEmail.toLocaleString('pt-BR')} estabelecimentos com e-mail nas UFs, ${contador.stats.emailsDistintos.toLocaleString('pt-BR')} e-mails distintos.`);
    for (const r of filtradas) r.emailEmpresasReceita = r.email ? contador.empresasComEmail(r.email) : null;
  }
  return { rows: filtradas, baseCompleta: estabelecimentos.length >= 10 };
}

async function salvarFiltrado(file: string, rows: readonly RadarEstablishmentRow[], args: Args, baseCompleta: boolean): Promise<void> {
  const meta: FilteredMeta = {
    version: 1, release: args.release, ufs: [...args.ufs], cnaes: targetCnaesForPerfil(args.perfil, args.segmentosPremium), perfil: perfilTag(args.perfil, args.segmentosPremium, args.incluirSecundario),
    baseCompleta, rows: rows.length, createdAt: new Date().toISOString(),
  };
  const out = createWriteStream(file, { encoding: 'utf8' });
  const write = (s: string) => new Promise<void>((resolve, reject) => out.write(s, (e) => (e ? reject(e) : resolve())));
  await write(JSON.stringify(meta) + '\n');
  for (const row of rows) await write(JSON.stringify(row) + '\n');
  await new Promise<void>((resolve, reject) => out.end((e?: Error | null) => (e ? reject(e) : resolve())));
  console.log(`Resultado filtrado salvo em ${file} (${rows.length.toLocaleString('pt-BR')} linhas). Grave depois com --from-filtered, sem reler os arquivos da Receita.`);
}

async function lerFiltrado(args: Args): Promise<{ rows: RadarEstablishmentRow[]; baseCompleta: boolean }> {
  const file = args.fromFiltered!;
  const rl = createInterface({ input: createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
  let meta: FilteredMeta | null = null;
  const rows: RadarEstablishmentRow[] = [];
  for await (const line of rl) {
    if (!line.trim()) continue;
    const parsed: unknown = JSON.parse(line);
    if (!meta) {
      meta = parsed as FilteredMeta;
      const motivo = motivoFiltradoInvalido(meta, { release: args.release, ufs: args.ufs, cnaes: targetCnaesForPerfil(args.perfil, args.segmentosPremium), perfil: perfilTag(args.perfil, args.segmentosPremium, args.incluirSecundario) });
      if (motivo) throw new Error(`Arquivo filtrado recusado: ${motivo}.`);
      continue;
    }
    if (!linhaFiltradaValida(parsed, args.ufs)) throw new Error(`Arquivo filtrado com linha inválida (#${rows.length + 1}). Gere de novo.`);
    rows.push(parsed);
  }
  if (!meta) throw new Error('Arquivo filtrado vazio.');
  if (rows.length !== meta.rows) {
    throw new Error(`Arquivo filtrado incompleto: cabeçalho diz ${meta.rows} linhas, leu ${rows.length}. Gere de novo.`);
  }
  console.log(`Lido ${file}: ${rows.length.toLocaleString('pt-BR')} linhas (release ${meta.release}, gerado em ${meta.createdAt}). Os arquivos da Receita NÃO foram relidos.`);
  return { rows, baseCompleta: meta.baseCompleta };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const { rows, baseCompleta } = args.fromFiltered ? await lerFiltrado(args) : await lerDaReceita(args);
  if (args.saveFiltered) await salvarFiltrado(args.saveFiltered, rows, args, baseCompleta);

  const porUf = new Map<string, number>();
  const porSegmento = new Map<string, number>();
  for (const row of rows) {
    porUf.set(row.uf, (porUf.get(row.uf) ?? 0) + 1);
    for (const seg of segmentsForCnaes(row.cnaesAlvo)) {
      porSegmento.set(seg, (porSegmento.get(seg) ?? 0) + 1);
    }
  }
  const porSegmentoPremium = resumoPorSegmentoPremium(rows, args.segmentosPremium);
  console.log('--- Resultado final ---');
  console.log(`Total de estabelecimentos: ${rows.length.toLocaleString('pt-BR')}`);
  console.log('Por UF:', Object.fromEntries(porUf));
  if (args.perfil === 'cargas') console.log('Por segmento:', Object.fromEntries(porSegmento));
  if (args.perfil !== 'cargas') {
    console.log('Por segmento (premium):', porSegmentoPremium);
    // Uma empresa pode cair em mais de um segmento: a soma passa do total e os MB não somam.
    console.log('Estimativa por segmento premium (linhas · ~MB):');
    for (const seg of PREMIUM_SEGMENTS.filter((s) => args.segmentosPremium.includes(s.key))) {
      const doSeg = rows.filter((r) => premiumSegmentsFor(r.cnaesAlvo, r.nomeFantasia, r.razaoSocial, [seg.key]).length > 0);
      const optIn = (PREMIUM_OPT_IN_SEGMENT_KEYS as readonly string[]).includes(seg.key) ? ' [opt-in]' : '';
      console.log(`  ${seg.key}${optIn}: ${doSeg.length.toLocaleString('pt-BR')} · ~${estimateSizeMb(doSeg).toFixed(1)} MB`);
    }
    // E-mail da Receita que passa em todas as travas (empresa única na base inteira das UFs, sem
    // cara de contador, de pessoa ou de webmail, domínio não bloqueado). Nenhum e-mail é exibido.
    const motivosTotais: Record<string, number> = {};
    const aproveitavel = (r: RadarEstablishmentRow) => {
      if (!r.email || typeof r.emailEmpresasReceita !== 'number') return false;
      return motivosEmailReceita(r.email, r.emailEmpresasReceita, [r.nomeFantasia, r.razaoSocial]).length === 0;
    };
    for (const r of rows) {
      if (!r.email || typeof r.emailEmpresasReceita !== 'number') continue;
      for (const m of motivosEmailReceita(r.email, r.emailEmpresasReceita, [r.nomeFantasia, r.razaoSocial])) motivosTotais[m] = (motivosTotais[m] ?? 0) + 1;
    }
    console.log('E-mails da Receita aproveitáveis por segmento (aproveitáveis / com e-mail / total):');
    for (const seg of PREMIUM_SEGMENTS.filter((s) => args.segmentosPremium.includes(s.key))) {
      const doSeg = rows.filter((r) => premiumSegmentsFor(r.cnaesAlvo, r.nomeFantasia, r.razaoSocial, [seg.key]).length > 0);
      const viaNome = doSeg.filter((r) => aproveitavel(r) && r.email && ehWebmail(r.email)).length;
      console.log(`  ${seg.key}: ${doSeg.filter(aproveitavel).length.toLocaleString('pt-BR')} / ${doSeg.filter((r) => r.email).length.toLocaleString('pt-BR')} / ${doSeg.length.toLocaleString('pt-BR')} (webmail com o nome da empresa: ${viaNome.toLocaleString('pt-BR')})`);
    }
    console.log('Motivos de recusa do e-mail (uma empresa pode ter vários):', motivosTotais);
    if (rows.some((r) => r.email && typeof r.emailEmpresasReceita !== 'number')) {
      console.log('Aviso: há linhas sem contagem de e-mail (arquivo antigo?). Elas não ficam elegíveis.');
    }
  }

  const estimatedMb = estimateSizeMb(rows);
  console.log(`Tamanho estimado no banco: ~${estimatedMb.toFixed(1)} MB (estimativa grosseira — ver comentário em ${path.basename(__filename)}).`);

  if (args.perfil !== 'cargas') {
    console.log(`Isso é ~${((estimatedMb / 512) * 100).toFixed(0)}% dos 512 MB do Neon free tier (banco da Loja, dividido com pedidos e o Sales AI).`);
  }

  if (args.dryRun) {
    console.log('--dry-run: nada foi gravado no banco. Rode sem essa flag para gravar de verdade.');
    return;
  }

  if (rows.length === 0) {
    throw new Error(
      'Nenhuma linha sobrou depois dos filtros — abortando ANTES de gravar, para não rodar a limpeza de UF ' +
        'e apagar tudo que já estava no banco (proteção contra --dir errado ou UF sem CNAE-alvo).',
    );
  }

  if (estimatedMb > args.maxMb && !args.forceSize) {
    throw new Error(
      `Tamanho estimado (${estimatedMb.toFixed(1)} MB) passa de --max-mb (${args.maxMb} MB). ` +
        'Confira se as UFs/CNAEs estão certos, ou rode de novo com --force-size para gravar mesmo assim.',
    );
  }

  const variavel = variavelDoBanco(args.perfil);
  if (!process.env[variavel]?.trim()) {
    throw new Error(`${variavel} não está definida no ambiente (perfil ${args.perfil}). Veja scripts/radar/README.md.`);
  }

  // `baseCompleta` = os 10 arquivos de estabelecimentos foram lidos. Com menos que isso, a
  // limpeza apagaria as empresas que estão nos arquivos que faltam.
  if (!baseCompleta) {
    console.warn('Aviso: a base lida não tem os 10 arquivos ESTABELE. ' +
      'Os registros serão gravados, mas a limpeza de registros antigos NÃO vai rodar.');
  }
  await writeToDatabase(rows, args.release, args.ufs, baseCompleta && !args.skipCleanup, args.perfil, args.segmentosPremium);
  console.log('Importação concluída.');
}

main().catch((err) => {
  console.error('Erro:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
