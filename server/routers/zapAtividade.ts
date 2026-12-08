// Atividade diária do atendente no Vita Zap (contrato 0786, 08/12/2026): "cada contato feito e agendado conta no painel do dono".
// A extensão manda o TOTAL do dia (não incremento); aqui se grava o MAIOR valor por campo. Sem texto de mensagem. Regras: server/lib/zapAtividade.ts.
import { and, asc, eq, gte, inArray, lte, or, sql } from 'drizzle-orm';
import { router, protectedProcedure, staffProcedure } from '../trpc';
import { db } from '../db';
import { sellers, users, zapAtividadeDiaria } from '../db/schema';
import { montarPainel, painelAtividadeInput, registrarAtividadeInput, validarDias, validarPeriodo } from '../lib/zapAtividade';

export const zapAtividadeRouter = router({
  /** Qualquer usuário logado grava a PRÓPRIA atividade (userId vem da sessão, nunca da entrada). Upsert idempotente com GREATEST por campo. */
  registrar: protectedProcedure.input(registrarAtividadeInput).mutation(async ({ ctx, input }) => {
    const agora = new Date();
    validarDias(input.dias, agora);
    const versao = input.versaoExtensao?.trim() || null;
    await db
      .insert(zapAtividadeDiaria)
      .values(input.dias.map((d) => ({ userId: ctx.user.id, ...d, versaoExtensao: versao, atualizadoEm: agora })))
      .onConflictDoUpdate({
        target: [zapAtividadeDiaria.userId, zapAtividadeDiaria.data],
        set: {
          contatosFeitos: sql`GREATEST(${zapAtividadeDiaria.contatosFeitos}, EXCLUDED.contatos_feitos)`,
          contatosClientes: sql`GREATEST(${zapAtividadeDiaria.contatosClientes}, EXCLUDED.contatos_clientes)`,
          agendamentos: sql`GREATEST(${zapAtividadeDiaria.agendamentos}, EXCLUDED.agendamentos)`,
          leadsCriados: sql`GREATEST(${zapAtividadeDiaria.leadsCriados}, EXCLUDED.leads_criados)`,
          fasesMovidas: sql`GREATEST(${zapAtividadeDiaria.fasesMovidas}, EXCLUDED.fases_movidas)`,
          mensagensEnviadas: sql`GREATEST(${zapAtividadeDiaria.mensagensEnviadas}, EXCLUDED.mensagens_enviadas)`,
          versaoExtensao: sql`COALESCE(EXCLUDED.versao_extensao, ${zapAtividadeDiaria.versaoExtensao})`,
          atualizadoEm: sql`now()`,
        },
      });
    return { ok: true as const, gravados: input.dias.length };
  }),

  /** Admin/gerente: totais por atendente no período, incluindo quem não usou (zeros). Período de no máximo 92 dias. */
  painel: staffProcedure.input(painelAtividadeInput).query(async ({ input }) => {
    validarPeriodo(input.de, input.ate);
    const linhas = await db
      .select({
        userId: zapAtividadeDiaria.userId,
        data: zapAtividadeDiaria.data,
        contatosFeitos: zapAtividadeDiaria.contatosFeitos,
        contatosClientes: zapAtividadeDiaria.contatosClientes,
        agendamentos: zapAtividadeDiaria.agendamentos,
        leadsCriados: zapAtividadeDiaria.leadsCriados,
        fasesMovidas: zapAtividadeDiaria.fasesMovidas,
        mensagensEnviadas: zapAtividadeDiaria.mensagensEnviadas,
        atualizadoEm: zapAtividadeDiaria.atualizadoEm,
      })
      .from(zapAtividadeDiaria)
      .where(and(gte(zapAtividadeDiaria.data, input.de), lte(zapAtividadeDiaria.data, input.ate)))
      .orderBy(asc(zapAtividadeDiaria.data))
      .limit(20_000);
    const comRegistro = [...new Set(linhas.map((l) => l.userId))];
    const ativos = await db
      .select({ userId: users.id, nome: users.name })
      .from(users)
      .leftJoin(sellers, eq(sellers.userId, users.id))
      .where(comRegistro.length > 0 ? or(eq(sellers.status, 'active'), inArray(users.id, comRegistro)) : eq(sellers.status, 'active'))
      .orderBy(asc(users.name))
      .limit(500);
    const pessoas = [...new Map(ativos.map((p) => [p.userId, p])).values()];
    return { porAtendente: montarPainel(pessoas, linhas) };
  }),
});

export type ZapAtividadeRouter = typeof zapAtividadeRouter;
