// Base de transportadoras e motoristas (contrato 0786, 08/12/2026): compartilhada por todos os usuários logados (inclusive o
// funcionário de embarque). A extensão sincroniza; o admin/gerente edita, remove e exporta. Sem texto de mensagem. Regras: server/lib/zapTransporte.ts.
import { and, asc, eq, ilike, inArray, isNotNull, or, sql, type SQL } from 'drizzle-orm';
import { TRPCError } from '@trpc/server';
import { router, protectedProcedure, staffProcedure } from '../trpc';
import { db } from '../db';
import { users, zapTransportadores } from '../db/schema';
import { escaparLike, formatarDataHoraBR } from '../lib/zapCarteira';
import {
  editarTransporteInput,
  exportarTransporteInput,
  LIMITE_EXPORTACAO_TRANSPORTE,
  LIMITE_LISTA_PADRAO,
  listarTransporteInput,
  montarCsvTransporte,
  normalizarRegioes,
  planejarSincronia,
  podeEditarTransporte,
  removerTransporteInput,
  sincronizarTransporteInput,
  telefoneCanonico,
  telefoneParaWhatsappTransporte,
  ufsDaRegiao,
  type FiltrosTransporte,
  type LinhaTransporte,
} from '../lib/zapTransporte';

const T = zapTransportadores;

/** Filtros da lista. `semUf` deixa de fora uf/região (usado nas contagens por UF, para os chips continuarem clicáveis). */
function condicoes(f: FiltrosTransporte, semUf = false): SQL[] {
  const c: SQL[] = [];
  if (f.tipo) c.push(eq(T.tipo, f.tipo));
  if (!semUf && f.uf) c.push(eq(T.uf, f.uf));
  if (!semUf && f.regiao) c.push(inArray(T.uf, [...ufsDaRegiao(f.regiao)]));
  if (f.interesse) c.push(sql`${T.regioes} @> ARRAY[${f.interesse}]::text[]`);
  const q = f.busca?.trim();
  if (q) {
    const like = `%${escaparLike(q)}%`;
    const digitos = q.replace(/\D/g, '');
    const alvos: SQL[] = [ilike(T.nome, like), ilike(T.nomeLimpo, like), ilike(T.cidade, like)];
    if (digitos.length >= 4) alvos.push(ilike(T.telefone, `%${digitos}%`));
    c.push(or(...alvos) as SQL);
  }
  return c;
}

const colunas = {
  id: T.id, nome: T.nome, nomeLimpo: T.nomeLimpo, telefone: T.telefone, tipo: T.tipo, cidade: T.cidade, uf: T.uf, regioes: T.regioes,
  notas: T.notas, origem: T.origem, criadoPor: T.criadoPor, criadoPorNome: users.name, atualizadoEm: T.atualizadoEm,
};

export const zapTransporteRouter = router({
  /** A extensão envia o que detectou pelo nome ou o que o atendente marcou. Upsert; nunca apaga. */
  sincronizar: protectedProcedure.input(sincronizarTransporteInput).mutation(async ({ ctx, input }) => {
    const telefones = [...new Set(input.itens.map((i) => telefoneCanonico(i.telefone)).filter((t): t is string => !!t))];
    const hashes = [...new Set(input.itens.map((i) => i.nomeHash))];
    const alvos: SQL[] = [inArray(T.nomeHash, hashes)];
    if (telefones.length > 0) alvos.push(inArray(T.telefone, telefones));
    const existentes: LinhaTransporte[] = await db
      .select({
        id: T.id, nomeHash: T.nomeHash, telefone: T.telefone, nome: T.nome, nomeLimpo: T.nomeLimpo, tipo: T.tipo, cidade: T.cidade, uf: T.uf,
        regioes: T.regioes, notas: T.notas, origem: T.origem, editadoNoCrmEm: T.editadoNoCrmEm,
      })
      .from(T)
      .where(or(...alvos))
      .limit(2000);

    const plano = planejarSincronia(input.itens, existentes);
    let criados = 0;
    if (plano.inserir.length > 0) {
      const r = await db
        .insert(T)
        .values(plano.inserir.map((n) => ({ ...n, criadoPor: ctx.user.id })))
        .onConflictDoNothing()
        .returning({ id: T.id });
      criados = r.length;
    }
    await Promise.all(
      plano.atualizar.map((a) => db.update(T).set({ ...a.mudanca, atualizadoEm: new Date() }).where(eq(T.id, a.id))),
    );
    return { ok: true as const, criados, atualizados: plano.atualizar.length };
  }),

  /** Todo usuário logado vê a base inteira (é base da empresa). */
  listar: protectedProcedure.input(listarTransporteInput).query(async ({ ctx, input }) => {
    const limite = input.limite ?? LIMITE_LISTA_PADRAO;
    const inicio = input.cursor ?? 0;
    const ator = { id: ctx.user.id, papel: ctx.user.role };
    const where = and(...condicoes(input));
    const [linhas, [total], porUf] = await Promise.all([
      db
        .select(colunas)
        .from(T)
        .leftJoin(users, eq(users.id, T.criadoPor))
        .where(where)
        .orderBy(asc(sql`lower(coalesce(${T.nomeLimpo}, ${T.nome}))`), asc(T.id))
        .limit(limite + 1)
        .offset(inicio),
      db.select({ n: sql<number>`count(*)::int` }).from(T).where(where),
      db
        .select({ uf: T.uf, n: sql<number>`count(*)::int` })
        .from(T)
        .where(and(isNotNull(T.uf), ...condicoes(input, true)))
        .groupBy(T.uf),
    ]);
    const pagina = linhas.slice(0, limite);
    const contagemPorUf: Record<string, number> = {};
    for (const r of porUf) if (r.uf) contagemPorUf[r.uf] = r.n;
    return {
      itens: pagina.map((l) => ({
        id: l.id,
        nome: l.nome,
        nomeLimpo: l.nomeLimpo,
        telefone: l.telefone,
        telefoneWhatsapp: telefoneParaWhatsappTransporte(l.telefone),
        tipo: l.tipo,
        cidade: l.cidade,
        uf: l.uf,
        regioes: l.regioes,
        notas: l.notas,
        origem: l.origem,
        criadoPorNome: l.criadoPorNome ?? null,
        atualizadoEm: l.atualizadoEm,
        podeEditar: podeEditarTransporte(ator, l.criadoPor),
      })),
      proximo: linhas.length > limite ? inicio + limite : null,
      total: total?.n ?? 0,
      contagemPorUf,
    };
  }),

  /** Staff ou quem criou o registro. Grava `editadoNoCrmEm`: a partir daí a extensão não sobrescreve regiões nem notas. */
  editar: protectedProcedure.input(editarTransporteInput).mutation(async ({ ctx, input }) => {
    const [linha] = await db.select({ id: T.id, criadoPor: T.criadoPor }).from(T).where(eq(T.id, input.id)).limit(1);
    if (!linha) throw new TRPCError({ code: 'NOT_FOUND', message: 'Registro não encontrado.' });
    if (!podeEditarTransporte({ id: ctx.user.id, papel: ctx.user.role }, linha.criadoPor)) {
      throw new TRPCError({ code: 'FORBIDDEN', message: 'Só o admin, o gerente ou quem cadastrou pode editar.' });
    }
    const vazio = (s: string | null | undefined) => (s === undefined ? undefined : s && s.trim() ? s.trim() : null);
    const mudanca = {
      tipo: input.tipo,
      nomeLimpo: vazio(input.nomeLimpo),
      cidade: vazio(input.cidade),
      uf: input.uf,
      regioes: input.regioes ? normalizarRegioes(input.regioes) : undefined,
      notas: vazio(input.notas),
    };
    if (Object.values(mudanca).every((v) => v === undefined)) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Nada para alterar.' });
    const agora = new Date();
    await db.update(T).set({ ...mudanca, editadoNoCrmEm: agora, atualizadoEm: agora }).where(eq(T.id, input.id));
    return { ok: true as const };
  }),

  /** Só staff apaga a linha. */
  remover: staffProcedure.input(removerTransporteInput).mutation(async ({ input }) => {
    const r = await db.delete(T).where(eq(T.id, input.id)).returning({ id: T.id });
    if (r.length === 0) throw new TRPCError({ code: 'NOT_FOUND', message: 'Registro não encontrado.' });
    return { ok: true as const };
  }),

  /** Staff: exporta (com os filtros aplicados) em CSV UTF-8 com BOM, separador ponto e vírgula. Até 20.000 linhas. */
  exportarCsv: staffProcedure.input(exportarTransporteInput).query(async ({ input }) => {
    const linhas = await db
      .select(colunas)
      .from(T)
      .leftJoin(users, eq(users.id, T.criadoPor))
      .where(and(...condicoes(input ?? {})))
      .orderBy(asc(sql`lower(coalesce(${T.nomeLimpo}, ${T.nome}))`), asc(T.id))
      .limit(LIMITE_EXPORTACAO_TRANSPORTE);
    const csv = montarCsvTransporte(
      linhas.map((l) => [l.nome, l.nomeLimpo, l.tipo, l.telefone, l.cidade, l.uf, l.regioes.join(', '), l.notas, l.criadoPorNome, formatarDataHoraBR(l.atualizadoEm)]),
    );
    return { csv, total: linhas.length, truncado: linhas.length >= LIMITE_EXPORTACAO_TRANSPORTE };
  }),
});

export type ZapTransporteRouter = typeof zapTransporteRouter;
