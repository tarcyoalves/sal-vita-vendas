// Carteira do Vita Zap no CRM (03/12/2026): o que o atendente marca na extensão (fase, etiquetas comerciais, notas, vínculo com lead)
// fica gravado aqui, e o admin/gerente vê e administra tudo na tela "Carteira Vita Zap". O contato é a MESMA linha de zap_funil
// (mesma chave, mesmo responsável, mesmo isolamento atendente×staff). Sem polling: a extensão chama ao abrir o painel e ao mudar
// uma marcação. Nada de texto de mensagem. Regras e contrato: server/lib/zapCarteira.ts e ESTADO-DO-PROJETO.md.
import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, gt, gte, ilike, inArray, isNotNull, isNull, or, sql, type SQL } from 'drizzle-orm';
import { TRPCError } from '@trpc/server';
import { router, protectedProcedure, staffProcedure } from '../trpc';
import { db } from '../db';
import { fatOrders, sellers, tags, tasks, users, zapBackups, zapContatosEnviados, zapFunil, zapFunilHistorico, zapOptOuts } from '../db/schema';
import { normalizeBrPhone, phoneOfTask } from '../../shared/phone';
import { phoneVariants } from '../lib/whatsappLead';
import { chaveTelefone, mesmoContato } from '../lib/zapContatos';
import type { PedidoParaCompra } from '../lib/zapUltimasCompras';
import { FORA_DA_CARTEIRA, NA_CARTEIRA } from '../lib/zapCarteiraSql';
import { acharLinha, destinoAtivo, ehStaffFunil, normalizarRef, podeVerLinha, type FaseFunil } from '../lib/zapFunil';
import {
  agregarComprasPorContato,
  aplicarEspelhoNasTags,
  buscarLeadsInput,
  criarEtiquetaInput,
  detalheInput,
  editarInput,
  escaparLike,
  etiquetaReservada,
  exportarCsvInput,
  formatarDataBR,
  formatarDataHoraBR,
  LIMITE_CARTEIRA,
  LIMITE_CATALOGO_ETIQUETAS,
  LIMITE_EXPORTACAO,
  LISTAR_EXTENSAO_PADRAO,
  lerNotas,
  listarCarteiraInput,
  listarTudoInput,
  montarCsv,
  naCarteira,
  normalizarNomeEtiqueta,
  planejarEdicao,
  planejarSincronia,
  POR_PAGINA_CARTEIRA,
  removerCarteiraInput,
  resumir,
  sincronizarInput,
  telefoneParaWhatsapp,
  type ComprasContato,
  type EspelhoLead,
  type FiltrosCarteira,
  type LinhaCarteira,
  type ResultadoSincronia,
} from '../lib/zapCarteira';
import { meusLeadsFilter } from './tasks';

const dedup = <T>(xs: T[]): T[] => [...new Set(xs)];

export const MSG_CARTEIRA_SEM_PERMISSAO = 'Só o responsável pelo contato ou um gestor pode alterá-lo.';
export const MSG_CARTEIRA_NAO_ENCONTRADO = 'Contato não encontrado na carteira.';
export const MSG_CARTEIRA_DESTINO_INVALIDO = 'Destino inválido: escolha um atendente ativo.';
export const MSG_ETIQUETA_RESERVADA = 'Este nome é reservado pelo CRM. Escolha outro nome para a etiqueta.';
export const MSG_CATALOGO_CHEIO = `O catálogo de etiquetas chegou a ${LIMITE_CATALOGO_ETIQUETAS}. Peça ao administrador para limpar etiquetas antigas.`;

const colunas = {
  id: zapFunil.id,
  chave: zapFunil.chave,
  telefone: zapFunil.telefone,
  nomeHash: zapFunil.nomeHash,
  nome: zapFunil.nome,
  fase: zapFunil.fase,
  faseDesde: zapFunil.faseDesde,
  responsavelUserId: zapFunil.responsavelUserId,
  etiquetas: zapFunil.etiquetas,
  notas: zapFunil.notas,
  ultimaConversaEm: zapFunil.ultimaConversaEm,
  taskId: zapFunil.taskId,
  cidade: zapFunil.cidade,
  uf: zapFunil.uf,
  atualizadoEm: zapFunil.atualizadoEm,
};
type LinhaBanco = {
  id: number; chave: string; telefone: string | null; nomeHash: string; nome: string | null; fase: string | null; faseDesde: Date;
  responsavelUserId: number | null; etiquetas: number[] | null; notas: unknown; ultimaConversaEm: Date | null; taskId: number | null;
  cidade: string | null; uf: string | null; atualizadoEm: Date;
};
const paraLinha = (r: LinhaBanco): LinhaCarteira & { atualizadoEm: Date } => ({
  ...r,
  fase: r.fase as FaseFunil | null,
  etiquetas: r.etiquetas ?? [],
  notas: lerNotas(r.notas),
});

async function nomesDosUsuarios(ids: Array<number | null | undefined>): Promise<Map<number, string>> {
  const uniq = dedup(ids.filter((x): x is number => typeof x === 'number'));
  const mapa = new Map<number, string>();
  if (uniq.length === 0) return mapa;
  const rows = await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, uniq));
  for (const r of rows) mapa.set(r.id, r.name);
  return mapa;
}

async function catalogoEtiquetas() {
  return db.select({ id: tags.id, nome: tags.name, cor: tags.color, origem: tags.origem }).from(tags).orderBy(asc(tags.name)).limit(LIMITE_CATALOGO_ETIQUETAS + 1);
}

/** Linhas de zap_funil que casam com os contatos (telefone OU hash do nome; o casamento fino é `mesmoContato`). */
async function linhasDosContatos(refs: Array<{ telefone: string | null; nomeHash: string }>): Promise<Array<LinhaCarteira & { atualizadoEm: Date }>> {
  const telefones = dedup(refs.flatMap((r) => (r.telefone ? [r.telefone] : [])));
  const hashes = dedup(refs.map((r) => r.nomeHash));
  const rows = await db
    .select(colunas)
    .from(zapFunil)
    .where(or(...(telefones.length > 0 ? [inArray(zapFunil.telefone, telefones)] : []), inArray(zapFunil.nomeHash, hashes)))
    .orderBy(asc(zapFunil.id))
    .limit(refs.length * 5 + 50);
  return (rows as LinhaBanco[]).map(paraLinha);
}

async function linhaPorId(id: number): Promise<(LinhaCarteira & { atualizadoEm: Date }) | null> {
  const [r] = await db.select(colunas).from(zapFunil).where(eq(zapFunil.id, id)).limit(1);
  return r ? paraLinha(r as LinhaBanco) : null;
}

/** O lead é do usuário (responsável pelo nome de login/vendedor, ou criado por ele sem responsável)? */
async function leadsDoUsuario(ids: number[], userId: number, userName: string): Promise<Map<number, string[]>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ id: tasks.id, tags: tasks.tags })
    .from(tasks)
    .where(and(inArray(tasks.id, ids), await meusLeadsFilter(userId, userName)));
  return new Map(rows.map((r) => [r.id, r.tags ?? []]));
}

async function aplicarEspelhos(espelhos: EspelhoLead[], tagsAtuais: ReadonlyMap<number, string[]>): Promise<void> {
  for (const e of espelhos) {
    const novas = aplicarEspelhoNasTags(tagsAtuais.get(e.taskId) ?? [], e.adicionar, e.remover);
    if (!novas) continue;
    // Gravação direta em tasks.tags (mantendo as tags que o lead já tinha). Não dispara as automações de e-mail "tag adicionada" de
    // tasks.update: marcar uma etiqueta no WhatsApp não deve inscrever o lead em sequência de e-mail.
    try {
      await db.update(tasks).set({ tags: novas, updatedAt: new Date() }).where(eq(tasks.id, e.taskId));
    } catch (err) {
      console.error('[zap-carteira] espelho no lead falhou:', (err as Error)?.message);
    }
  }
}

// ─── Compras (última compra e nº de pedidos por contato) ─────────────────────────────────────────────────────────

interface LeadParaCompra { id: number; title: string; phone: string | null; cnpj: string | null }
const LIMITE_LEITURA_COMPRAS = 20_000;
const soDigitosSql = (col: unknown) => sql`regexp_replace(coalesce(${col}, ''), '[^0-9]', '', 'g')`;

/**
 * Última compra por contato (reusa consolidarUltimasCompras do Vita Zap). Contato → leads: o vinculado (taskId) e os que têm o mesmo
 * telefone; pedido → lead: vínculo direto ou mesmo CNPJ. Compra = pedido FATURADO. `amplo` lê tudo (até 20.000 leads e pedidos) para
 * filtrar/ordenar a carteira inteira; sem ele, só o que toca os contatos pedidos (tela de 50 linhas, detalhe).
 */
async function comprasDosContatos(
  contatos: Array<{ id: number; telefone: string | null; taskId: number | null }>,
  amplo: boolean,
): Promise<{ compras: Map<number, ComprasContato>; leads: Map<number, LeadParaCompra>; parcial: boolean }> {
  const compras = new Map<number, ComprasContato>();
  const leads = new Map<number, LeadParaCompra>();
  if (contatos.length === 0) return { compras, leads, parcial: false };
  const taskIds = dedup(contatos.flatMap((c) => (c.taskId != null ? [c.taskId] : [])));
  const variantes = dedup(contatos.flatMap((c) => phoneVariants(c.telefone)));
  const cond: SQL[] = [];
  if (taskIds.length > 0) cond.push(inArray(tasks.id, taskIds));
  if (amplo) cond.push(sql`coalesce(trim(${tasks.phone}), '') <> ''`);
  else if (variantes.length > 0) cond.push(sql`${soDigitosSql(tasks.phone)} IN (${sql.join(variantes.map((v) => sql`${v}`), sql`, `)})`);
  let linhasLead: LeadParaCompra[] = [];
  if (cond.length > 0) {
    linhasLead = await db
      .select({ id: tasks.id, title: tasks.title, phone: tasks.phone, cnpj: tasks.cnpj })
      .from(tasks)
      .where(or(...cond))
      .orderBy(desc(tasks.id))
      .limit(LIMITE_LEITURA_COMPRAS);
  }
  for (const l of linhasLead) leads.set(l.id, l);

  const cnpjs = dedup(linhasLead.flatMap((l) => ((l.cnpj ?? '').replace(/\D/g, '').length === 14 ? [(l.cnpj ?? '').replace(/\D/g, '')] : [])));
  let pedidos: PedidoParaCompra[] = [];
  if (linhasLead.length > 0) {
    const condPedido: SQL[] = amplo
      ? []
      : [
          ...(linhasLead.length > 0 ? [inArray(fatOrders.taskId, linhasLead.map((l) => l.id))] : []),
          ...(cnpjs.length > 0 ? [sql`${soDigitosSql(fatOrders.cnpj)} IN (${sql.join(cnpjs.map((c) => sql`${c}`), sql`, `)})`] : []),
        ];
    pedidos = await db
      .select({ taskId: fatOrders.taskId, cnpj: fatOrders.cnpj, status: fatOrders.status, faturadoEm: fatOrders.faturadoEm, criadoEm: fatOrders.criadoEm })
      .from(fatOrders)
      .where(condPedido.length > 0 ? or(...condPedido) : undefined)
      .orderBy(desc(fatOrders.id))
      .limit(LIMITE_LEITURA_COMPRAS);
  }
  const mapa = agregarComprasPorContato(contatos, linhasLead, pedidos);
  for (const [id, c] of mapa) compras.set(id, c);
  return { compras, leads, parcial: linhasLead.length >= LIMITE_LEITURA_COMPRAS || pedidos.length >= LIMITE_LEITURA_COMPRAS };
}

// ─── Listagem da Carteira (admin/gerente: tudo; atendente: só a dele) ────────────────────────────────────────────

function condicoes(f: FiltrosCarteira, ator: { id: number; papel: string }): SQL[] {
  const c: SQL[] = [NA_CARTEIRA];
  if (!ehStaffFunil(ator.papel)) c.push(eq(zapFunil.responsavelUserId, ator.id));
  else if (f.responsavelUserId) c.push(eq(zapFunil.responsavelUserId, f.responsavelUserId));
  if (f.fase === 'sem_fase') c.push(isNull(zapFunil.fase));
  else if (f.fase) c.push(eq(zapFunil.fase, f.fase));
  if (f.etiquetaIds && f.etiquetaIds.length > 0) {
    const arr = sql`ARRAY[${sql.join(f.etiquetaIds.map((i) => sql`${i}`), sql`, `)}]::int[]`;
    c.push(f.etiquetaModo === 'todas' ? sql`${zapFunil.etiquetas} @> ${arr}` : sql`${zapFunil.etiquetas} && ${arr}`);
  }
  if (f.comLead === true) c.push(isNotNull(zapFunil.taskId));
  if (f.comLead === false) c.push(isNull(zapFunil.taskId));
  const busca = f.busca?.trim();
  if (busca) {
    const like = `%${escaparLike(busca)}%`;
    const alternativas: SQL[] = [ilike(zapFunil.nome, like), ilike(zapFunil.cidade, like)];
    const digitos = busca.replace(/\D/g, '');
    if (digitos.length >= 4) alternativas.push(sql`${zapFunil.telefone} LIKE ${`%${digitos}%`}`);
    const chave = chaveTelefone(busca);
    if (chave) alternativas.push(eq(zapFunil.telefone, chave));
    c.push(or(...alternativas) as SQL);
  }
  return c;
}

const ordemSql = (f: FiltrosCarteira): SQL[] => {
  const dir = f.direcao ?? (f.ordenar === 'nome' ? 'asc' : 'desc');
  if (f.ordenar === 'nome') return [dir === 'asc' ? sql`lower(${zapFunil.nome}) ASC NULLS LAST` : sql`lower(${zapFunil.nome}) DESC NULLS LAST`, sql`${zapFunil.id} ASC`];
  return [dir === 'asc' ? sql`${zapFunil.ultimaConversaEm} ASC NULLS LAST` : sql`${zapFunil.ultimaConversaEm} DESC NULLS LAST`, sql`${zapFunil.atualizadoEm} DESC`, sql`${zapFunil.id} ASC`];
};

interface ItemCarteira {
  id: number;
  nome: string | null;
  telefone: string | null;
  telefoneWhatsapp: string | null;
  cidade: string | null;
  uf: string | null;
  responsavelUserId: number | null;
  responsavelNome: string | null;
  fase: FaseFunil | null;
  faseDesde: Date | null;
  etiquetas: Array<{ id: number; nome: string; cor: string; origem: string }>;
  ultimaConversaEm: Date | null;
  ultimaCompraEm: Date | null;
  totalPedidos: number;
  taskId: number | null;
  leadTitulo: string | null;
  notasTotal: number;
  atualizadoEm: Date;
}

function paraItem(
  l: LinhaCarteira & { atualizadoEm: Date },
  notasTotal: number,
  nomes: Map<number, string>,
  catalogo: Map<number, { id: number; nome: string; cor: string; origem: string }>,
  compras: Map<number, ComprasContato>,
  leads: Map<number, LeadParaCompra>,
): ItemCarteira {
  const lead = l.taskId != null ? leads.get(l.taskId) : undefined;
  const c = compras.get(l.id as number);
  const telLead = lead ? normalizeBrPhone(lead.phone) : null;
  return {
    id: l.id as number,
    nome: l.nome,
    telefone: l.telefone,
    telefoneWhatsapp: telLead ? `55${telLead}` : telefoneParaWhatsapp(l.telefone),
    cidade: l.cidade,
    uf: l.uf,
    responsavelUserId: l.responsavelUserId,
    responsavelNome: l.responsavelUserId != null ? (nomes.get(l.responsavelUserId) ?? null) : null,
    fase: l.fase,
    faseDesde: l.fase ? l.faseDesde : null,
    etiquetas: l.etiquetas.map((id) => catalogo.get(id) ?? { id, nome: `#${id}`, cor: '#94a3b8', origem: 'crm' }),
    ultimaConversaEm: l.ultimaConversaEm,
    ultimaCompraEm: c?.ultimaCompraEm ?? null,
    totalPedidos: c?.totalPedidos ?? 0,
    taskId: l.taskId,
    leadTitulo: lead?.title ?? null,
    notasTotal,
    atualizadoEm: l.atualizadoEm,
  };
}

const colunasLista = { ...colunas, notas: sql<unknown>`'[]'::jsonb`, notasTotal: sql<number>`jsonb_array_length(${zapFunil.notas})` };

/** Carrega e filtra a carteira. `amplo` (ordenar por compra / sem compra há N dias / exportar) lê tudo e pagina na memória. */
async function consultarCarteira(f: FiltrosCarteira, ator: { id: number; papel: string }, opcoes: { pagina: number; limiteAmplo?: number; forcarAmplo?: boolean }) {
  const where = and(...condicoes(f, ator));
  const amplo = opcoes.forcarAmplo === true || f.ordenar === 'ultimaCompra' || f.semCompraHaDias !== undefined;
  const catalogoRows = await catalogoEtiquetas();
  const catalogo = new Map(catalogoRows.map((r) => [r.id, r]));
  const agora = new Date();

  const ler = async (limite: number, deslocamento: number) => {
    const rows = await db.select(colunasLista).from(zapFunil).where(where).orderBy(...ordemSql(f)).limit(limite).offset(deslocamento);
    return (rows as unknown as Array<LinhaBanco & { notasTotal: number }>).map((r) => ({ ...paraLinha(r), notasTotal: r.notasTotal }));
  };

  let linhas: Array<LinhaCarteira & { atualizadoEm: Date; notasTotal: number }>;
  let total: number;
  let compras: Map<number, ComprasContato>;
  let leads: Map<number, LeadParaCompra>;
  let parcial = false;
  if (!amplo) {
    const [{ n }] = (await db.select({ n: sql<number>`count(*)::int` }).from(zapFunil).where(where)) as Array<{ n: number }>;
    total = n;
    linhas = await ler(POR_PAGINA_CARTEIRA, (opcoes.pagina - 1) * POR_PAGINA_CARTEIRA);
    ({ compras, leads, parcial } = await comprasDosContatos(linhas.map((l) => ({ id: l.id as number, telefone: l.telefone, taskId: l.taskId })), false));
  } else {
    const todas = await ler(opcoes.limiteAmplo ?? LIMITE_CARTEIRA, 0);
    ({ compras, leads, parcial } = await comprasDosContatos(todas.map((l) => ({ id: l.id as number, telefone: l.telefone, taskId: l.taskId })), true));
    let filtradas = todas;
    if (f.semCompraHaDias !== undefined) {
      const corte = agora.getTime() - f.semCompraHaDias * 86_400_000;
      filtradas = filtradas.filter((l) => {
        const d = compras.get(l.id as number)?.ultimaCompraEm;
        return !d || d.getTime() < corte;
      });
    }
    if (f.ordenar === 'ultimaCompra') {
      const dir = f.direcao === 'asc' ? 1 : -1;
      filtradas = [...filtradas].sort((a, b) => {
        const da = compras.get(a.id as number)?.ultimaCompraEm?.getTime();
        const db_ = compras.get(b.id as number)?.ultimaCompraEm?.getTime();
        if (da === undefined && db_ === undefined) return (a.id as number) - (b.id as number);
        if (da === undefined) return 1; // sem compra sempre por último
        if (db_ === undefined) return -1;
        return (da - db_) * dir || (a.id as number) - (b.id as number);
      });
    }
    total = filtradas.length;
    linhas = opcoes.forcarAmplo ? filtradas : filtradas.slice((opcoes.pagina - 1) * POR_PAGINA_CARTEIRA, opcoes.pagina * POR_PAGINA_CARTEIRA);
  }
  const nomes = await nomesDosUsuarios(linhas.map((l) => l.responsavelUserId));
  return { itens: linhas.map((l) => paraItem(l, l.notasTotal, nomes, catalogo, compras, leads)), total, parcial };
}

export const zapCarteiraRouter = router({
  /**
   * A extensão cria uma etiqueta COMERCIAL nova no catálogo do CRM ("de cliente, vai para o CRM"). Qualquer atendente logado.
   * Idempotente por nome normalizado (sem acento, minúsculo, espaços colapsados): se já existe, devolve a existente (`criada: false`,
   * a cor existente vence). Etiqueta interna da extensão NUNCA deve ser enviada.
   */
  criarEtiqueta: protectedProcedure.input(criarEtiquetaInput).mutation(async ({ input }) => {
    if (etiquetaReservada(input.nome)) throw new TRPCError({ code: 'BAD_REQUEST', message: MSG_ETIQUETA_RESERVADA });
    const alvo = normalizarNomeEtiqueta(input.nome);
    const catalogo = await catalogoEtiquetas();
    const existente = catalogo.find((t) => normalizarNomeEtiqueta(t.nome) === alvo);
    if (existente) return { id: existente.id, nome: existente.nome, cor: existente.cor, origem: existente.origem, criada: false as const };
    if (catalogo.length >= LIMITE_CATALOGO_ETIQUETAS) throw new TRPCError({ code: 'BAD_REQUEST', message: MSG_CATALOGO_CHEIO });
    const [criada] = await db
      .insert(tags)
      .values({ name: input.nome, color: input.cor ?? '#6366f1', origem: 'vitazap' })
      .onConflictDoNothing({ target: tags.name })
      .returning({ id: tags.id, nome: tags.name, cor: tags.color, origem: tags.origem });
    if (criada) return { ...criada, criada: true as const };
    // Perdeu a corrida para o mesmo nome exato: devolve a que ficou.
    const [igual] = await db.select({ id: tags.id, nome: tags.name, cor: tags.color, origem: tags.origem }).from(tags).where(eq(tags.name, input.nome)).limit(1);
    if (!igual) throw new TRPCError({ code: 'CONFLICT', message: 'Não foi possível criar a etiqueta. Tente de novo.' });
    return { ...igual, criada: false as const };
  }),

  /**
   * Grava em lote (até 200) o que a extensão marcou. Resposta por item, na ordem enviada (`i`): ok, recusado (+ `codigo`/`motivo`) ou
   * ignorado (não passa na regra da carteira: sem fase, etiqueta comercial nem lead). `etiquetas` = lista COMPLETA de ids do catálogo
   * (substitui); ausente = não mexe. `notas` = só as novas/alteradas (id estável da extensão); `notasRemovidas` = ids a apagar.
   * `taskId` = lead do próprio atendente (null desfaz). Com lead do atendente vinculado, as etiquetas são gravadas também em tasks.tags
   * (mantendo as que o lead já tem).
   */
  sincronizar: protectedProcedure.input(sincronizarInput).mutation(async ({ ctx, input }) => {
    const ator = { id: ctx.user.id, papel: ctx.user.role };
    const agora = new Date();
    const refs = input.itens.map(normalizarRef);
    const [existentes, catalogoRows] = await Promise.all([linhasDosContatos(refs), catalogoEtiquetas()]);

    const taskIds = dedup(input.itens.flatMap((it) => (typeof it.taskId === 'number' ? [it.taskId] : [])));
    const tarefas = new Map<number, { tags: string[]; minha: boolean }>();
    if (taskIds.length > 0) {
      const minhas = await leadsDoUsuario(taskIds, ator.id, ctx.user.name ?? '');
      for (const [id, t] of minhas) tarefas.set(id, { tags: t, minha: true });
      if (ehStaffFunil(ator.papel)) {
        const restantes = taskIds.filter((id) => !minhas.has(id));
        if (restantes.length > 0) {
          const outras = await db.select({ id: tasks.id, tags: tasks.tags }).from(tasks).where(inArray(tasks.id, restantes));
          for (const t of outras) tarefas.set(t.id, { tags: t.tags ?? [], minha: false });
        }
      }
    }

    // Só conta a carteira (varredura de até 20 mil linhas) quando há contato que pode entrar nela.
    const podeEntrar = refs.some((r) => {
      const l = acharLinha(r, existentes);
      return !l || !naCarteira(l);
    });
    let folga = LIMITE_CARTEIRA;
    if (podeEntrar) {
      const [{ n }] = (await db.select({ n: sql<number>`count(*)::int` }).from(zapFunil).where(NA_CARTEIRA)) as Array<{ n: number }>;
      folga = Math.max(0, LIMITE_CARTEIRA - n);
    }

    const nomes = await nomesDosUsuarios([ator.id, ...existentes.map((l) => l.responsavelUserId)]);
    const nomeDe = (id: number) => nomes.get(id) ?? null;
    const plano = planejarSincronia(input.itens, existentes, {
      ator,
      atorNome: ctx.user.name ?? '',
      catalogo: new Map(catalogoRows.map((r) => [r.id, r.nome])),
      tarefas,
      nomeDoUsuario: nomeDe,
      folga,
      agora,
    });
    const resultados: ResultadoSincronia[] = plano.resultados;
    const recusar = (linha: LinhaCarteira, motivo: string) => {
      for (const r of resultados) {
        const ref = refs[r.i];
        if (r.status === 'ok' && ref && acharLinha(ref, [linha])) Object.assign(r, { status: 'recusado', codigo: 'ja_acompanhado', motivo });
      }
    };
    const falhou = new Set<LinhaCarteira>();
    const valores = (l: LinhaCarteira) => ({
      nome: l.nome, telefone: l.telefone, fase: l.fase, faseDesde: l.faseDesde, responsavelUserId: l.responsavelUserId,
      etiquetas: l.etiquetas, notas: l.notas, ultimaConversaEm: l.ultimaConversaEm, taskId: l.taskId, cidade: l.cidade, uf: l.uf,
      atualizadoEm: agora, atualizadoPor: ator.id,
    });

    // Novas: INSERT ... ON CONFLICT DO NOTHING (duas pessoas marcando o mesmo contato ao mesmo tempo: a segunda é recusada, nunca duplica).
    if (plano.inserir.length > 0) {
      const criadas = await db
        .insert(zapFunil)
        .values(plano.inserir.map((l) => ({ chave: l.chave, nomeHash: l.nomeHash, ...valores(l) })))
        .onConflictDoNothing({ target: zapFunil.chave })
        .returning({ id: zapFunil.id, chave: zapFunil.chave });
      const idPorChave = new Map(criadas.map((c) => [c.chave, c.id]));
      for (const l of plano.inserir) {
        const id = idPorChave.get(l.chave);
        if (id === undefined) { falhou.add(l); recusar(l, 'este contato acabou de ser marcado por outra pessoa; atualize a lista'); }
        else l.id = id;
      }
    }

    // Existentes: o UPDATE repete a regra de dono no WHERE (atendente só mexe no que é dele ou está livre), contra corrida.
    const atualizacoes = await Promise.all(plano.atualizar.map(async (l) => {
      const dono = ehStaffFunil(ator.papel)
        ? undefined
        : or(and(isNull(zapFunil.fase), FORA_DA_CARTEIRA), isNull(zapFunil.responsavelUserId), eq(zapFunil.responsavelUserId, ator.id));
      const feito = await db.update(zapFunil).set(valores(l)).where(and(eq(zapFunil.id, l.id as number), dono)).returning({ id: zapFunil.id });
      return { l, ok: feito.length > 0 };
    }));
    for (const a of atualizacoes) if (!a.ok) { falhou.add(a.l); recusar(a.l, 'o contato mudou de responsável agora há pouco; atualize a lista'); }

    const entradas = plano.historico.filter((h) => !falhou.has(h.linha as LinhaCarteira) && h.linha.id !== null);
    if (entradas.length > 0) {
      try {
        await db.insert(zapFunilHistorico).values(entradas.map((h) => ({
          funilId: h.linha.id as number, tipo: h.tipo, faseDe: h.faseDe, fasePara: h.fasePara,
          deUserId: h.deUserId, paraUserId: h.paraUserId, obs: h.obs, autorUserId: ator.id, quando: agora,
        })));
      } catch (e) { console.error('[zap-carteira] histórico falhou:', (e as Error)?.message); }
    }

    if (plano.espelhos.length > 0) await aplicarEspelhos(plano.espelhos, new Map([...tarefas].map(([id, t]) => [id, t.tags])));

    const gravados = plano.inserir.filter((l) => !falhou.has(l)).length + atualizacoes.filter((a) => a.ok).length;
    return { itens: resultados, gravados };
  }),

  /**
   * O que mudou no CRM (pelo admin ou por outro computador do mesmo atendente), para a extensão atualizar o cache: fase, etiquetas,
   * notas, vínculo e responsável. Atendente: só os contatos DELE; staff: todos (ou só os dele com `somenteMeus`). Sem `desde`: só quem
   * está na carteira. Com `desde`: tudo que mudou, INCLUSIVE quem saiu da carteira (`naCarteira: false`) para a extensão apagar as
   * marcas. Paginado por id (`depois` = `proximo` da página anterior); use o `consultadoEm` da PRIMEIRA página como próximo `desde`.
   */
  listar: protectedProcedure.input(listarCarteiraInput).query(async ({ ctx, input }) => {
    const ator = { id: ctx.user.id, papel: ctx.user.role };
    const limite = input?.limite ?? LISTAR_EXTENSAO_PADRAO;
    const consultadoEm = new Date();
    const so = !ehStaffFunil(ator.papel) || input?.somenteMeus === true ? eq(zapFunil.responsavelUserId, ator.id) : undefined;
    const where = and(
      so,
      input?.desde ? gte(zapFunil.atualizadoEm, input.desde) : NA_CARTEIRA,
      input?.depois ? gt(zapFunil.id, input.depois) : undefined,
    );
    const rows = await db.select(colunas).from(zapFunil).where(where).orderBy(asc(zapFunil.id)).limit(limite + 1);
    const linhas = (rows as LinhaBanco[]).map(paraLinha);
    const pagina = linhas.slice(0, limite).filter((l) => podeVerLinha(ator, l));
    const nomes = await nomesDosUsuarios(pagina.map((l) => l.responsavelUserId));
    return {
      itens: pagina.map((l) => ({
        telefone: l.telefone,
        nomeHash: l.nomeHash,
        nome: l.nome,
        fase: l.fase,
        faseDesde: l.fase ? l.faseDesde : null,
        etiquetas: l.etiquetas,
        notas: l.notas,
        ultimaConversaEm: l.ultimaConversaEm,
        taskId: l.taskId,
        cidade: l.cidade,
        uf: l.uf,
        responsavelUserId: l.responsavelUserId,
        responsavelNome: l.responsavelUserId != null ? (nomes.get(l.responsavelUserId) ?? null) : null,
        meu: l.responsavelUserId === ator.id,
        naCarteira: naCarteira(l),
        atualizadoEm: l.atualizadoEm,
      })),
      proximo: linhas.length > limite ? (linhas[limite - 1]?.id ?? null) : null,
      consultadoEm,
    };
  }),

  /**
   * Tira o contato da carteira: zera fase, etiquetas e vínculo (o lead/tarefa NÃO é apagado, as notas ficam guardadas na linha).
   * Só o responsável ou staff. Contato que não está na carteira: `removido: false`.
   */
  remover: protectedProcedure.input(removerCarteiraInput).mutation(async ({ ctx, input }) => {
    const ator = { id: ctx.user.id, papel: ctx.user.role };
    const ref = normalizarRef(input);
    const linha = acharLinha(ref, await linhasDosContatos([ref]));
    if (!linha || !naCarteira(linha)) return { ok: true as const, removido: false };
    if (!ehStaffFunil(ator.papel) && linha.responsavelUserId !== ator.id) throw new TRPCError({ code: 'FORBIDDEN', message: MSG_CARTEIRA_SEM_PERMISSAO });
    const agora = new Date();
    const dono = ehStaffFunil(ator.papel) ? undefined : eq(zapFunil.responsavelUserId, ator.id);
    const feito = await db
      .update(zapFunil)
      .set({ fase: null, faseDesde: agora, etiquetas: [], taskId: null, atualizadoEm: agora, atualizadoPor: ator.id })
      .where(and(eq(zapFunil.id, linha.id as number), dono))
      .returning({ id: zapFunil.id });
    if (feito.length === 0) throw new TRPCError({ code: 'CONFLICT', message: 'O contato mudou agora há pouco; atualize a lista e tente de novo.' });
    if (linha.fase !== null) {
      try {
        await db.insert(zapFunilHistorico).values({ funilId: linha.id as number, tipo: 'fase', faseDe: linha.fase, fasePara: null, deUserId: linha.responsavelUserId, paraUserId: linha.responsavelUserId, obs: 'removido da carteira', autorUserId: ator.id, quando: agora });
      } catch (e) { console.error('[zap-carteira] histórico de remoção falhou:', (e as Error)?.message); }
    }
    return { ok: true as const, removido: true };
  }),

  /** Tela: lista paginada (50) com filtros e ordenação. Staff: toda a carteira; atendente: só a dele (o filtro de responsável é ignorado). */
  listarTudo: protectedProcedure.input(listarTudoInput).query(async ({ ctx, input }) => {
    const ator = { id: ctx.user.id, papel: ctx.user.role };
    const f = input ?? {};
    const pagina = f.pagina ?? 1;
    const r = await consultarCarteira(f, ator, { pagina });
    return { itens: r.itens, total: r.total, pagina, porPagina: POR_PAGINA_CARTEIRA, paginas: Math.max(1, Math.ceil(r.total / POR_PAGINA_CARTEIRA)), comprasParciais: r.parcial };
  }),

  /** Tela: um contato com tudo (dados, fase+histórico, etiquetas, notas, lead, compras, campanhas, opt-out, último backup do responsável). */
  detalhe: protectedProcedure.input(detalheInput).query(async ({ ctx, input }) => {
    const ator = { id: ctx.user.id, papel: ctx.user.role };
    const linha = await linhaPorId(input.id);
    if (!linha || !naCarteira(linha) || !podeVerLinha(ator, linha)) throw new TRPCError({ code: 'NOT_FOUND', message: MSG_CARTEIRA_NAO_ENCONTRADO });
    const [catalogoRows, historicoRows, lead, comprasR, enviados, optOuts, backups] = await Promise.all([
      catalogoEtiquetas(),
      db
        .select({ tipo: zapFunilHistorico.tipo, faseDe: zapFunilHistorico.faseDe, fasePara: zapFunilHistorico.fasePara, deUserId: zapFunilHistorico.deUserId, paraUserId: zapFunilHistorico.paraUserId, obs: zapFunilHistorico.obs, autorUserId: zapFunilHistorico.autorUserId, quando: zapFunilHistorico.quando })
        .from(zapFunilHistorico)
        .where(eq(zapFunilHistorico.funilId, input.id))
        .orderBy(desc(zapFunilHistorico.quando), desc(zapFunilHistorico.id))
        .limit(50),
      linha.taskId != null
        ? db
            .select({ id: tasks.id, title: tasks.title, status: tasks.status, phone: tasks.phone, reminderDate: tasks.reminderDate, reminderEnabled: tasks.reminderEnabled, assignedTo: tasks.assignedTo, tags: tasks.tags, convertedAt: tasks.convertedAt, lastContactedAt: tasks.lastContactedAt, contactCount: tasks.contactCount })
            .from(tasks)
            .where(eq(tasks.id, linha.taskId))
            .limit(1)
        : Promise.resolve([]),
      comprasDosContatos([{ id: input.id, telefone: linha.telefone, taskId: linha.taskId }], false),
      db
        .select({ tipo: zapContatosEnviados.tipo, enviadoEm: zapContatosEnviados.enviadoEm, userId: zapContatosEnviados.userId, telefone: zapContatosEnviados.telefone, nomeHash: zapContatosEnviados.nomeHash })
        .from(zapContatosEnviados)
        .where(or(eq(zapContatosEnviados.nomeHash, linha.nomeHash), ...(linha.telefone ? [eq(zapContatosEnviados.telefone, linha.telefone)] : [])))
        .orderBy(desc(zapContatosEnviados.enviadoEm))
        .limit(50),
      db
        .select({ origem: zapOptOuts.origem, criadoEm: zapOptOuts.criadoEm, userId: zapOptOuts.userId, telefone: zapOptOuts.telefone, nomeHash: zapOptOuts.nomeHash })
        .from(zapOptOuts)
        .where(or(eq(zapOptOuts.nomeHash, linha.nomeHash), ...(linha.telefone ? [eq(zapOptOuts.telefone, linha.telefone)] : [])))
        .limit(10),
      linha.responsavelUserId != null
        ? db
            .select({ criadoEm: zapBackups.criadoEm, tamanhoBytes: zapBackups.tamanhoBytes, versaoExtensao: zapBackups.versaoExtensao })
            .from(zapBackups)
            .where(eq(zapBackups.userId, linha.responsavelUserId))
            .orderBy(desc(zapBackups.criadoEm), desc(zapBackups.id))
            .limit(1)
        : Promise.resolve([]),
    ]);
    const catalogo = new Map(catalogoRows.map((r) => [r.id, r]));
    const enviadosDoContato = enviados.filter((e) => mesmoContato(linha, e));
    const optOut = optOuts.find((o) => mesmoContato(linha, o)) ?? null;
    const nomes = await nomesDosUsuarios([linha.responsavelUserId, ...historicoRows.flatMap((h) => [h.deUserId, h.paraUserId, h.autorUserId]), ...enviadosDoContato.map((e) => e.userId), optOut?.userId]);
    const nome = (id: number | null | undefined) => (id != null ? (nomes.get(id) ?? null) : null);
    const item = paraItem(linha, linha.notas.length, nomes, catalogo, comprasR.compras, comprasR.leads);
    const l = lead[0];
    const comp = comprasR.compras.get(input.id);
    return {
      contato: { ...item, chave: linha.chave, nomeHash: linha.nomeHash, notas: linha.notas, meu: linha.responsavelUserId === ator.id },
      historico: historicoRows.map((h) => ({
        tipo: h.tipo as 'fase' | 'transferencia', faseDe: h.faseDe as FaseFunil | null, fasePara: h.fasePara as FaseFunil | null,
        deNome: nome(h.deUserId), paraNome: nome(h.paraUserId), autorNome: nome(h.autorUserId), obs: h.obs, quando: h.quando,
      })),
      lead: l ? { id: l.id, titulo: l.title, status: l.status, telefone: l.phone, lembrete: l.reminderDate, lembreteAtivo: l.reminderEnabled !== false, responsavel: l.assignedTo, tags: l.tags ?? [], convertidoEm: l.convertedAt, ultimoContatoEm: l.lastContactedAt, contatos: l.contactCount } : null,
      compras: { ultimaCompraEm: comp?.ultimaCompraEm ?? null, totalPedidos: comp?.totalPedidos ?? 0, pedidosEmAberto: comp?.pedidosEmAberto ?? 0 },
      campanhas: enviadosDoContato.map((e) => ({ tipo: e.tipo, enviadoEm: e.enviadoEm, porNome: nome(e.userId) })),
      optOut: optOut ? { origem: optOut.origem, desde: optOut.criadoEm, porNome: nome(optOut.userId) } : null,
      ultimoBackup: backups[0] ? { criadoEm: backups[0].criadoEm, tamanhoBytes: backups[0].tamanhoBytes, versaoExtensao: backups[0].versaoExtensao, responsavelNome: nome(linha.responsavelUserId) } : null,
    };
  }),

  /** Tela: busca leads/tarefas para vincular o contato. Staff: todos; atendente: só os dele. Até 15. */
  buscarLeads: protectedProcedure.input(buscarLeadsInput).query(async ({ ctx, input }) => {
    const like = `%${escaparLike(input.q)}%`;
    const digitos = input.q.replace(/\D/g, '');
    const alternativas: SQL[] = [ilike(tasks.title, like)];
    if (digitos.length >= 4) alternativas.push(sql`${soDigitosSql(tasks.phone)} LIKE ${`%${digitos}%`}`, sql`${soDigitosSql(tasks.cnpj)} LIKE ${`%${digitos}%`}`);
    const busca = or(...alternativas) as SQL;
    const where = ehStaffFunil(ctx.user.role) ? busca : and(await meusLeadsFilter(ctx.user.id, ctx.user.name ?? ''), busca);
    const rows = await db
      .select({ id: tasks.id, titulo: tasks.title, telefone: tasks.phone, responsavel: tasks.assignedTo, status: tasks.status })
      .from(tasks)
      .where(where)
      .orderBy(desc(tasks.updatedAt))
      .limit(15);
    return { itens: rows };
  }),

  /**
   * Tela: edita um contato. Staff: qualquer um; atendente: só os DELE (inclusive transferir). Campos opcionais, aplicados juntos:
   * fase, etiquetas (lista completa), responsavelUserId (transferência, grava no histórico), notaAdicionar / notaRemover,
   * vincularTaskId (lead existente; null desfaz), cidade, uf. Espelha as etiquetas no lead se ele é do responsável.
   */
  editar: protectedProcedure.input(editarInput).mutation(async ({ ctx, input }) => {
    const ator = { id: ctx.user.id, papel: ctx.user.role };
    const atual = await linhaPorId(input.id);
    if (!atual || !naCarteira(atual) || !podeVerLinha(ator, atual)) throw new TRPCError({ code: 'NOT_FOUND', message: MSG_CARTEIRA_NAO_ENCONTRADO });

    const catalogoRows = input.etiquetas !== undefined ? await catalogoEtiquetas() : [];
    const taskFinal = input.vincularTaskId !== undefined ? input.vincularTaskId : atual.taskId;
    let tarefa: { tags: string[]; doResponsavel: boolean } | null = null;
    if (taskFinal != null) {
      const [t] = await db.select({ id: tasks.id, tags: tasks.tags }).from(tasks).where(eq(tasks.id, taskFinal)).limit(1);
      if (t) {
        let doResponsavel = false;
        if (atual.responsavelUserId != null) {
          const [resp] = await db.select({ name: users.name }).from(users).where(eq(users.id, atual.responsavelUserId)).limit(1);
          doResponsavel = (await leadsDoUsuario([t.id], atual.responsavelUserId, resp?.name ?? '')).has(t.id);
        }
        // Atendente só vincula lead dele; staff vincula qualquer um.
        if (ehStaffFunil(ator.papel) || doResponsavel) tarefa = { tags: t.tags ?? [], doResponsavel };
      }
    }
    if (input.responsavelUserId !== undefined && input.responsavelUserId !== atual.responsavelUserId) {
      const [destino] = await db
        .select({ role: users.role, sellerStatus: sellers.status })
        .from(users)
        .leftJoin(sellers, eq(sellers.userId, users.id))
        .where(eq(users.id, input.responsavelUserId))
        .limit(1);
      if (!destinoAtivo(destino)) throw new TRPCError({ code: 'BAD_REQUEST', message: MSG_CARTEIRA_DESTINO_INVALIDO });
    }

    const agora = new Date();
    const r = planejarEdicao(atual, input, ator, ctx.user.name ?? '', { catalogo: new Map(catalogoRows.map((t) => [t.id, t.nome])), tarefa, novoIdNota: () => `crm-${randomUUID()}`, agora });
    if ('erro' in r) {
      const codigo = r.erro.codigo === 'sem_permissao' ? 'FORBIDDEN' : r.erro.codigo === 'nao_encontrado' ? 'NOT_FOUND' : 'BAD_REQUEST';
      throw new TRPCError({ code: codigo, message: r.erro.mensagem });
    }
    const { linha, historico, espelho, mudou } = r.plano;
    const nomes = await nomesDosUsuarios([linha.responsavelUserId]);
    if (!mudou) return { ok: true as const, alterado: false, contato: resumir(linha, (id) => nomes.get(id) ?? null) };

    const dono = ehStaffFunil(ator.papel) ? undefined : eq(zapFunil.responsavelUserId, ator.id);
    const feito = await db
      .update(zapFunil)
      .set({
        nome: linha.nome, fase: linha.fase, faseDesde: linha.faseDesde, responsavelUserId: linha.responsavelUserId, etiquetas: linha.etiquetas,
        notas: linha.notas, taskId: linha.taskId, cidade: linha.cidade, uf: linha.uf, atualizadoEm: agora, atualizadoPor: ator.id,
      })
      .where(and(eq(zapFunil.id, input.id), dono))
      .returning({ id: zapFunil.id });
    if (feito.length === 0) throw new TRPCError({ code: 'CONFLICT', message: 'O contato mudou agora há pouco; atualize a lista e tente de novo.' });
    if (historico.length > 0) {
      try {
        await db.insert(zapFunilHistorico).values(historico.map((h) => ({ funilId: input.id, tipo: h.tipo, faseDe: h.faseDe, fasePara: h.fasePara, deUserId: h.deUserId, paraUserId: h.paraUserId, obs: h.obs, autorUserId: ator.id, quando: agora })));
      } catch (e) { console.error('[zap-carteira] histórico da edição falhou:', (e as Error)?.message); }
    }
    if (espelho && tarefa) await aplicarEspelhos([espelho], new Map([[espelho.taskId, tarefa.tags]]));
    return { ok: true as const, alterado: true, contato: resumir(linha, (id) => nomes.get(id) ?? null) };
  }),

  /** Staff: exporta a carteira (com os filtros aplicados) em CSV UTF-8 com BOM, separador ponto e vírgula. Até 20.000 linhas. */
  exportarCsv: staffProcedure.input(exportarCsvInput).query(async ({ ctx, input }) => {
    const ator = { id: ctx.user.id, papel: ctx.user.role };
    const r = await consultarCarteira(input ?? {}, ator, { pagina: 1, limiteAmplo: LIMITE_EXPORTACAO, forcarAmplo: true });
    const csv = montarCsv(
      r.itens.map((i) => [
        i.nome, i.telefone, i.cidade, i.uf, i.responsavelNome, i.fase, formatarDataBR(i.faseDesde), i.etiquetas.map((e) => e.nome).join(', '),
        formatarDataHoraBR(i.ultimaConversaEm), formatarDataBR(i.ultimaCompraEm), i.totalPedidos, i.taskId, i.leadTitulo, i.notasTotal, formatarDataHoraBR(i.atualizadoEm),
      ]),
    );
    return { csv, total: r.itens.length, truncado: r.total >= LIMITE_EXPORTACAO, comprasParciais: r.parcial };
  }),
});

export type ZapCarteiraRouter = typeof zapCarteiraRouter;
