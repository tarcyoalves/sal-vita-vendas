// Radar de Cargas — prospecção para completar a carreta (CRM de Lembretes).
// Visão geral e decisões: PLANO-RADAR-CARGAS.md. Contrato de tipos: shared/radar.ts.
//
// Pertence só ao CRM: usa `db` (DATABASE_URL). Nada aqui toca o banco do Premium.
import { safeErr } from '../lib/logSafe';
import { z } from 'zod';
import { TRPCError } from '@trpc/server';
import { and, desc, eq, inArray, ne, not, or, sql, type SQL } from 'drizzle-orm';
import { router, protectedProcedure, staffProcedure } from '../trpc';
import { db } from '../db';
import { spDateStr } from '../lib/tz';
import type { RadarEstablishment } from '../db/schema';
import { appSettings, radarEstablishments, radarEnrichment, radarLeadActions, radarLeadEvents, tasks, taskDeletionLogs, emailSuppressions, tags, fatOrders, clients, sellers } from '../db/schema';
import { userTaskFilter } from './tasks';
import { discardRefusal, restoreRefusal } from '../lib/radar/discardGuard';
import {
  contatoHerdavel, contatoRepetido, filaEnrichNowCheia, telefonesProprios, telefonesPropriosPorContagem,
} from '../lib/radar/crmMatch';
import { conditionalRadarTaskInsert } from '../lib/radar/convertInsert';
import { cnpjsDeClientesAtivos } from '../lib/radar/clientesAtivos';
import { phoneOfTask } from '../../shared/phone';
import { dataLimiteAbertura } from '../lib/radar/abertura';
import { cargoScopeCondition } from '../lib/radar/cargoScope';
import { consolidarCarteira, parseCidadeUf, type CarteiraEntrada } from '../lib/radar/portfolio';
import { totalItens } from '../../client/src/lib/faturamento/calc';
import type { ItemPedido } from '../../client/src/lib/faturamento/types';
import { municipioByIbge, municipiosWithinRadius, searchMunicipios } from '../lib/radar/geo';
import {
  establishmentPhones,
  buildLead,
  buildTaskNotes,
  pickTaskPhone,
  segmentLabelsForCnaes,
  taskDescription,
  taskTitle,
  toRadarLeadActivity,
} from '../lib/radar/leads';
import { aplicarCompartilhado, ordenarPorRanking, paginar, ufsSemBase } from '../lib/radar/ranking';
import { draftRadarMessage, type RadarDraftInput } from '../lib/radar/messageDraft';
import {
  enqueue,
  isEnricherOnline,
  loadEnrichments,
  loadHeartbeat,
  needsEnqueue,
  toRadarEnrichment,
  toRadarEnrichmentData,
} from '../lib/radar/enrichment';
import {
  RADAR_SEGMENTS,
  RADAR_SEGMENT_KEYS,
  RADAR_MAX_RADIUS_KM,
  RADAR_MAX_RESULTS,
  RADAR_ENRICH_PER_SEARCH,
  RADAR_TELEFONE_COMPARTILHADO_MIN,
  RADAR_CONTACT_CHANNELS,
  RADAR_DISCARD_REASON_KEYS,
  discardReasonLabel,
  type RadarCrmStatus,
  type RadarLead,
  type RadarMunicipality,
  type RadarSearchResult,
  type RadarBaseStatus,
  type RadarCarteiraResult,
  type RadarCnpjCheck,
  type RadarEnrichment,
  type RadarLeadActivity,
} from '../../shared/radar';

const UF = z.string().length(2).transform((s) => s.toUpperCase());
const CNPJ = z.string().transform((s) => s.replace(/\D/g, '')).pipe(z.string().length(14));
const BAGS = z.number().int().min(1).max(2000);

// Tag do catálogo de admin (server/routers/tags.ts) aplicada a toda tarefa
// criada pelo Radar — precisa existir no catálogo para aparecer no filtro de
// tags da tela de Tarefas (a tela só lista tags de `tags.list`, não as tags
// livres já usadas nas tarefas).
const RADAR_TAG = 'radar-cargas';

// Protege a função contra uma busca que devolveria uma quantidade absurda de
// linhas do banco (raio muito grande + segmento muito comum). O corte real
// para o atendente é RADAR_MAX_RESULTS; isto é só um limite de segurança do
// SELECT.
const RADAR_DB_FETCH_CAP = 3000;

// Teto de linhas por fonte na carteira (pedidos, clientes, tarefas). Acima disso a consulta é cortada
// (as mais recentes ficam) e o resultado avisa com `dbTruncated`.
const CARTEIRA_DB_LIMIT = 20000;

// Limitador em memória, por processo — suficiente para o volume de uma função
// serverless de uso interno; não precisa de Redis/Upstash para isto. Reinicia
// a cada cold start, o que é aceitável para uma proteção de abuso, não de cota.
function makeRateLimiter(limit: number, windowMs: number, tooManyMessage: string) {
  const hits = new Map<number, number[]>();
  return (userId: number) => {
    const now = Date.now();
    const recent = (hits.get(userId) ?? []).filter((t) => now - t < windowMs);
    if (recent.length >= limit) {
      throw new TRPCError({ code: 'TOO_MANY_REQUESTS', message: tooManyMessage });
    }
    recent.push(now);
    hits.set(userId, recent);
  };
}

const checkVerifyCnpjRate = makeRateLimiter(
  20, 60_000,
  'Muitas consultas de CNPJ em pouco tempo. Aguarde um minuto e tente de novo.',
);
const checkDraftMessageRate = makeRateLimiter(
  10, 60_000,
  'Muitos rascunhos de mensagem em pouco tempo. Aguarde um minuto e tente de novo.',
);
const checkEnrichNowRate = makeRateLimiter(
  20, 60_000,
  'Muitos pedidos de busca na web em pouco tempo. Aguarde um minuto e tente de novo.',
);

const checkLeadActionRate = makeRateLimiter(
  60, 60_000,
  'Muitas ações em pouco tempo. Aguarde um minuto e tente de novo.',
);

const CNPJ_CHECK_TIMEOUT_MS = 10_000;

// Retorno marcado para as 9h de São Paulo do dia escolhido (offset fixo -03:00,
// ver server/lib/tz.ts). Data de hoje ou passada = agora, para não nascer atrasado.
function reminderFromDateStr(ymd: string): Date {
  const at9 = new Date(`${ymd}T09:00:00-03:00`);
  return ymd <= spDateStr() ? new Date() : at9;
}

async function loadLeadAction(cnpj: string) {
  const [row] = await db.select().from(radarLeadActions).where(eq(radarLeadActions.cnpj, cnpj));
  return row;
}

// Histórico permanente (radar_lead_events) — só INSERT, nunca UPDATE/DELETE.
async function logLeadEvent(e: {
  cnpj: string; type: 'contatado' | 'descartado' | 'restaurado' | 'convertido';
  user: { id: number; name: string }; channel?: string; reason?: string; note?: string | null; taskId?: number;
}) {
  await db.insert(radarLeadEvents).values({
    cnpj: e.cnpj, type: e.type, channel: e.channel ?? null, reason: e.reason ?? null,
    note: e.note ?? null, taskId: e.taskId ?? null, userId: e.user.id, userName: e.user.name,
  });
}

/**
 * CNPJs entre `rows` que são cliente ativo: pedido faturado ou tarefa convertida (por CNPJ), ou cliente
 * ATIVO cadastrado em `clients` (que não tem CNPJ: só casa por telefone). Telefone só vale quando NÃO é
 * compartilhado por várias empresas da base (escritório de contabilidade); o CNPJ casa sempre.
 * `contagemTel` = quantas empresas da base usam cada número (a busca já calcula; o convert deixa calcular aqui).
 */
async function clientesAtivosDe(
  rows: Array<Pick<RadarEstablishment, 'cnpj' | 'telefone1' | 'telefone2'>>,
  contagemTel?: ReadonlyMap<string, number>,
): Promise<Set<string>> {
  if (rows.length === 0) return new Set();
  const cnpjs = rows.map((r) => r.cnpj);
  const todosFones = [...new Set(rows.flatMap((r) => establishmentPhones(r).map((p) => p.digits)))];
  const contagem = contagemTel ?? await contarEmpresasPorTelefone(todosFones);
  const propriosPorCnpj = new Map(rows.map((r) => [
    r.cnpj,
    telefonesPropriosPorContagem(establishmentPhones(r).map((p) => p.digits), contagem, RADAR_TELEFONE_COMPARTILHADO_MIN),
  ]));
  const phones = [...new Set([...propriosPorCnpj.values()].flat())];
  const cnpjPedido = sql<string>`regexp_replace(${fatOrders.cnpj}, '[^0-9]', '', 'g')`;
  const pedidos = await db.select({ c: cnpjPedido }).from(fatOrders)
    .where(and(eq(fatOrders.status, 'faturado'), inArray(cnpjPedido, cnpjs)));
  const conds: SQL[] = [inArray(tasks.cnpj, cnpjs)];
  if (phones.length) conds.push(inArray(tasks.phone, phones));
  // convertedAt marca a conversão em cliente e vale mesmo se a tarefa foi cancelada depois.
  const convertidas = await db.select({ cnpj: tasks.cnpj, phone: tasks.phone }).from(tasks)
    .where(and(sql`${tasks.convertedAt} IS NOT NULL`, or(...conds)));
  // clients.phone vem em qualquer formato: só dígitos e sem DDI 55.
  let telefonesClientes: string[] = [];
  if (phones.length) {
    const d = sql`regexp_replace(coalesce(${clients.phone}, ''), '[^0-9]', '', 'g')`;
    const dSem55 = sql<string>`CASE WHEN length(${d}) IN (12, 13) AND left(${d}, 2) = '55' THEN substr(${d}, 3) ELSE ${d} END`;
    const cli = await db.select({ p: dSem55 }).from(clients)
      .where(and(eq(clients.status, 'active'), inArray(dSem55, phones)));
    telefonesClientes = cli.map((c) => c.p);
  }
  return cnpjsDeClientesAtivos(
    rows.map((r) => ({ cnpj: r.cnpj, phones: propriosPorCnpj.get(r.cnpj) ?? [] })),
    pedidos.map((p) => p.c),
    convertidas,
    telefonesClientes,
  );
}

// Contagem de empresas por UF (e a release mais nova da base). Um GROUP BY na tabela
// inteira: o `baseStatus` chama direto; a busca usa a versão com cache abaixo.
async function consultarContagemPorUf(): Promise<{ release: string | null; porUf: Array<{ uf: string; count: number }> }> {
  const rows = await db
    .select({
      uf: radarEstablishments.uf,
      count: sql<number>`count(*)::int`,
      release: sql<string | null>`max(${radarEstablishments.sourceRelease})`,
    })
    .from(radarEstablishments)
    .where(cargoScopeCondition())
    .groupBy(radarEstablishments.uf);
  const porUf = rows.map((r) => ({ uf: r.uf, count: r.count })).sort((a, b) => b.count - a.count);
  const release = rows.map((r) => r.release).filter((r): r is string => !!r).sort().pop() ?? null;
  return { release, porUf };
}

// Cache de módulo (1 hora, chaveado pela release): a base só muda na importação
// mensal, então a busca não precisa varrer a tabela a cada consulta.
const CONTAGEM_UF_TTL_MS = 60 * 60 * 1000;
let contagemUfCache: { release: string; porUf: Array<{ uf: string; count: number }>; at: number } | null = null;

async function contagemPorUfEmCache(release: string, now: number): Promise<Array<{ uf: string; count: number }>> {
  if (contagemUfCache && contagemUfCache.release === release && now - contagemUfCache.at < CONTAGEM_UF_TTL_MS) {
    return contagemUfCache.porUf;
  }
  const { porUf } = await consultarContagemPorUf();
  contagemUfCache = { release, porUf, at: now };
  return porUf;
}

// Quantas empresas da base usam cada telefone (dígitos), para marcar número de
// escritório de contabilidade. Uma consulta só, usando os índices em
// radar_establishments(telefone1) e (telefone2).
async function contarEmpresasPorTelefone(digitos: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (digitos.length === 0) return out;
  const lista = sql`ARRAY[${sql.join(digitos.map((d) => sql`${d}`), sql`, `)}]::text[]`;
  const res = await db.execute(sql`
    SELECT tel, count(*)::int AS n FROM (
      SELECT telefone1 AS tel FROM radar_establishments WHERE telefone1 = ANY(${lista})
      UNION ALL
      SELECT telefone2 AS tel FROM radar_establishments WHERE telefone2 = ANY(${lista}) AND telefone2 IS DISTINCT FROM telefone1
    ) x GROUP BY tel
  `);
  for (const r of res.rows as Array<{ tel: string; n: number }>) out.set(r.tel, Number(r.n));
  return out;
}

async function requireEstablishment(cnpj: string) {
  const [row] = await db.select().from(radarEstablishments).where(eq(radarEstablishments.cnpj, cnpj));
  if (!row) throw new TRPCError({ code: 'NOT_FOUND', message: 'Estabelecimento não encontrado na base do Radar' });
  return row;
}

// Modelo de mensagem de contato de cada atendente (chave/valor pequeno em app_settings;
// sem tabela nem coluna nova, então não mexe em migração).
const MSG_TEMPLATE_MAX = 1000;
const msgTemplateKey = (userId: number) => `radar_msg_template:${userId}`;

export const prospectingRadarRouter = router({
  messageTemplate: protectedProcedure.query(async ({ ctx }) => {
    const [row] = await db.select({ value: appSettings.value }).from(appSettings)
      .where(eq(appSettings.key, msgTemplateKey(ctx.user.id)));
    return { template: row?.value ?? null };
  }),

  // Texto vazio/null volta ao padrão da empresa.
  setMessageTemplate: protectedProcedure
    .input(z.object({ template: z.string().max(MSG_TEMPLATE_MAX).nullable() }))
    .mutation(async ({ ctx, input }) => {
      const key = msgTemplateKey(ctx.user.id);
      const template = input.template?.trim() ?? '';
      if (!template) {
        await db.delete(appSettings).where(eq(appSettings.key, key));
        return { template: null };
      }
      await db.insert(appSettings).values({ key, value: template })
        .onConflictDoUpdate({ target: appSettings.key, set: { value: template, updatedAt: new Date() } });
      return { template };
    }),

  // Autocomplete da cidade da carga. Sempre devolve o código IBGE: há nomes
  // repetidos entre estados (Barracão existe no PR e no RS).
  municipalities: protectedProcedure
    .input(z.object({ q: z.string().trim().min(1).max(60), uf: UF.optional() }))
    .query(({ input }): RadarMunicipality[] =>
      searchMunicipios(input.q, input.uf).map(({ ibge, nome, uf }) => ({ ibge, nome, uf })),
    ),

  // Situação da base de empresas (painel do topo): data da importação, quantidade por UF e robô.
  baseStatus: protectedProcedure.query(async (): Promise<RadarBaseStatus> => {
    const { release, porUf } = await consultarContagemPorUf();
    return {
      datasetRelease: release,
      total: porUf.reduce((s, r) => s + r.count, 0),
      porUf,
      enricherOnline: isEnricherOnline(await loadHeartbeat(), new Date()),
    };
  }),

  // Radar da carteira: quem o CRM já conhece perto da cidade da carga (clientes que já compraram,
  // clientes cadastrados e leads em tarefas). Não depende da base da Receita. Admin/gerente vê
  // tudo; atendente vê só os próprios pedidos e tarefas.
  carteira: protectedProcedure
    .input(z.object({
      originIbge: z.number().int(),
      radiusKm: z.number().int().min(1).max(RADAR_MAX_RADIUS_KM),
    }))
    .query(async ({ input, ctx }): Promise<RadarCarteiraResult> => {
      const origin = municipioByIbge(input.originIbge);
      if (!origin) throw new TRPCError({ code: 'NOT_FOUND', message: 'Município de origem não encontrado' });
      const nearby = municipiosWithinRadius(origin, input.radiusKm);
      const ufs = [...new Set(nearby.map((m) => m.uf))];
      const staff = ctx.user.role === 'admin' || ctx.user.role === 'manager';
      const entradas: CarteiraEntrada[] = [];
      let dbTruncated = false;

      // Tarefa cancelada que nunca virou cliente não é "lead em andamento": fora da carteira.
      const tarefaVisivelNaCarteira = or(ne(tasks.status, 'cancelled'), sql`${tasks.convertedAt} IS NOT NULL`);

      // Pedidos (compras de fato quando faturados).
      let mySellerId: number | null = null;
      if (!staff) {
        const [s] = await db.select({ id: sellers.id }).from(sellers).where(eq(sellers.userId, ctx.user.id));
        mySellerId = s?.id ?? null;
      }
      if (staff || mySellerId != null) {
        const ped = await db
          .select({
            nome: fatOrders.clienteNome, razao: fatOrders.razaoSocial, cnpj: fatOrders.cnpj, cidade: fatOrders.cidade, uf: fatOrders.uf,
            status: fatOrders.status, itens: fatOrders.itens, faturadoEm: fatOrders.faturadoEm, criadoEm: fatOrders.criadoEm,
            sellerName: fatOrders.sellerName, taskId: fatOrders.taskId,
          })
          .from(fatOrders)
          .where(and(inArray(sql`upper(${fatOrders.uf})`, ufs), staff ? undefined : eq(fatOrders.sellerId, mySellerId!)))
          .orderBy(desc(fatOrders.id))
          .limit(CARTEIRA_DB_LIMIT);
        if (ped.length >= CARTEIRA_DB_LIMIT) dbTruncated = true;
        // Telefone e tarefa do cliente que já comprou: vêm da tarefa com o mesmo CNPJ (a tabela de
        // pedidos não guarda telefone). Atendente só enxerga as próprias tarefas.
        const cnpjsPedidos = [...new Set(ped.map((p) => (p.cnpj ?? '').replace(/\D/g, '')).filter((c) => c.length === 14))];
        const porCnpj = new Map<string, { phone: string | null; id: number; convertida: boolean }>();
        if (cnpjsPedidos.length) {
          const donoPed = staff ? undefined : await userTaskFilter(ctx.user.id, ctx.user.name ?? '');
          const tp = await db
            .select({ id: tasks.id, cnpj: tasks.cnpj, phone: tasks.phone, title: tasks.title, notes: tasks.notes, convertedAt: tasks.convertedAt })
            .from(tasks)
            .where(and(inArray(tasks.cnpj, cnpjsPedidos), donoPed, tarefaVisivelNaCarteira));
          for (const t of tp) {
            const c = (t.cnpj ?? '').replace(/\D/g, '');
            const atual = porCnpj.get(c);
            const fone = phoneOfTask(t);
            if (!atual || (!atual.phone && fone)) porCnpj.set(c, { phone: fone, id: t.id, convertida: t.convertedAt != null });
          }
        }
        for (const p of ped) {
          const extra = porCnpj.get((p.cnpj ?? '').replace(/\D/g, ''));
          entradas.push({
            fonte: 'pedido', nome: p.razao || p.nome, cnpj: p.cnpj, cidade: p.cidade, uf: p.uf, atendente: p.sellerName,
            telefone: extra?.phone ?? null,
            tarefa: extra ? { id: extra.id, convertida: extra.convertida } : undefined,
            pedido: {
              faturado: p.status === 'faturado',
              data: p.status === 'faturado' ? (p.faturadoEm ?? p.criadoEm) : p.criadoEm,
              valor: totalItens(p.itens as unknown as ItemPedido[]),
            },
          });
        }
      }

      // Clientes cadastrados (sem dono na tabela: só admin/gerente).
      if (staff) {
        const cli = await db
          .select({ name: clients.name, company: clients.company, phone: clients.phone, city: clients.city, state: clients.state })
          .from(clients)
          .where(inArray(sql`upper(trim(${clients.state}))`, ufs))
          .orderBy(desc(clients.id))
          .limit(CARTEIRA_DB_LIMIT);
        if (cli.length >= CARTEIRA_DB_LIMIT) dbTruncated = true;
        for (const c of cli) {
          if (!c.city || !c.state) continue;
          entradas.push({ fonte: 'cliente', nome: c.company || c.name, cidade: c.city, uf: c.state, telefone: c.phone });
        }
      }

      // Leads e clientes em tarefas: a cidade fica na descrição ("CIDADE - UF") ou no título.
      const ufDesc = sql`upper(right(trim(coalesce(${tasks.description}, '')), 2))`;
      const ufTitulo = sql`upper(right(trim(${tasks.title}), 2))`;
      const local = or(inArray(ufDesc, ufs), inArray(ufTitulo, ufs));
      const filtroDono = staff ? undefined : await userTaskFilter(ctx.user.id, ctx.user.name ?? '');
      const tar = await db
        .select({
          id: tasks.id, title: tasks.title, description: tasks.description, notes: tasks.notes, cnpj: tasks.cnpj, phone: tasks.phone,
          assignedTo: tasks.assignedTo, convertedAt: tasks.convertedAt,
        })
        .from(tasks)
        .where(and(local, filtroDono, tarefaVisivelNaCarteira))
        .orderBy(desc(tasks.id))
        .limit(CARTEIRA_DB_LIMIT);
      if (tar.length >= CARTEIRA_DB_LIMIT) dbTruncated = true;
      for (const t of tar) {
        const loc = parseCidadeUf(t.description) ?? parseCidadeUf(t.title);
        if (!loc) continue;
        // Título "NOME - CIDADE - UF": o nome é o que vem antes da cidade.
        const nome = t.title.includes(' - ') ? t.title.split(' - ').slice(0, -2).join(' - ').trim() || t.title : t.title;
        entradas.push({
          fonte: 'tarefa', nome, cnpj: t.cnpj, cidade: loc.cidade, uf: loc.uf, telefone: phoneOfTask(t), atendente: t.assignedTo,
          tarefa: { id: t.id, convertida: t.convertedAt != null },
        });
      }

      const r = consolidarCarteira(entradas, origin, input.radiusKm);
      return {
        origin: { ibge: origin.ibge, nome: origin.nome, uf: origin.uf, lat: origin.lat, lon: origin.lon },
        municipalitiesInRadius: nearby.length,
        itens: r.itens,
        truncated: r.truncated,
        dbTruncated,
        semLocalizacao: r.semLocalizacao,
      };
    }),

  search: protectedProcedure
    .input(z.object({
      originIbge: z.number().int(),
      radiusKm: z.number().int().min(1).max(RADAR_MAX_RADIUS_KM),
      segments: z.array(z.enum(RADAR_SEGMENT_KEYS)).min(1),
      includeSecondary: z.boolean().default(false),
      // Página de RADAR_MAX_RESULTS (0 = primeira), aplicada sobre a lista ativa já ordenada.
      pagina: z.number().int().min(0).max(20).default(0),
      // Só empresas abertas há pelo menos N anos (0 = sem filtro). Sem data na base, não exclui.
      minAnosAbertura: z.number().int().min(0).max(30).default(0),
    }))
    .query(async ({ input, ctx }): Promise<RadarSearchResult> => {
      const origin = municipioByIbge(input.originIbge);
      if (!origin) throw new TRPCError({ code: 'NOT_FOUND', message: 'Município de origem não encontrado' });

      const now = new Date();
      // Sinal de vida do robô: pedido cedo e reaproveitado em todo `return` desta
      // procedure — inclusive nos caminhos vazios abaixo, para a tela saber se
      // vale a pena esperar os cards se completarem antes mesmo de haver leads.
      const enricherOnline = isEnricherOnline(await loadHeartbeat(), now);

      const nearby = municipiosWithinRadius(origin, input.radiusKm);
      const ufsDoRaio = nearby.map((m) => m.uf);
      const originResult = { ibge: origin.ibge, nome: origin.nome, uf: origin.uf, lat: origin.lat, lon: origin.lon };

      // Base vazia (importador nunca rodou) → resultado vazio, não erro.
      const [releaseRow] = await db
        .select({ release: sql<string | null>`max(${radarEstablishments.sourceRelease})` })
        .from(radarEstablishments)
        .where(cargoScopeCondition());
      const datasetRelease = releaseRow?.release ?? null;
      if (datasetRelease === null) {
        return {
          origin: originResult, municipalitiesInRadius: nearby.length, leads: [], truncated: false, datasetRelease: null, enricherOnline,
          pagina: input.pagina, hasMore: false, ufsSemBase: ufsSemBase(ufsDoRaio, []),
        };
      }

      const ufsSemBaseRaio = ufsSemBase(ufsDoRaio, await contagemPorUfEmCache(datasetRelease, now.getTime()));
      const ibgeCodes = nearby.map((m) => m.ibge);
      const distanceByIbge = new Map(nearby.map((m) => [m.ibge, m.distanceKm]));

      const codes: string[] = RADAR_SEGMENTS.filter((s) => (input.segments as readonly string[]).includes(s.key))
        .flatMap((s) => [...s.cnaes] as string[]);

      const principalMatch = inArray(radarEstablishments.cnaePrincipal, codes);
      // Overlap de array (`&&`) — mesmo padrão usado em server/routers/emailMarketing.ts
      // para filtrar tasks.tags por uma lista.
      const secondaryMatch = sql`${radarEstablishments.cnaesAlvo} && ARRAY[${sql.join(codes.map((c) => sql`${c}`), sql`, `)}]::text[]`;
      const cnaeMatch = input.includeSecondary ? or(principalMatch, secondaryMatch) : principalMatch;

      // `nearby` já vem ordenado por distância: ordenar pela posição do município na
      // lista garante que, se o teto de linhas cortar, quem fica de fora é o mais longe.
      const abertaHaAnos = input.minAnosAbertura > 0
        ? sql`(${radarEstablishments.dataInicio} IS NULL OR ${radarEstablishments.dataInicio} <= ${dataLimiteAbertura(now, input.minAnosAbertura)})`
        : undefined;
      const rows = await db.select().from(radarEstablishments)
        .where(and(inArray(radarEstablishments.municipioIbge, ibgeCodes), cnaeMatch, cargoScopeCondition(), abertaHaAnos))
        .orderBy(sql`array_position(ARRAY[${sql.join(ibgeCodes.map((c) => sql`${c}`), sql`, `)}]::int[], ${radarEstablishments.municipioIbge})`, radarEstablishments.cnpj)
        .limit(RADAR_DB_FETCH_CAP);

      // Telefone compartilhado (provável escritório de contabilidade): uma consulta para
      // todas as linhas buscadas; o resultado entra no ranking e em cada RadarPhone.
      const phonesBase = new Map(rows.map((r) => [r.cnpj, establishmentPhones(r)]));
      const contagemTel = await contarEmpresasPorTelefone(
        [...new Set([...phonesBase.values()].flatMap((ps) => ps.map((p) => p.digits)))],
      );
      const phonesByRow = new Map(rows.map((r) => [r.cnpj, aplicarCompartilhado(phonesBase.get(r.cnpj)!, contagemTel)]));

      const withDistanceAll = ordenarPorRanking(
        rows.map((row) => ({ row, distanceKm: distanceByIbge.get(row.municipioIbge) ?? 0 })),
        (w) => ({
          distanceKm: w.distanceKm,
          phones: phonesByRow.get(w.row.cnpj)!,
          porte: w.row.porte,
          nome: w.row.nomeFantasia || w.row.razaoSocial,
        }),
      );

      // Cliente ativo (já comprou): atendente NÃO recebe; admin/gerente recebem com a marca.
      const isStaffUser = ctx.user.role === 'admin' || ctx.user.role === 'manager';
      const clientesAtivos = await clientesAtivosDe(withDistanceAll.map((w) => w.row), contagemTel);
      const withDistance = isStaffUser ? withDistanceAll : withDistanceAll.filter((w) => !clientesAtivos.has(w.row.cnpj));

      // Descartados ficam para sempre (evita retrabalho com lead ruim): não ocupam
      // vaga no limite de 200 — a lista enche com empresas úteis — e vêm no fim,
      // para o filtro "Descartados" da tela.
      const discardedSet = new Set<string>();
      if (withDistance.length > 0) {
        const discardedRows = await db.select({ cnpj: radarLeadActions.cnpj }).from(radarLeadActions)
          .where(and(
            inArray(radarLeadActions.cnpj, withDistance.map((w) => w.row.cnpj)),
            sql`${radarLeadActions.discardedAt} IS NOT NULL`,
          ));
        for (const r of discardedRows) discardedSet.add(r.cnpj);
      }
      const active = withDistance.filter((w) => !discardedSet.has(w.row.cnpj));
      const discardedOnes = withDistance.filter((w) => discardedSet.has(w.row.cnpj));
      const { fatia, hasMore } = paginar(active, input.pagina, RADAR_MAX_RESULTS);
      // Descartados só vêm na primeira página.
      const page = input.pagina === 0 ? [...fatia, ...discardedOnes.slice(0, RADAR_MAX_RESULTS)] : fatia;
      // Há mais resultados OU o SELECT bateu no teto de linhas do banco.
      const truncated = hasMore || rows.length >= RADAR_DB_FETCH_CAP;
      const paginacao = { pagina: input.pagina, hasMore, ufsSemBase: ufsSemBaseRaio };

      // Nenhum estabelecimento casou os CNAEs no raio — evita `inArray` com
      // lista vazia (gera SQL inválido) e devolve resultado vazio direto.
      if (page.length === 0) {
        return { origin: originResult, municipalitiesInRadius: nearby.length, leads: [], truncated, datasetRelease, enricherOnline, ...paginacao };
      }

      // Cruzamento com o CRM em lote (sem N+1): uma consulta em `tasks` e uma
      // em `task_deletion_logs` para todos os leads da página, por CNPJ e por
      // telefone.
      const cnpjs = page.map((p) => p.row.cnpj);
      // Só telefone PRÓPRIO casa com tarefa/exclusão: número de contabilidade (compartilhado) não identifica a empresa.
      const ownPhonesByCnpj = new Map(page.map((p) => [p.row.cnpj, telefonesProprios(phonesByRow.get(p.row.cnpj)!)]));
      const allPhoneDigits = [...new Set([...ownPhonesByCnpj.values()].flat())];

      const taskConditions: SQL[] = [inArray(tasks.cnpj, cnpjs)];
      if (allPhoneDigits.length) taskConditions.push(inArray(tasks.phone, allPhoneDigits));
      // Tarefa cancelada não bloqueia o lead.
      const taskRows = await db.select({
        id: tasks.id, cnpj: tasks.cnpj, phone: tasks.phone, title: tasks.title, notes: tasks.notes,
        assignedTo: tasks.assignedTo, convertedAt: tasks.convertedAt,
      }).from(tasks).where(and(ne(tasks.status, 'cancelled'), or(...taskConditions)));

      const taskByCnpj = new Map<string, typeof taskRows[number]>();
      const taskByPhone = new Map<string, typeof taskRows[number]>();
      for (const t of taskRows) {
        if (t.cnpj && !taskByCnpj.has(t.cnpj)) taskByCnpj.set(t.cnpj, t);
        if (t.phone && !taskByPhone.has(t.phone)) taskByPhone.set(t.phone, t);
      }

      const logConditions: SQL[] = [inArray(taskDeletionLogs.cnpj, cnpjs)];
      if (allPhoneDigits.length) logConditions.push(inArray(taskDeletionLogs.phone, allPhoneDigits));
      const logRows = await db.select({
        cnpj: taskDeletionLogs.cnpj, phone: taskDeletionLogs.phone,
        reason: taskDeletionLogs.reason, deletedByName: taskDeletionLogs.deletedByName,
      }).from(taskDeletionLogs).where(or(...logConditions)).orderBy(desc(taskDeletionLogs.createdAt));

      // Ordenado por mais recente primeiro: o primeiro que achar por chave é o
      // registro de exclusão mais recente daquele CNPJ/telefone.
      const logByCnpj = new Map<string, typeof logRows[number]>();
      const logByPhone = new Map<string, typeof logRows[number]>();
      for (const l of logRows) {
        if (l.cnpj && !logByCnpj.has(l.cnpj)) logByCnpj.set(l.cnpj, l);
        if (l.phone && !logByPhone.has(l.phone)) logByPhone.set(l.phone, l);
      }

      const emails = [...new Set(
        page.map((p) => p.row.email?.toLowerCase().trim()).filter((v): v is string => !!v),
      )];
      const suppressedRows = emails.length
        ? await db.select({ email: emailSuppressions.email }).from(emailSuppressions).where(inArray(emailSuppressions.email, emails))
        : [];
      const suppressedSet = new Set(suppressedRows.map((r) => r.email.toLowerCase()));

      function crmStatusFor(cnpj: string, phoneDigitsList: string[]): RadarCrmStatus {
        const task = taskByCnpj.get(cnpj) ?? phoneDigitsList.map((d) => taskByPhone.get(d)).find((t) => !!t);
        if (task) return { kind: 'no_crm', taskId: task.id, assignedTo: task.assignedTo, converted: task.convertedAt != null, taskPhone: phoneOfTask(task) };
        const log = logByCnpj.get(cnpj) ?? phoneDigitsList.map((d) => logByPhone.get(d)).find((l) => !!l);
        if (log) return { kind: 'excluido_antes', reason: log.reason, deletedByName: log.deletedByName };
        return { kind: 'novo' };
      }

      // Enriquecimento (Fase 2): uma consulta em lote pelos CNPJs da página, e —
      // só se o robô estiver online, senão a fila só cresceria sem ninguém para
      // consumi-la — enfileira os primeiros RADAR_ENRICH_PER_SEARCH (na mesma
      // ordem de distância que `page` já tem) que precisam de refresh.
      const [enrichmentByCnpj, actionRows] = await Promise.all([
        loadEnrichments(cnpjs),
        db.select().from(radarLeadActions).where(inArray(radarLeadActions.cnpj, cnpjs)),
      ]);
      const actionByCnpj = new Map(actionRows.map((r) => [r.cnpj, r]));
      const toEnqueue = enricherOnline
        ? page
            .filter((p) => !discardedSet.has(p.row.cnpj))
            .filter((p) => needsEnqueue(enrichmentByCnpj.get(p.row.cnpj), now))
            .slice(0, RADAR_ENRICH_PER_SEARCH)
            .map((p) => p.row.cnpj)
        : [];
      if (toEnqueue.length > 0) {
        await enqueue(toEnqueue, { priority: 10, userId: ctx.user.id });
      }
      const justEnqueued = new Set(toEnqueue);

      const leads: RadarLead[] = page.map(({ row, distanceKm }) => {
        const municipio = municipioByIbge(row.municipioIbge);
        const municipality: RadarMunicipality = municipio
          ? { ibge: municipio.ibge, nome: municipio.nome, uf: municipio.uf }
          : { ibge: row.municipioIbge, nome: '', uf: row.uf };
        const phones = phonesByRow.get(row.cnpj)!;
        const crm = crmStatusFor(row.cnpj, ownPhonesByCnpj.get(row.cnpj) ?? []);
        const emailSuppressed = !!row.email && suppressedSet.has(row.email.toLowerCase().trim());
        const enrichmentRow = enrichmentByCnpj.get(row.cnpj);
        // Card que acabamos de mandar para a fila: mostra na hora como
        // 'pendente' (sem esperar o próximo poll) mas mantém o dado anterior,
        // se houver, em vez de apagar o que já se sabia sobre a empresa.
        const enrichment: RadarEnrichment | null = justEnqueued.has(row.cnpj)
          ? { status: 'pendente', updatedAt: null, data: enrichmentRow ? toRadarEnrichmentData(enrichmentRow.result) : null }
          : toRadarEnrichment(enrichmentRow, now);
        return buildLead(
          row, municipality, distanceKm, codes.includes(row.cnaePrincipal), phones, crm, emailSuppressed, enrichment,
          toRadarLeadActivity(actionByCnpj.get(row.cnpj)),
        );
      });

      for (const l of leads) if (clientesAtivos.has(l.cnpj)) l.clienteAtivo = true;
      return { origin: originResult, municipalitiesInRadius: nearby.length, leads, truncated, datasetRelease, enricherOnline, ...paginacao };
    }),

  // Polling da tela enquanto o robô da VPS enriquece os cards (Fase 2). Barato
  // de propósito: um select em `radar_enrichment` (em lote) e a leitura do
  // heartbeat — nada de N+1 por card.
  enrichmentStatus: protectedProcedure
    .input(z.object({ cnpjs: z.array(CNPJ).max(200) }))
    .query(async ({ input }): Promise<{ enricherOnline: boolean; items: Record<string, RadarEnrichment> }> => {
      const now = new Date();
      const [heartbeat, enrichmentByCnpj] = await Promise.all([
        loadHeartbeat(),
        loadEnrichments(input.cnpjs),
      ]);

      const items: Record<string, RadarEnrichment> = {};
      for (const cnpj of input.cnpjs) {
        const row = enrichmentByCnpj.get(cnpj);
        if (!row) continue; // sem linha == nunca foi pedido; a tela não precisa dele aqui
        const enrichment = toRadarEnrichment(row, now);
        if (enrichment) items[cnpj] = enrichment;
      }

      // Posição na fila (mesma ordem do robô: priority DESC, requested_at ASC) e ritmo da
      // última hora, para o cartão dizer "N na frente · ~X min" em vez de esperar sem explicação.
      const pendentes = Object.entries(items).filter(([, e]) => e.status === 'pendente').map(([c]) => c);
      if (pendentes.length > 0) {
        const lista = sql`ARRAY[${sql.join(pendentes.map((c) => sql`${c}`), sql`, `)}]::text[]`;
        const [posRes, ritmoRes] = await Promise.all([
          db.execute(sql`
            SELECT cnpj, pos::int AS pos FROM (
              SELECT cnpj, row_number() OVER (ORDER BY priority DESC, requested_at ASC) - 1 AS pos
              FROM radar_enrichment WHERE status = 'pendente'
            ) q WHERE cnpj = ANY(${lista})
          `),
          db.execute(sql`SELECT count(*)::int AS n FROM radar_enrichment WHERE finished_at > now() - interval '1 hour'`),
        ]);
        const porHora = Number((ritmoRes.rows[0] as { n?: number } | undefined)?.n ?? 0);
        for (const r of posRes.rows as Array<{ cnpj: string; pos: number }>) {
          const e = items[r.cnpj];
          if (!e) continue;
          const aFrente = Number(r.pos);
          e.fila = { aFrente, estimativaMin: porHora > 0 ? Math.max(1, Math.round(((aFrente + 1) / porHora) * 60)) : null };
        }
      }

      return { enricherOnline: isEnricherOnline(heartbeat, now), items };
    }),

  // "Varrer agora" num card: fura a fila (prioridade alta) ou refaz um resultado vencido/falho.
  // `force` também refaz um 'pronto' ainda dentro do prazo — mas nunca mexe num
  // card que o robô já reservou ('processando').
  enrichNow: protectedProcedure
    .input(z.object({ cnpj: CNPJ, force: z.boolean().optional() }))
    .mutation(async ({ input, ctx }): Promise<RadarEnrichment> => {
      checkEnrichNowRate(ctx.user.id);

      const [establishment] = await db.select({ cnpj: radarEstablishments.cnpj }).from(radarEstablishments)
        .where(eq(radarEstablishments.cnpj, input.cnpj));
      if (!establishment) throw new TRPCError({ code: 'NOT_FOUND', message: 'Estabelecimento não encontrado na base do Radar' });
      if ((await loadLeadAction(input.cnpj))?.discardedAt) {
        throw new TRPCError({ code: 'PRECONDITION_FAILED', message: 'Empresa descartada — não vale buscar na web.' });
      }

      const now = new Date();
      if (!isEnricherOnline(await loadHeartbeat(), now)) {
        throw new TRPCError({ code: 'PRECONDITION_FAILED', message: 'O robô de busca na web está desligado.' });
      }

      // Teto por atendente de "Varrer agora" ainda pendentes (prioridade 100 fura a fila dos outros): o
      // robô faz ~170/h. Sem infraestrutura nova: conta as linhas pendentes que ele mesmo pediu.
      const [contagemFila] = await db.select({ n: sql<number>`count(*)::int` }).from(radarEnrichment)
        .where(and(
          eq(radarEnrichment.status, 'pendente'),
          eq(radarEnrichment.requestedByUserId, ctx.user.id),
          sql`${radarEnrichment.priority} >= 100`,
        ));
      const [jaPendente] = await db.select({ cnpj: radarEnrichment.cnpj }).from(radarEnrichment)
        .where(and(eq(radarEnrichment.cnpj, input.cnpj), eq(radarEnrichment.status, 'pendente')));
      if (filaEnrichNowCheia(contagemFila?.n ?? 0, !!jaPendente)) {
        throw new TRPCError({
          code: 'TOO_MANY_REQUESTS',
          message: 'Você já tem muitas buscas na web aguardando o robô. Espere algumas terminarem e tente de novo.',
        });
      }

      await enqueue([input.cnpj], { priority: 100, userId: ctx.user.id, force: input.force ?? false });

      const row = (await loadEnrichments([input.cnpj])).get(input.cnpj);
      const enrichment = toRadarEnrichment(row, now);
      if (!enrichment) {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Falha ao enfileirar o enriquecimento' });
      }
      return enrichment;
    }),

  // Confirma na hora, na Receita (via BrasilAPI), se o CNPJ continua ativo — a base
  // importada pode ter até um mês de atraso.
  verifyCnpj: protectedProcedure
    .input(z.object({ cnpj: CNPJ }))
    .mutation(async ({ input, ctx }): Promise<RadarCnpjCheck> => {
      checkVerifyCnpjRate(ctx.user.id);

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), CNPJ_CHECK_TIMEOUT_MS);
      let res: Response;
      try {
        res = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${input.cnpj}`, { signal: controller.signal });
      } catch {
        throw new TRPCError({
          code: 'INTERNAL_SERVER_ERROR',
          message: 'Não foi possível consultar a Receita agora. Tente novamente em instantes.',
        });
      } finally {
        clearTimeout(timeout);
      }

      if (res.status === 404) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'CNPJ não encontrado na Receita' });
      }
      if (!res.ok) {
        throw new TRPCError({
          code: 'INTERNAL_SERVER_ERROR',
          message: 'A consulta à Receita falhou. Tente novamente em instantes.',
        });
      }

      let data: { situacao_cadastral?: number; descricao_situacao_cadastral?: string; razao_social?: string };
      try {
        data = await res.json() as typeof data;
      } catch {
        throw new TRPCError({
          code: 'INTERNAL_SERVER_ERROR',
          message: 'A Receita devolveu uma resposta inesperada. Tente novamente.',
        });
      }

      return {
        cnpj: input.cnpj,
        ativa: data?.situacao_cadastral === 2,
        situacao: String(data?.descricao_situacao_cadastral ?? 'DESCONHECIDA'),
        razaoSocial: String(data?.razao_social ?? ''),
        checkedAt: new Date().toISOString(),
        source: 'brasilapi',
      };
    }),

  draftMessage: protectedProcedure
    .input(z.object({
      cnpj: CNPJ,
      originIbge: z.number().int(),
      bags: BAGS,
      loadDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      freightNote: z.string().trim().max(200).optional(),
    }))
    .mutation(async ({ input, ctx }): Promise<{ message: string; provider: string }> => {
      checkDraftMessageRate(ctx.user.id);

      const [establishment] = await db.select().from(radarEstablishments).where(eq(radarEstablishments.cnpj, input.cnpj));
      if (!establishment) throw new TRPCError({ code: 'NOT_FOUND', message: 'Estabelecimento não encontrado na base do Radar' });

      const origin = municipioByIbge(input.originIbge);
      if (!origin) throw new TRPCError({ code: 'NOT_FOUND', message: 'Município de origem não encontrado' });

      const municipio = municipioByIbge(establishment.municipioIbge);
      const cityLabel = municipio ? `${municipio.nome} - ${municipio.uf}` : establishment.uf;

      const draftInput: RadarDraftInput = {
        companyName: establishment.nomeFantasia || establishment.razaoSocial,
        cityLabel,
        segmentLabels: segmentLabelsForCnaes(establishment.cnaesAlvo),
        originLabel: `${origin.nome} - ${origin.uf}`,
        bags: input.bags,
        loadDate: input.loadDate,
        freightNote: input.freightNote,
        attendantName: ctx.user.name,
      };

      try {
        return await draftRadarMessage(draftInput);
      } catch (err) {
        console.error('[prospectingRadar.draftMessage] draftRadarMessage failed:', safeErr(err));
        throw new TRPCError({
          code: 'INTERNAL_SERVER_ERROR',
          message: 'Não foi possível gerar o rascunho da mensagem agora. Tente novamente em instantes.',
        });
      }
    }),

  // O atendente abriu o WhatsApp ou ligou a partir do card. Registra para os
  // outros atendentes verem "contatado por Fulano" e não ligarem de novo.
  // Não cria tarefa — isso é só no `convert`, depois do contato.
  markContacted: protectedProcedure
    .input(z.object({ cnpj: CNPJ, channel: z.enum(RADAR_CONTACT_CHANNELS) }))
    .mutation(async ({ input, ctx }): Promise<RadarLeadActivity> => {
      checkLeadActionRate(ctx.user.id);
      await requireEstablishment(input.cnpj);
      const now = new Date();
      // O contato é gravado no clique (não no envio): o mesmo atendente reabrindo o link da mesma empresa
      // em poucos minutos (corrigir a mensagem, alternar WhatsApp/ligar) não soma nem entra no histórico.
      const atual = await loadLeadAction(input.cnpj);
      if (contatoRepetido(atual, ctx.user.id, now)) return toRadarLeadActivity(atual);
      await db.insert(radarLeadActions).values({
        cnpj: input.cnpj,
        contactedAt: now,
        contactedByUserId: ctx.user.id,
        contactedByName: ctx.user.name,
        contactChannel: input.channel,
        contactCount: 1,
        updatedAt: now,
      }).onConflictDoUpdate({
        target: radarLeadActions.cnpj,
        set: {
          contactedAt: now,
          contactedByUserId: ctx.user.id,
          contactedByName: ctx.user.name,
          contactChannel: input.channel,
          contactCount: sql`${radarLeadActions.contactCount} + 1`,
          updatedAt: now,
        },
      });
      await logLeadEvent({ cnpj: input.cnpj, type: 'contatado', user: ctx.user, channel: input.channel });
      return toRadarLeadActivity(await loadLeadAction(input.cnpj));
    }),

  // Descarta a empresa da lista para todos os atendentes (com motivo). Fica para
  // sempre — só admin/gerente desfaz, com `restore` — e vai para o histórico. "Pediu para não ser contatado" também descadastra o e-mail
  // dela de todo e-mail marketing do CRM (email_suppressions) — isso o restore
  // não desfaz, de propósito.
  discard: protectedProcedure
    .input(z.object({
      cnpj: CNPJ,
      reason: z.enum(RADAR_DISCARD_REASON_KEYS),
      note: z.string().trim().max(500).optional(),
    }))
    .mutation(async ({ input, ctx }): Promise<RadarLeadActivity> => {
      checkLeadActionRate(ctx.user.id);
      if (input.reason === 'outro' && !input.note) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'Descreva o motivo do descarte.' });
      }
      const isStaff = ctx.user.role === 'admin' || ctx.user.role === 'manager';
      let hasOtherSellersTask = false;
      if (!isStaff) {
        const mine = await userTaskFilter(ctx.user.id, ctx.user.name ?? '');
        const [other] = await db.select({ id: tasks.id }).from(tasks)
          .where(and(eq(tasks.cnpj, input.cnpj), mine ? not(mine) : undefined)).limit(1);
        hasOtherSellersTask = !!other;
      }
      const refusal = discardRefusal({ reason: input.reason, isStaff, hasOtherSellersTask });
      if (refusal) throw new TRPCError({ code: 'FORBIDDEN', message: refusal });
      const establishment = await requireEstablishment(input.cnpj);
      const now = new Date();
      const values = {
        discardedAt: now,
        discardedByUserId: ctx.user.id,
        discardedByName: ctx.user.name,
        discardReason: input.reason,
        discardNote: input.note || null,
        updatedAt: now,
      };
      await db.insert(radarLeadActions).values({ cnpj: input.cnpj, ...values })
        .onConflictDoUpdate({ target: radarLeadActions.cnpj, set: values });
      await logLeadEvent({ cnpj: input.cnpj, type: 'descartado', user: ctx.user, reason: input.reason, note: input.note || null });
      if (input.reason === 'nao_contatar' && establishment.email) {
        await db.insert(emailSuppressions)
          .values({ email: establishment.email.toLowerCase().trim(), reason: 'manual' })
          .onConflictDoNothing({ target: emailSuppressions.email });
      }
      return toRadarLeadActivity(await loadLeadAction(input.cnpj));
    }),

  // Só admin/gerente desfaz um descarte (o dono quer os descartados mantidos).
  // O descarte original continua no histórico (radar_lead_events).
  restore: staffProcedure
    .input(z.object({
      cnpj: CNPJ,
      note: z.string().trim().max(500).optional(),
      // Obrigatório (e só admin) para desfazer "pediu para não ser contatado".
      confirmNaoContatar: z.boolean().optional(),
    }))
    .mutation(async ({ input, ctx }): Promise<RadarLeadActivity> => {
      checkLeadActionRate(ctx.user.id);
      const current = await loadLeadAction(input.cnpj);
      if (!current?.discardedAt) return toRadarLeadActivity(current);
      const refusal = restoreRefusal({
        discardReason: current.discardReason, role: ctx.user.role, confirmedNaoContatar: input.confirmNaoContatar,
      });
      if (refusal) throw new TRPCError({ code: 'FORBIDDEN', message: refusal });
      await db.update(radarLeadActions).set({
        discardedAt: null, discardedByUserId: null, discardedByName: null,
        discardReason: null, discardNote: null, updatedAt: new Date(),
      }).where(eq(radarLeadActions.cnpj, input.cnpj));
      await logLeadEvent({ cnpj: input.cnpj, type: 'restaurado', user: ctx.user, note: input.note || null });
      return toRadarLeadActivity(await loadLeadAction(input.cnpj));
    }),

  // Transforma o lead aprovado pelo atendente em tarefa do CRM (tabela `tasks`).
  convert: protectedProcedure
    .input(z.object({
      cnpj: CNPJ,
      originIbge: z.number().int(),
      bags: BAGS,
      message: z.string().trim().max(2000).optional(),
      phoneDigits: z.string().regex(/^\d{10,11}$/).optional(),
      // Obrigatório quando o lead já foi excluído do CRM antes (task_deletion_logs):
      // o atendente viu o motivo e decidiu seguir mesmo assim.
      acknowledgeExcluded: z.boolean().optional(),
      // O que o cliente respondeu no contato feito pela lista.
      contactNote: z.string().trim().max(2000).optional(),
      // Próximo retorno (YYYY-MM-DD, horário de São Paulo). Sem data = hoje.
      reminderDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    }))
    .mutation(async ({ input, ctx }): Promise<{ taskId: number }> => {
      const action = await loadLeadAction(input.cnpj);
      if (action?.discardedAt) {
        throw new TRPCError({
          code: 'PRECONDITION_FAILED',
          message: `Esta empresa foi descartada por ${action.discardedByName} (${discardReasonLabel(action.discardReason ?? 'outro')}). Restaure antes de criar a tarefa.`,
        });
      }
      const [establishment] = await db.select().from(radarEstablishments).where(eq(radarEstablishments.cnpj, input.cnpj));
      if (!establishment) throw new TRPCError({ code: 'NOT_FOUND', message: 'Estabelecimento não encontrado na base do Radar' });

      const origin = municipioByIbge(input.originIbge);
      if (!origin) throw new TRPCError({ code: 'NOT_FOUND', message: 'Município de origem não encontrado' });

      const municipio = municipioByIbge(establishment.municipioIbge);
      const municipioNome = municipio?.nome ?? '';
      const uf = municipio?.uf ?? establishment.uf;

      const phones = establishmentPhones(establishment);
      const phonesBrutos = [...new Set([
        ...(input.phoneDigits ? [input.phoneDigits.replace(/\D/g, '')] : []),
        ...phones.map((p) => p.digits),
      ])];
      // Duplicidade por telefone só com número PRÓPRIO: o de escritório de contabilidade é de várias empresas.
      const contagemTel = await contarEmpresasPorTelefone(phonesBrutos);
      const phoneCandidates = telefonesPropriosPorContagem(phonesBrutos, contagemTel, RADAR_TELEFONE_COMPARTILHADO_MIN);

      // Atendente não recebe cliente ativo na busca; pela API também não pode convertê-lo.
      const isStaffUser = ctx.user.role === 'admin' || ctx.user.role === 'manager';
      if (!isStaffUser && (await clientesAtivosDe([establishment], contagemTel)).has(establishment.cnpj)) {
        throw new TRPCError({ code: 'FORBIDDEN', message: 'Esta empresa já é cliente da Sal Vita. Fale com o admin ou gerente.' });
      }

      // Re-checagem em tempo real: o resultado de `search` pode ter minutos e
      // outro atendente pode ter convertido o mesmo lead nesse meio tempo.
      const dupConditions: SQL[] = [eq(tasks.cnpj, establishment.cnpj)];
      if (phoneCandidates.length) dupConditions.push(inArray(tasks.phone, phoneCandidates));
      const [existingTask] = await db.select({ id: tasks.id, cnpj: tasks.cnpj, assignedTo: tasks.assignedTo })
        .from(tasks).where(and(ne(tasks.status, 'cancelled'), or(...dupConditions))).limit(1);
      if (existingTask) {
        const who = existingTask.assignedTo ? `, atribuída a ${existingTask.assignedTo}` : '';
        const via = existingTask.cnpj === establishment.cnpj ? 'CNPJ' : 'telefone';
        throw new TRPCError({ code: 'CONFLICT', message: `Este lead já é uma tarefa no CRM (mesmo ${via})${who}.` });
      }

      if (!input.acknowledgeExcluded) {
        const logConditions: SQL[] = [eq(taskDeletionLogs.cnpj, establishment.cnpj)];
        if (phoneCandidates.length) logConditions.push(inArray(taskDeletionLogs.phone, phoneCandidates));
        const [log] = await db.select({ reason: taskDeletionLogs.reason, deletedByName: taskDeletionLogs.deletedByName })
          .from(taskDeletionLogs).where(or(...logConditions)).orderBy(desc(taskDeletionLogs.createdAt)).limit(1);
        if (log) {
          throw new TRPCError({
            code: 'PRECONDITION_FAILED',
            message: `Este lead já foi excluído do CRM antes (motivo: "${log.reason}", por ${log.deletedByName}). Confirme para prosseguir mesmo assim.`,
          });
        }
      }

      const phoneToUse = pickTaskPhone(phones, input.phoneDigits);

      const [suppressedRow] = establishment.email
        ? await db.select({ email: emailSuppressions.email }).from(emailSuppressions)
            .where(eq(emailSuppressions.email, establishment.email.toLowerCase().trim())).limit(1)
        : [];
      const email = establishment.email && !suppressedRow ? establishment.email.toLowerCase().trim() : undefined;

      // Idempotente: garante que a tag exista no catálogo de admin para
      // aparecer no filtro de tags da tela de Tarefas.
      await db.insert(tags).values({ name: RADAR_TAG }).onConflictDoNothing({ target: tags.name });

      // Se o robô já enriqueceu este CNPJ (Fase 2), leva o que achou para as
      // notas da tarefa — é o único lugar em que esse dado sobrevive além da
      // tela de busca.
      const [enrichmentRow] = await db.select({ result: radarEnrichment.result }).from(radarEnrichment)
        .where(eq(radarEnrichment.cnpj, establishment.cnpj));
      const enrichmentData = enrichmentRow ? toRadarEnrichmentData(enrichmentRow.result) : null;

      // Só herda data/contagem de contato se o último contato foi do PRÓPRIO atendente que converte; a
      // contagem vem dos eventos dele (a da empresa soma o clique de todos). O de outro fica só na nota.
      let herdaContato = false;
      let contatosProprios = 0;
      if (contatoHerdavel(action, ctx.user.id)) {
        const [agg] = await db.select({ n: sql<number>`count(*)::int` }).from(radarLeadEvents)
          .where(and(eq(radarLeadEvents.cnpj, establishment.cnpj), eq(radarLeadEvents.type, 'contatado'), eq(radarLeadEvents.userId, ctx.user.id)));
        herdaContato = true;
        contatosProprios = Math.max(agg?.n ?? 0, 1);
      }

      const assignedTo = ctx.user.role !== 'admin' ? ctx.user.name : undefined;
      const companyName = establishment.nomeFantasia || establishment.razaoSocial;
      const notes = buildTaskNotes({
        originLabel: `${origin.nome} - ${origin.uf}`,
        bags: input.bags,
        cnpj: establishment.cnpj,
        razaoSocial: establishment.razaoSocial,
        endereco: establishment.endereco,
        sourceRelease: establishment.sourceRelease,
        message: input.message,
        contact: action?.contactedAt
          ? { at: action.contactedAt, byName: action.contactedByName ?? '', channel: toRadarLeadActivity(action).contactChannel }
          : null,
        contactNote: input.contactNote,
        enrichment: enrichmentData,
      });

      // INSERT condicional (WHERE NOT EXISTS por CNPJ/telefone) — não há índice único, então
      // o select de duplicidade acima não basta contra dois atendentes simultâneos.
      // E-mail importado nunca entra confirmado (email_confirmed = FALSE) — só o atendente
      // confirma à mão depois (tasks.confirmEmail), igual a qualquer outra importação.
      // Isso é o que impede runTriggerNow('lead_created') de disparar automação de e-mail
      // marketing para um lead que nunca deu consentimento (por isso este `convert`, ao
      // contrário de tasks.create, NÃO chama runTriggerNow — ver nota abaixo).
      const insertRes = await db.execute(conditionalRadarTaskInsert({
        userId: ctx.user.id,
        title: taskTitle(companyName, municipioNome, uf),
        description: taskDescription(municipioNome, uf),
        notes,
        email: email ?? null,
        tag: RADAR_TAG,
        reminderDate: input.reminderDate ? reminderFromDateStr(input.reminderDate) : new Date(),
        // Contato feito pela lista conta como contato real da tarefa (métricas de progresso).
        lastContactedAt: herdaContato ? (action?.contactedAt ?? null) : null,
        contactCount: herdaContato ? contatosProprios : 0,
        assignedTo: assignedTo ?? null,
        cnpj: establishment.cnpj,
        phone: phoneToUse ?? null,
        dedupePhones: phoneCandidates,
      }));
      const createdId = (insertRes.rows[0] as { id?: number } | undefined)?.id;
      if (createdId === undefined) {
        throw new TRPCError({ code: 'CONFLICT', message: 'Este lead já foi convertido em tarefa por outro atendente.' });
      }
      const created = { id: createdId };

      // Deliberadamente NÃO chama runTriggerNow('lead_created', ...) aqui (ao
      // contrário de tasks.create/bulkCreate/confirmEmail): esse hook enrola o
      // e-mail numa sequência de e-mail marketing mesmo com emailConfirmed
      // false — só a automação `inactive_days`, que roda via cron, respeita
      // esse flag (ver server/email/automations.ts). Um lead do Radar vem de
      // uma base pública e nunca deu consentimento algum; ele só pode entrar
      // em qualquer automação depois que o atendente confirmar o e-mail à mão.

      await logLeadEvent({ cnpj: establishment.cnpj, type: 'convertido', user: ctx.user, taskId: created.id });
      return { taskId: created.id };
    }),
});
