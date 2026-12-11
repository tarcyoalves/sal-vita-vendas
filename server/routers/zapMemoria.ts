// Memória Comercial Permanente do Vita Zap (Fase 3).
// LGPD: armazena apenas metadados temporais, chaves canônicas e auditoria objetiva. NUNCA armazena corpo de mensagem.
// Sem polling: chamada sob demanda ao enriquecer lista, sincronizar lote, importar exportação .txt ou abrir resumo da carteira.

import { and, desc, eq, inArray, or, sql, type SQL } from 'drizzle-orm';
import { TRPCError } from '@trpc/server';
import { router, protectedProcedure } from '../trpc';
import { db } from '../db';
import {
  fatOrders,
  memoriaComercial,
  memoriaComercialAuditoria,
  memoriaComercialEventos,
  tasks,
  users,
  zapContatosEnviados,
  zapFunil,
  zapOptOuts,
} from '../db/schema';
import { phoneVariants } from '../lib/whatsappLead';
import { ehStaffFunil } from '../lib/zapFunil';
import { meusLeadsFilter } from './tasks';
import {
  classificarReativacao30d,
  consolidarFontesContato,
  gerarAuditoriaMudancas,
  LIMITE_RESUMO_CARTEIRA,
  maxData,
  mesclarMemoriaMonotonica,
  normalizarChaveMemoria,
  parsearExportacaoWhatsappTxt,
  resumirMemoriaCarteira,
  truncarResumoObjetivo,
  enriquecerContatosInput,
  importarMetadadosExportacaoInput,
  resumoCarteiraInput,
  sincronizarLoteInput,
  type FonteEnvioMemoria,
  type FonteFunilMemoria,
  type FonteOptOutMemoria,
  type FonteOrderMemoria,
  type FonteTaskMemoria,
  type MemoriaComercialEstado,
  type NivelHistorico,
  type OrigemMemoria,
} from '../lib/zapMemoria';

const dedup = <T>(xs: T[]): T[] => [...new Set(xs)];
const soDigitosSql = (col: unknown) => sql`regexp_replace(coalesce(${col}, ''), '[^0-9]', '', 'g')`;

export const MSG_MEMORIA_SEM_PERMISSAO = 'Só um gestor pode consultar a memória comercial de outro atendente.';

function resolverAlvoUserId(ator: { id: number; papel: string }, userIdSolicitado?: number): number {
  if (userIdSolicitado === undefined || userIdSolicitado === ator.id) return ator.id;
  if (!ehStaffFunil(ator.papel)) {
    throw new TRPCError({ code: 'FORBIDDEN', message: MSG_MEMORIA_SEM_PERMISSAO });
  }
  return userIdSolicitado;
}

type LinhaMemoriaBanco = typeof memoriaComercial.$inferSelect;

function paraEstadoMemoria(r: LinhaMemoriaBanco): MemoriaComercialEstado {
  return {
    chaveCanonica: r.chaveCanonica,
    telefoneE164: r.telefoneE164,
    nomeExibicao: r.nomeExibicao,
    nomeNormalizado: r.nomeNormalizado,
    taskId: r.taskId,
    atendenteResponsavelId: r.atendenteResponsavelId,
    ultimaInteracaoEm: r.ultimaInteracaoEm,
    ultimaEnviadaEm: r.ultimaEnviadaEm,
    ultimaRecebidaEm: r.ultimaRecebidaEm,
    ultimaCampanhaEm: r.ultimaCampanhaEm,
    ultimaCompraEm: r.ultimaCompraEm,
    proximoAgendamentoEm: r.proximoAgendamentoEm,
    optOutGlobal: r.optOutGlobal,
    nivelHistorico: r.nivelHistorico as NivelHistorico,
    origemPrincipal: r.origemPrincipal as OrigemMemoria,
    confiabilidade: r.confiabilidade,
    retencaoAte: r.retencaoAte ?? new Date(),
  };
}

async function carregarMemoriasPorChaves(
  userId: number,
  chaves: string[],
  telefones: string[],
): Promise<LinhaMemoriaBanco[]> {
  if (chaves.length === 0 && telefones.length === 0) return [];
  const conds: SQL[] = [];
  if (chaves.length > 0) conds.push(inArray(memoriaComercial.chaveCanonica, chaves));
  if (telefones.length > 0) conds.push(inArray(memoriaComercial.telefoneE164, telefones));
  return db
    .select()
    .from(memoriaComercial)
    .where(and(eq(memoriaComercial.userId, userId), or(...conds)))
    .limit(chaves.length * 3 + 50);
}

async function gravarAuditoriaESeguranca(
  auditorias: Array<typeof memoriaComercialAuditoria.$inferInsert>,
  eventos: Array<typeof memoriaComercialEventos.$inferInsert>,
): Promise<void> {
  if (eventos.length > 0) {
    try {
      await db.insert(memoriaComercialEventos).values(eventos);
    } catch (err) {
      console.error('[zap-memoria] gravação de eventos falhou:', (err as Error)?.message);
    }
  }
  if (auditorias.length > 0) {
    try {
      await db.insert(memoriaComercialAuditoria).values(auditorias);
    } catch (err) {
      console.error('[zap-memoria] gravação de auditoria falhou:', (err as Error)?.message);
    }
  }
}

export const zapMemoriaRouter = router({
  /**
   * Enriquece um lote de contatos (até 200) consolidando memória comercial + CRM (tasks, fat_orders,
   * zap_funil, zap_contatos_enviados, zap_opt_outs) e classificando cada contato nas 7 categorias de Reativação 30d+.
   */
  enriquecerContatos: protectedProcedure.input(enriquecerContatosInput).query(async ({ ctx, input }) => {
    const agora = new Date();
    const alvoUserId = resolverAlvoUserId({ id: ctx.user.id, papel: ctx.user.role }, input.userId);
    const identidades = input.contatos.map((c) => normalizarChaveMemoria(c));

    const chaves = dedup(identidades.flatMap((id) => (id ? [id.chaveCanonica] : [])));
    const telefones = dedup(identidades.flatMap((id) => (id?.telefoneE164 ? [id.telefoneE164] : [])));
    const hashes = dedup(identidades.flatMap((id) => (id?.nomeHash ? [id.nomeHash] : [])));
    const taskIdsSolicitados = dedup(input.contatos.flatMap((c) => (c.taskId != null ? [c.taskId] : [])));
    const variantesTel = dedup(telefones.flatMap((t) => phoneVariants(t)));

    let alvoUserName = ctx.user.name ?? '';
    if (alvoUserId !== ctx.user.id) {
      const [u] = await db.select({ name: users.name }).from(users).where(eq(users.id, alvoUserId)).limit(1);
      alvoUserName = u?.name ?? '';
    }

    const condContatos: SQL[] = [];
    if (telefones.length > 0) condContatos.push(inArray(zapFunil.telefone, telefones));
    if (hashes.length > 0) condContatos.push(inArray(zapFunil.nomeHash, hashes));

    const condEnvios: SQL[] = [];
    if (telefones.length > 0) condEnvios.push(inArray(zapContatosEnviados.telefone, telefones));
    if (hashes.length > 0) condEnvios.push(inArray(zapContatosEnviados.nomeHash, hashes));

    const condOptOut: SQL[] = [];
    if (telefones.length > 0) condOptOut.push(inArray(zapOptOuts.telefone, telefones));
    if (hashes.length > 0) condOptOut.push(inArray(zapOptOuts.nomeHash, hashes));

    const condTasks: SQL[] = [];
    if (taskIdsSolicitados.length > 0) condTasks.push(inArray(tasks.id, taskIdsSolicitados));
    if (variantesTel.length > 0) {
      condTasks.push(sql`${soDigitosSql(tasks.phone)} IN (${sql.join(variantesTel.map((v) => sql`${v}`), sql`, `)})`);
    }

    const [memoriasRows, funisRows, enviosRows, optOutsRows, tasksRows] = await Promise.all([
      carregarMemoriasPorChaves(alvoUserId, chaves, telefones),
      condContatos.length > 0
        ? db
            .select({
              id: zapFunil.id,
              telefone: zapFunil.telefone,
              nomeHash: zapFunil.nomeHash,
              nome: zapFunil.nome,
              responsavelUserId: zapFunil.responsavelUserId,
              ultimaConversaEm: zapFunil.ultimaConversaEm,
              taskId: zapFunil.taskId,
            })
            .from(zapFunil)
            .where(or(...condContatos))
            .limit(chaves.length * 3 + 50)
        : Promise.resolve([] as FonteFunilMemoria[]),
      condEnvios.length > 0
        ? db
            .select({
              telefone: zapContatosEnviados.telefone,
              nomeHash: zapContatosEnviados.nomeHash,
              userId: zapContatosEnviados.userId,
              tipo: zapContatosEnviados.tipo,
              enviadoEm: zapContatosEnviados.enviadoEm,
            })
            .from(zapContatosEnviados)
            .where(or(...condEnvios))
            .limit(chaves.length * 5 + 100)
        : Promise.resolve([] as FonteEnvioMemoria[]),
      condOptOut.length > 0
        ? db
            .select({
              telefone: zapOptOuts.telefone,
              nomeHash: zapOptOuts.nomeHash,
              criadoEm: zapOptOuts.criadoEm,
            })
            .from(zapOptOuts)
            .where(or(...condOptOut))
            .limit(chaves.length * 2 + 50)
        : Promise.resolve([] as FonteOptOutMemoria[]),
      condTasks.length > 0
        ? db
            .select({
              id: tasks.id,
              title: tasks.title,
              phone: tasks.phone,
              notes: tasks.notes,
              cnpj: tasks.cnpj,
              userId: tasks.userId,
              lastContactedAt: tasks.lastContactedAt,
              reminderDate: tasks.reminderDate,
              reminderEnabled: tasks.reminderEnabled,
              status: tasks.status,
            })
            .from(tasks)
            .where(
              ehStaffFunil(ctx.user.role)
                ? or(...condTasks)
                : and(await meusLeadsFilter(alvoUserId, alvoUserName), or(...condTasks)),
            )
            .orderBy(desc(tasks.id))
            .limit(chaves.length * 4 + 100)
        : Promise.resolve([] as FonteTaskMemoria[]),
    ]);

    const funilTaskIds = dedup(funisRows.flatMap((f) => (f.taskId != null ? [f.taskId] : [])));
    const todosTaskIds = dedup([...taskIdsSolicitados, ...tasksRows.map((t) => t.id), ...funilTaskIds]);
    const cnpjs = dedup(
      tasksRows
        .map((t) => (t.cnpj ?? '').replace(/\D/g, ''))
        .filter((c) => c.length === 14),
    );

    const condPedidos: SQL[] = [];
    if (todosTaskIds.length > 0) condPedidos.push(inArray(fatOrders.taskId, todosTaskIds));
    if (cnpjs.length > 0) {
      condPedidos.push(sql`${soDigitosSql(fatOrders.cnpj)} IN (${sql.join(cnpjs.map((c) => sql`${c}`), sql`, `)})`);
    }

    const ordersRows: FonteOrderMemoria[] =
      condPedidos.length > 0
        ? await db
            .select({
              taskId: fatOrders.taskId,
              cnpj: fatOrders.cnpj,
              status: fatOrders.status,
              faturadoEm: fatOrders.faturadoEm,
              criadoEm: fatOrders.criadoEm,
            })
            .from(fatOrders)
            .where(or(...condPedidos))
            .orderBy(desc(fatOrders.id))
            .limit(todosTaskIds.length * 10 + 200)
        : [];

    const memoriaPorChave = new Map(memoriasRows.map((m) => [m.chaveCanonica, paraEstadoMemoria(m)]));
    const memoriaPorTel = new Map(
      memoriasRows.filter((m) => m.telefoneE164).map((m) => [m.telefoneE164 as string, paraEstadoMemoria(m)]),
    );

    const itens = input.contatos.map((contato, i) => {
      const id = identidades[i];
      if (!id) return null;
      const atual =
        memoriaPorChave.get(id.chaveCanonica) ?? (id.telefoneE164 ? memoriaPorTel.get(id.telefoneE164) : undefined) ?? null;
      const consolidado = consolidarFontesContato({
        contato,
        currentUserId: alvoUserId,
        memoriaAtual: atual,
        tasks: tasksRows,
        fatOrders: ordersRows,
        zapFunil: funisRows,
        zapContatosEnviados: enviosRows,
        zapOptOuts: optOutsRows,
        agora,
      });
      if (!consolidado) return null;
      return { i, ...consolidado };
    });

    return {
      itens: itens.filter((x): x is NonNullable<typeof x> => x !== null),
      consultadoEm: agora,
    };
  }),

  /**
   * Sincroniza metadados de contatos em lote (até 200).
   * Mesclagem estritamente monotônica: datas conhecidas nunca regridem. Registra eventos e auditoria sem corpo de mensagem.
   */
  sincronizarLote: protectedProcedure.input(sincronizarLoteInput).mutation(async ({ ctx, input }) => {
    const agora = new Date();
    const identidades = input.itens.map((it) => normalizarChaveMemoria(it));
    const chaves = dedup(identidades.flatMap((id) => (id ? [id.chaveCanonica] : [])));
    const telefones = dedup(identidades.flatMap((id) => (id?.telefoneE164 ? [id.telefoneE164] : [])));

    const existentesRows = await carregarMemoriasPorChaves(ctx.user.id, chaves, telefones);
    const porChave = new Map<string, LinhaMemoriaBanco>(existentesRows.map((r) => [r.chaveCanonica, r]));
    const estadoAtualPorChave = new Map<string, MemoriaComercialEstado>();
    for (const r of existentesRows) estadoAtualPorChave.set(r.chaveCanonica, paraEstadoMemoria(r));

    const valoresParaGravar = new Map<string, MemoriaComercialEstado>();
    const eventosPendentes: Array<{
      chaveCanonica: string;
      tipoEvento: string;
      origem: string;
      ocorreuEm: Date;
      resumoObjetivo: string | null;
    }> = [];
    let ignorados = 0;

    input.itens.forEach((item, idx) => {
      const id = identidades[idx];
      if (!id) {
        ignorados += 1;
        return;
      }
      const base = valoresParaGravar.get(id.chaveCanonica) ?? estadoAtualPorChave.get(id.chaveCanonica) ?? null;
      const mesclado = mesclarMemoriaMonotonica(
        base,
        {
          chaveCanonica: id.chaveCanonica,
          telefoneE164: id.telefoneE164,
          nomeExibicao: id.nomeExibicao,
          nomeNormalizado: id.nomeNormalizado,
          taskId: item.taskId,
          atendenteResponsavelId: item.atendenteResponsavelId,
          ultimaInteracaoEm: item.ultimaInteracaoEm,
          ultimaEnviadaEm: item.ultimaEnviadaEm,
          ultimaRecebidaEm: item.ultimaRecebidaEm,
          ultimaCampanhaEm: item.ultimaCampanhaEm,
          ultimaCompraEm: item.ultimaCompraEm,
          proximoAgendamentoEm: item.proximoAgendamentoEm,
          optOutGlobal: item.optOutGlobal,
          nivelHistorico: item.nivelHistorico,
          origemPrincipal: item.origemPrincipal,
          confiabilidade: item.confiabilidade,
        },
        agora,
      );
      valoresParaGravar.set(id.chaveCanonica, mesclado);

      if (item.evento) {
        eventosPendentes.push({
          chaveCanonica: id.chaveCanonica,
          tipoEvento: item.evento.tipoEvento,
          origem: item.origemPrincipal ?? mesclado.origemPrincipal,
          ocorreuEm: item.evento.ocorreuEm,
          resumoObjetivo: truncarResumoObjetivo(item.evento.resumoObjetivo),
        });
      }
    });

    const registros = [...valoresParaGravar.values()];
    if (registros.length === 0) {
      return { ok: true as const, recebidos: input.itens.length, gravados: 0, ignorados, itens: [] };
    }

    const gravadosRows = await db
      .insert(memoriaComercial)
      .values(
        registros.map((r) => ({
          userId: ctx.user.id,
          chaveCanonica: r.chaveCanonica,
          telefoneE164: r.telefoneE164,
          nomeExibicao: r.nomeExibicao,
          nomeNormalizado: r.nomeNormalizado,
          taskId: r.taskId,
          atendenteResponsavelId: r.atendenteResponsavelId,
          ultimaInteracaoEm: r.ultimaInteracaoEm,
          ultimaEnviadaEm: r.ultimaEnviadaEm,
          ultimaRecebidaEm: r.ultimaRecebidaEm,
          ultimaCampanhaEm: r.ultimaCampanhaEm,
          ultimaCompraEm: r.ultimaCompraEm,
          proximoAgendamentoEm: r.proximoAgendamentoEm,
          optOutGlobal: r.optOutGlobal,
          nivelHistorico: r.nivelHistorico,
          origemPrincipal: r.origemPrincipal,
          confiabilidade: r.confiabilidade,
          sincronizadoEm: agora,
          retencaoAte: r.retencaoAte,
          atualizadoEm: agora,
        })),
      )
      .onConflictDoUpdate({
        target: [memoriaComercial.userId, memoriaComercial.chaveCanonica],
        set: {
          telefoneE164: sql`COALESCE(${memoriaComercial.telefoneE164}, EXCLUDED.telefone_e164)`,
          nomeExibicao: sql`COALESCE(EXCLUDED.nome_exibicao, ${memoriaComercial.nomeExibicao})`,
          nomeNormalizado: sql`COALESCE(EXCLUDED.nome_normalizado, ${memoriaComercial.nomeNormalizado})`,
          taskId: sql`COALESCE(EXCLUDED.task_id, ${memoriaComercial.taskId})`,
          atendenteResponsavelId: sql`COALESCE(EXCLUDED.atendente_responsavel_id, ${memoriaComercial.atendenteResponsavelId})`,
          ultimaInteracaoEm: sql`GREATEST(${memoriaComercial.ultimaInteracaoEm}, EXCLUDED.ultima_interacao_em)`,
          ultimaEnviadaEm: sql`GREATEST(${memoriaComercial.ultimaEnviadaEm}, EXCLUDED.ultima_enviada_em)`,
          ultimaRecebidaEm: sql`GREATEST(${memoriaComercial.ultimaRecebidaEm}, EXCLUDED.ultima_recebida_em)`,
          ultimaCampanhaEm: sql`GREATEST(${memoriaComercial.ultimaCampanhaEm}, EXCLUDED.ultima_campanha_em)`,
          ultimaCompraEm: sql`GREATEST(${memoriaComercial.ultimaCompraEm}, EXCLUDED.ultima_compra_em)`,
          proximoAgendamentoEm: sql`EXCLUDED.proximo_agendamento_em`,
          optOutGlobal: sql`(${memoriaComercial.optOutGlobal} OR EXCLUDED.opt_out_global)`,
          nivelHistorico: sql`EXCLUDED.nivel_historico`,
          origemPrincipal: sql`EXCLUDED.origem_principal`,
          confiabilidade: sql`GREATEST(${memoriaComercial.confiabilidade}, EXCLUDED.confiabilidade)`,
          sincronizadoEm: agora,
          retencaoAte: sql`GREATEST(${memoriaComercial.retencaoAte}, EXCLUDED.retencao_ate)`,
          atualizadoEm: agora,
        },
      })
      .returning({ id: memoriaComercial.id, chaveCanonica: memoriaComercial.chaveCanonica });

    const idPorChave = new Map(gravadosRows.map((g) => [g.chaveCanonica, g.id]));
    const auditorias: Array<typeof memoriaComercialAuditoria.$inferInsert> = [];
    for (const r of registros) {
      const memoriaId = idPorChave.get(r.chaveCanonica) ?? porChave.get(r.chaveCanonica)?.id;
      if (!memoriaId) continue;
      const antes = estadoAtualPorChave.get(r.chaveCanonica) ?? null;
      const mudancas = gerarAuditoriaMudancas(antes, r, r.origemPrincipal, ctx.user.id);
      for (const m of mudancas) auditorias.push({ memoriaId, ...m, alteradoEm: agora });
    }

    const eventos: Array<typeof memoriaComercialEventos.$inferInsert> = [];
    for (const ev of eventosPendentes) {
      const memoriaId = idPorChave.get(ev.chaveCanonica) ?? porChave.get(ev.chaveCanonica)?.id;
      if (!memoriaId) continue;
      eventos.push({
        memoriaId,
        tipoEvento: ev.tipoEvento,
        atendenteId: ctx.user.id,
        origem: ev.origem,
        ocorreuEm: ev.ocorreuEm,
        resumoObjetivo: ev.resumoObjetivo,
        criadoEm: agora,
      });
    }

    await gravarAuditoriaESeguranca(auditorias, eventos);

    return {
      ok: true as const,
      recebidos: input.itens.length,
      gravados: registros.length,
      ignorados,
      itens: registros.map((r) => ({
        ...r,
        classificacao: classificarReativacao30d(
          {
            optOutGlobal: r.optOutGlobal,
            proximoAgendamentoEm: r.proximoAgendamentoEm,
            ultimaEnviadaEm: r.ultimaEnviadaEm,
            ultimaRecebidaEm: r.ultimaRecebidaEm,
            ultimaInteracaoEm: r.ultimaInteracaoEm,
            ultimaCampanhaEm: r.ultimaCampanhaEm,
            ultimaCompraEm: r.ultimaCompraEm,
            nivelHistorico: r.nivelHistorico,
          },
          agora,
        ),
      })),
    };
  }),

  /**
   * Importa metadados de um arquivo .txt exportado do WhatsApp (LGPD: o conteúdo das mensagens é descartado no parser).
   * Atualiza os contatos não-próprios com nível 'confirmado' e registra evento objetivo 'exportacao_whatsapp'.
   */
  importarMetadadosExportacao: protectedProcedure
    .input(importarMetadadosExportacaoInput)
    .mutation(async ({ ctx, input }) => {
      const agora = new Date();
      const parsed = parsearExportacaoWhatsappTxt(input.conteudoTxt, {
        nomeProprio: input.nomeProprio ?? ctx.user.name,
        telefoneProprio: input.telefoneProprio,
        agora,
      });

      const externos = parsed.participantes.filter((p) => !p.ehProprio);
      const alvoExplicito =
        input.contatoNome || input.contatoTelefone
          ? normalizarChaveMemoria({ nome: input.contatoNome, telefone: input.contatoTelefone })
          : null;

      // Se houver contato-alvo explícito e exatamente 1 participante externo (chat 1:1), consolidamos no contato-alvo
      // para preservar telefone/chave canônica mesmo quando a exportação só exibe o nome salvo.
      const candidatos =
        alvoExplicito && externos.length <= 1
          ? [
              {
                chaveCanonica: alvoExplicito.chaveCanonica,
                telefoneE164: alvoExplicito.telefoneE164 ?? externos[0]?.telefoneE164 ?? null,
                nomeExibicao: alvoExplicito.nomeExibicao ?? externos[0]?.nomeExibicao ?? null,
                nomeNormalizado: alvoExplicito.nomeNormalizado ?? externos[0]?.nomeNormalizado ?? null,
                ultimaInteracaoEm: parsed.ultimaInteracaoEm,
                ultimaEnviadaEm: parsed.ultimaEnviadaEm,
                ultimaRecebidaEm: externos[0]?.ultimaInteracaoEm ?? parsed.ultimaRecebidaEm,
                totalEventos: parsed.totalMensagens,
              },
            ]
          : externos.slice(0, 200).map((p) => ({
              chaveCanonica: p.chaveCanonica,
              telefoneE164: p.telefoneE164,
              nomeExibicao: p.nomeExibicao,
              nomeNormalizado: p.nomeNormalizado,
              ultimaInteracaoEm: maxData(p.ultimaInteracaoEm, parsed.ultimaEnviadaEm),
              ultimaEnviadaEm: parsed.ultimaEnviadaEm,
              ultimaRecebidaEm: p.ultimaInteracaoEm,
              totalEventos: p.totalEventos,
            }));

      if (candidatos.length === 0) {
        return {
          ok: true as const,
          lgpdMinimizado: true as const,
          totalMensagensLidas: parsed.totalMensagens,
          participantesEncontrados: 0,
          gravados: 0,
        };
      }

      const chaves = dedup(candidatos.map((c) => c.chaveCanonica));
      const telefones = dedup(candidatos.flatMap((c) => (c.telefoneE164 ? [c.telefoneE164] : [])));
      const existentesRows = await carregarMemoriasPorChaves(ctx.user.id, chaves, telefones);
      const estadoAtual = new Map(existentesRows.map((r) => [r.chaveCanonica, paraEstadoMemoria(r)]));

      const mesclados = candidatos.map((c) =>
        mesclarMemoriaMonotonica(
          estadoAtual.get(c.chaveCanonica) ?? null,
          {
            chaveCanonica: c.chaveCanonica,
            telefoneE164: c.telefoneE164,
            nomeExibicao: c.nomeExibicao,
            nomeNormalizado: c.nomeNormalizado,
            ultimaInteracaoEm: c.ultimaInteracaoEm,
            ultimaEnviadaEm: c.ultimaEnviadaEm,
            ultimaRecebidaEm: c.ultimaRecebidaEm,
            nivelHistorico: 'confirmado',
            origemPrincipal: 'whatsapp_export',
            confiabilidade: 95,
          },
          agora,
        ),
      );

      const gravadosRows = await db
        .insert(memoriaComercial)
        .values(
          mesclados.map((r) => ({
            userId: ctx.user.id,
            chaveCanonica: r.chaveCanonica,
            telefoneE164: r.telefoneE164,
            nomeExibicao: r.nomeExibicao,
            nomeNormalizado: r.nomeNormalizado,
            taskId: r.taskId,
            atendenteResponsavelId: r.atendenteResponsavelId,
            ultimaInteracaoEm: r.ultimaInteracaoEm,
            ultimaEnviadaEm: r.ultimaEnviadaEm,
            ultimaRecebidaEm: r.ultimaRecebidaEm,
            ultimaCampanhaEm: r.ultimaCampanhaEm,
            ultimaCompraEm: r.ultimaCompraEm,
            proximoAgendamentoEm: r.proximoAgendamentoEm,
            optOutGlobal: r.optOutGlobal,
            nivelHistorico: r.nivelHistorico,
            origemPrincipal: r.origemPrincipal,
            confiabilidade: r.confiabilidade,
            sincronizadoEm: agora,
            retencaoAte: r.retencaoAte,
            atualizadoEm: agora,
          })),
        )
        .onConflictDoUpdate({
          target: [memoriaComercial.userId, memoriaComercial.chaveCanonica],
          set: {
            telefoneE164: sql`COALESCE(${memoriaComercial.telefoneE164}, EXCLUDED.telefone_e164)`,
            nomeExibicao: sql`COALESCE(EXCLUDED.nome_exibicao, ${memoriaComercial.nomeExibicao})`,
            nomeNormalizado: sql`COALESCE(EXCLUDED.nome_normalizado, ${memoriaComercial.nomeNormalizado})`,
            ultimaInteracaoEm: sql`GREATEST(${memoriaComercial.ultimaInteracaoEm}, EXCLUDED.ultima_interacao_em)`,
            ultimaEnviadaEm: sql`GREATEST(${memoriaComercial.ultimaEnviadaEm}, EXCLUDED.ultima_enviada_em)`,
            ultimaRecebidaEm: sql`GREATEST(${memoriaComercial.ultimaRecebidaEm}, EXCLUDED.ultima_recebida_em)`,
            nivelHistorico: 'confirmado',
            origemPrincipal: 'whatsapp_export',
            confiabilidade: sql`GREATEST(${memoriaComercial.confiabilidade}, 95)`,
            sincronizadoEm: agora,
            retencaoAte: sql`GREATEST(${memoriaComercial.retencaoAte}, EXCLUDED.retencao_ate)`,
            atualizadoEm: agora,
          },
        })
        .returning({ id: memoriaComercial.id, chaveCanonica: memoriaComercial.chaveCanonica });

      const idPorChave = new Map(gravadosRows.map((g) => [g.chaveCanonica, g.id]));
      const resumo = truncarResumoObjetivo(
        `Exportacao WhatsApp: ${parsed.totalMensagens} eventos (${parsed.primeiraInteracaoEm?.toISOString().slice(0, 10) ?? '-'} a ${parsed.ultimaInteracaoEm?.toISOString().slice(0, 10) ?? '-'})`,
      );
      const auditorias: Array<typeof memoriaComercialAuditoria.$inferInsert> = [];
      const eventos: Array<typeof memoriaComercialEventos.$inferInsert> = [];

      for (const r of mesclados) {
        const memoriaId = idPorChave.get(r.chaveCanonica);
        if (!memoriaId) continue;
        const antes = estadoAtual.get(r.chaveCanonica) ?? null;
        for (const m of gerarAuditoriaMudancas(antes, r, 'whatsapp_export', ctx.user.id)) {
          auditorias.push({ memoriaId, ...m, alteradoEm: agora });
        }
        eventos.push({
          memoriaId,
          tipoEvento: 'exportacao_whatsapp',
          atendenteId: ctx.user.id,
          origem: 'whatsapp_export',
          ocorreuEm: r.ultimaInteracaoEm ?? agora,
          resumoObjetivo: resumo,
          criadoEm: agora,
        });
      }

      await gravarAuditoriaESeguranca(auditorias, eventos);

      return {
        ok: true as const,
        lgpdMinimizado: true as const,
        totalMensagensLidas: parsed.totalMensagens,
        participantesEncontrados: externos.length,
        gravados: mesclados.length,
      };
    }),

  /**
   * Resumo gerencial da memória comercial da carteira (7 categorias Reativação 30d+ e nível de histórico).
   * Atendente vê apenas os seus contatos; staff (admin/manager) pode consultar qualquer atendente ou a carteira inteira.
   */
  resumoCarteira: protectedProcedure.input(resumoCarteiraInput).query(async ({ ctx, input }) => {
    const agora = new Date();
    const staff = ehStaffFunil(ctx.user.role);
    if (input?.userId !== undefined && input.userId !== ctx.user.id && !staff) {
      throw new TRPCError({ code: 'FORBIDDEN', message: MSG_MEMORIA_SEM_PERMISSAO });
    }
    const filtroUser = staff ? (input?.userId !== undefined ? eq(memoriaComercial.userId, input.userId) : undefined) : eq(memoriaComercial.userId, ctx.user.id);

    const rows = await db
      .select({
        optOutGlobal: memoriaComercial.optOutGlobal,
        proximoAgendamentoEm: memoriaComercial.proximoAgendamentoEm,
        ultimaEnviadaEm: memoriaComercial.ultimaEnviadaEm,
        ultimaRecebidaEm: memoriaComercial.ultimaRecebidaEm,
        ultimaInteracaoEm: memoriaComercial.ultimaInteracaoEm,
        ultimaCampanhaEm: memoriaComercial.ultimaCampanhaEm,
        ultimaCompraEm: memoriaComercial.ultimaCompraEm,
        nivelHistorico: memoriaComercial.nivelHistorico,
      })
      .from(memoriaComercial)
      .where(filtroUser)
      .limit(LIMITE_RESUMO_CARTEIRA + 1);

    const truncado = rows.length > LIMITE_RESUMO_CARTEIRA;
    const resumo = resumirMemoriaCarteira(
      rows.slice(0, LIMITE_RESUMO_CARTEIRA).map((r) => ({
        ...r,
        nivelHistorico: r.nivelHistorico as NivelHistorico,
      })),
      agora,
    );

    return {
      ...resumo,
      truncado,
      consultadoEm: agora,
    };
  }),
});

export type ZapMemoriaRouter = typeof zapMemoriaRouter;
