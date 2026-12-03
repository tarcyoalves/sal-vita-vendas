// Funil de vendas da extensão Vita Zap no CRM (02/12/2026). ÁREA SEPARADA: tabelas zap_funil e zap_funil_historico; não toca em tasks
// nem se liga a lead/tarefa/pedido/SMBI. Atendente vê e altera só os contatos de que é responsável; admin/gerente veem todos.
// Sem polling: a extensão chama ao abrir o painel e ao mudar uma fase. Nada de texto de mensagem; nada sensível em log.
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm';
import { TRPCError } from '@trpc/server';
import { router, protectedProcedure } from '../trpc';
import { db } from '../db';
import { sellers, users, zapFunil, zapFunilHistorico } from '../db/schema';
import { FORA_DA_CARTEIRA, NA_CARTEIRA } from '../lib/zapCarteiraSql';
import {
  acharLinha,
  cortarLista,
  destinoAtivo,
  ehStaffFunil,
  filtrarVisiveis,
  historicoFunilInput,
  LIMITE_HISTORICO_PADRAO,
  LIMITE_LISTA_FUNIL,
  listarFunilInput,
  normalizarRef,
  planejarSalvar,
  podeVerLinha,
  salvarFunilInput,
  transferirFunilInput,
  validarTransferencia,
  type FaseFunil,
  type LinhaFunil,
  type ResultadoSalvar,
} from '../lib/zapFunil';

const dedup = <T>(xs: T[]): T[] => [...new Set(xs)];

export const MSG_FUNIL_SEM_PERMISSAO = 'Só o responsável pelo contato ou um gestor pode transferi-lo.';
export const MSG_FUNIL_NAO_ENCONTRADO = 'Contato não encontrado no funil.';
export const MSG_FUNIL_DESTINO_INVALIDO = 'Destino inválido: escolha um atendente ativo.';
export const MSG_FUNIL_MESMO_RESPONSAVEL = 'Este contato já é acompanhado por essa pessoa.';

const colunasLinha = {
  id: zapFunil.id,
  chave: zapFunil.chave,
  telefone: zapFunil.telefone,
  nomeHash: zapFunil.nomeHash,
  nome: zapFunil.nome,
  fase: zapFunil.fase,
  faseDesde: zapFunil.faseDesde,
  responsavelUserId: zapFunil.responsavelUserId,
  // Carteira do Vita Zap: contato com etiqueta/lead (mesmo sem fase) não está "livre" para outro atendente pegar.
  noCarteira: sql<boolean>`${NA_CARTEIRA}`,
};
type LinhaBanco = Omit<LinhaFunil, 'fase'> & { fase: string | null };
const paraLinha = (r: LinhaBanco): LinhaFunil => ({ ...r, fase: r.fase as FaseFunil | null });

async function nomesDosUsuarios(ids: Array<number | null | undefined>): Promise<Map<number, string>> {
  const uniq = dedup(ids.filter((x): x is number => typeof x === 'number'));
  const mapa = new Map<number, string>();
  if (uniq.length === 0) return mapa;
  const rows = await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, uniq));
  for (const r of rows) mapa.set(r.id, r.name);
  return mapa;
}

/** Linhas do funil que casam com os contatos (por telefone OU hash do nome; o casamento fino é `mesmoContato`). */
async function linhasDosContatos(refs: Array<{ telefone: string | null; nomeHash: string }>): Promise<LinhaFunil[]> {
  const telefones = dedup(refs.flatMap((r) => (r.telefone ? [r.telefone] : [])));
  const hashes = dedup(refs.map((r) => r.nomeHash));
  const rows = await db
    .select(colunasLinha)
    .from(zapFunil)
    .where(or(...(telefones.length > 0 ? [inArray(zapFunil.telefone, telefones)] : []), inArray(zapFunil.nomeHash, hashes)))
    .orderBy(asc(zapFunil.id))
    .limit(refs.length * 5 + 50);
  return rows.map(paraLinha);
}

export const zapFunilRouter = router({
  /**
   * Contatos do funil. Atendente: só os dele. Staff: todos (com o nome do responsável).
   * Sem `desde`: só quem está no funil (fase preenchida). Com `desde`: tudo que mudou desde então, INCLUSIVE quem saiu do funil
   * (item com `fase: null`) para a extensão apagar do cache. Limite 2000, mais recentes primeiro; `truncado` avisa o corte.
   * CARTEIRA (03/12/2026): continua devolvendo SÓ quem tem fase (sem `desde`) e os MESMOS campos; contatos que estão na carteira só por
   * etiqueta/lead (sem fase) NÃO aparecem aqui sem `desde` e, com `desde`, chegam como `fase: null` (a extensão antiga os ignora como
   * "fora do funil"). Etiquetas, notas e lead vêm de `zapCarteira.listar`.
   */
  listar: protectedProcedure.input(listarFunilInput).query(async ({ ctx, input }) => {
    const ator = { id: ctx.user.id, papel: ctx.user.role };
    const desde = input?.desde;
    const where = and(
      ehStaffFunil(ator.papel) ? undefined : eq(zapFunil.responsavelUserId, ator.id),
      desde ? gte(zapFunil.atualizadoEm, desde) : isNotNull(zapFunil.fase),
    );
    const rows = await db
      .select({ ...colunasLinha, atualizadoEm: zapFunil.atualizadoEm })
      .from(zapFunil)
      .where(where)
      .orderBy(desc(zapFunil.atualizadoEm), asc(zapFunil.id))
      .limit(LIMITE_LISTA_FUNIL + 1);
    const { itens, truncado } = cortarLista(filtrarVisiveis(ator, rows));
    const nomes = await nomesDosUsuarios(itens.map((r) => r.responsavelUserId));
    return {
      itens: itens.map((r) => ({
        telefone: r.telefone,
        nomeHash: r.nomeHash,
        nome: r.nome,
        fase: r.fase as FaseFunil | null,
        faseDesde: r.faseDesde,
        atualizadoEm: r.atualizadoEm,
        responsavelUserId: r.responsavelUserId,
        responsavelNome: r.responsavelUserId != null ? (nomes.get(r.responsavelUserId) ?? null) : null,
        meu: r.responsavelUserId === ator.id,
      })),
      truncado,
      consultadoEm: new Date(),
    };
  }),

  /**
   * Grava fases em lote (até 200). Resposta por item, na ordem enviada (`i`): ok, ou recusado + motivo
   * ("já é acompanhado por FULANO" quando o contato é de outro e quem pede é atendente). `fase: null` tira do funil.
   */
  salvar: protectedProcedure.input(salvarFunilInput).mutation(async ({ ctx, input }) => {
    const ator = { id: ctx.user.id, papel: ctx.user.role };
    const agora = new Date();
    const refs = input.itens.map(normalizarRef);
    const existentes = await linhasDosContatos(refs);
    const nomes = await nomesDosUsuarios([ator.id, ...existentes.map((l) => l.responsavelUserId)]);
    const nomeDe = (id: number) => nomes.get(id) ?? null;
    const plano = planejarSalvar(input.itens, existentes, ator, nomeDe, agora);
    const resultados: ResultadoSalvar[] = plano.resultados;
    const recusar = (linha: LinhaFunil, motivo: string) => {
      for (const r of resultados) {
        const ref = refs[r.i];
        if (r.status === 'ok' && ref && acharLinha(ref, [linha])) Object.assign(r, { status: 'recusado', motivo });
      }
    };
    const falhou = new Set<LinhaFunil>();

    // Novas: INSERT ... ON CONFLICT DO NOTHING (duas pessoas marcando o mesmo contato ao mesmo tempo: a segunda é recusada, nunca duplica).
    if (plano.inserir.length > 0) {
      const criadas = await db
        .insert(zapFunil)
        .values(plano.inserir.map((l) => ({
          chave: l.chave, telefone: l.telefone, nomeHash: l.nomeHash, nome: l.nome, fase: l.fase, faseDesde: l.faseDesde,
          responsavelUserId: l.responsavelUserId, atualizadoEm: agora, atualizadoPor: ator.id,
        })))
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
      const feito = await db
        .update(zapFunil)
        .set({ fase: l.fase, faseDesde: l.faseDesde, nome: l.nome, telefone: l.telefone, responsavelUserId: l.responsavelUserId, atualizadoEm: agora, atualizadoPor: ator.id })
        .where(and(eq(zapFunil.id, l.id as number), dono))
        .returning({ id: zapFunil.id });
      return { l, ok: feito.length > 0 };
    }));
    for (const a of atualizacoes) if (!a.ok) { falhou.add(a.l); recusar(a.l, 'o contato mudou de responsável agora há pouco; atualize a lista'); }

    const entradas = plano.historico.filter((h) => !falhou.has(h.linha) && h.linha.id !== null);
    if (entradas.length > 0) {
      // O ato já foi gravado; falha de histórico é registrada (sem dados do contato) e não desfaz o pedido.
      try {
        await db.insert(zapFunilHistorico).values(entradas.map((h) => ({
          funilId: h.linha.id as number, tipo: h.tipo, faseDe: h.faseDe, fasePara: h.fasePara,
          deUserId: h.deUserId, paraUserId: h.paraUserId, obs: h.obs, autorUserId: ator.id, quando: agora,
        })));
      } catch (e) { console.error('[zap-funil] histórico falhou:', (e as Error)?.message); }
    }
    const gravados = plano.inserir.filter((l) => !falhou.has(l)).length + atualizacoes.filter((a) => a.ok).length;
    return { itens: resultados, gravados };
  }),

  /** Passa o contato para outro atendente ativo (só o responsável atual ou staff). Grava no histórico. */
  transferir: protectedProcedure.input(transferirFunilInput).mutation(async ({ ctx, input }) => {
    const ator = { id: ctx.user.id, papel: ctx.user.role };
    const ref = normalizarRef(input);
    const linha = acharLinha(ref, await linhasDosContatos([ref]));
    const erro = validarTransferencia(ator, linha, input.paraUserId);
    if (erro === 'nao_encontrado' || !linha) throw new TRPCError({ code: 'NOT_FOUND', message: MSG_FUNIL_NAO_ENCONTRADO });
    if (erro === 'sem_permissao') throw new TRPCError({ code: 'FORBIDDEN', message: MSG_FUNIL_SEM_PERMISSAO });
    if (erro === 'mesmo_responsavel') throw new TRPCError({ code: 'BAD_REQUEST', message: MSG_FUNIL_MESMO_RESPONSAVEL });
    const [destino] = await db
      .select({ role: users.role, sellerStatus: sellers.status })
      .from(users)
      .leftJoin(sellers, eq(sellers.userId, users.id))
      .where(eq(users.id, input.paraUserId))
      .limit(1);
    if (!destinoAtivo(destino)) throw new TRPCError({ code: 'BAD_REQUEST', message: MSG_FUNIL_DESTINO_INVALIDO });
    const agora = new Date();
    const dono = ehStaffFunil(ator.papel) ? undefined : eq(zapFunil.responsavelUserId, ator.id);
    const feito = await db
      .update(zapFunil)
      .set({ responsavelUserId: input.paraUserId, atualizadoEm: agora, atualizadoPor: ator.id })
      .where(and(eq(zapFunil.id, linha.id as number), isNotNull(zapFunil.fase), dono))
      .returning({ id: zapFunil.id });
    if (feito.length === 0) throw new TRPCError({ code: 'CONFLICT', message: 'O contato mudou agora há pouco; atualize a lista e tente de novo.' });
    try {
      await db.insert(zapFunilHistorico).values({
        funilId: linha.id as number, tipo: 'transferencia', faseDe: linha.fase, fasePara: linha.fase,
        deUserId: linha.responsavelUserId, paraUserId: input.paraUserId, obs: input.obs || null, autorUserId: ator.id, quando: agora,
      });
    } catch (e) { console.error('[zap-funil] histórico de transferência falhou:', (e as Error)?.message); }
    const nomes = await nomesDosUsuarios([input.paraUserId]);
    return { ok: true as const, responsavelUserId: input.paraUserId, responsavelNome: nomes.get(input.paraUserId) ?? null };
  }),

  /**
   * Atendentes que podem receber uma transferência: atendentes ativos e admin/gerente (mínimo: id e nome).
   * (Os endpoints existentes de atendentes são de gestão; este é só o seletor.)
   */
  atendentes: protectedProcedure.query(async () => {
    const rows = await db
      .select({ id: users.id, nome: users.name })
      .from(users)
      .leftJoin(sellers, eq(sellers.userId, users.id))
      .where(or(inArray(users.role, ['admin', 'manager']), eq(sellers.status, 'active')))
      .orderBy(asc(users.name))
      .limit(500);
    return { itens: rows };
  }),

  /** Histórico de um contato, do mais novo ao mais antigo. Mesma visibilidade: atendente só do que é dele; staff de todos. */
  historico: protectedProcedure.input(historicoFunilInput).query(async ({ ctx, input }) => {
    const ator = { id: ctx.user.id, papel: ctx.user.role };
    const ref = normalizarRef(input);
    const linha = acharLinha(ref, await linhasDosContatos([ref]));
    if (!linha || !podeVerLinha(ator, linha)) return { itens: [] };
    const rows = await db
      .select({
        tipo: zapFunilHistorico.tipo, faseDe: zapFunilHistorico.faseDe, fasePara: zapFunilHistorico.fasePara,
        deUserId: zapFunilHistorico.deUserId, paraUserId: zapFunilHistorico.paraUserId, obs: zapFunilHistorico.obs,
        autorUserId: zapFunilHistorico.autorUserId, quando: zapFunilHistorico.quando,
      })
      .from(zapFunilHistorico)
      .where(eq(zapFunilHistorico.funilId, linha.id as number))
      .orderBy(desc(zapFunilHistorico.quando), desc(zapFunilHistorico.id))
      .limit(input.limite ?? LIMITE_HISTORICO_PADRAO);
    const nomes = await nomesDosUsuarios(rows.flatMap((r) => [r.deUserId, r.paraUserId, r.autorUserId]));
    const nome = (id: number | null) => (id != null ? (nomes.get(id) ?? null) : null);
    return {
      itens: rows.map((r) => ({
        tipo: r.tipo as 'fase' | 'transferencia', faseDe: r.faseDe as FaseFunil | null, fasePara: r.fasePara as FaseFunil | null,
        deUserId: r.deUserId, deNome: nome(r.deUserId), paraUserId: r.paraUserId, paraNome: nome(r.paraUserId),
        obs: r.obs, autorUserId: r.autorUserId, autorNome: nome(r.autorUserId), quando: r.quando,
      })),
    };
  }),
});

export type ZapFunilRouter = typeof zapFunilRouter;
