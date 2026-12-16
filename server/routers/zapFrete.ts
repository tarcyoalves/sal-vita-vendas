// Tabela de frete do Vita Zap (contrato CRM <-> extensão). Guardada como JSON em app_settings, chave vitazap.frete.
// obter: qualquer usuário logado (a extensão consulta no máximo 1 vez a cada 30 min). salvar: só admin/gerente.
import { eq } from 'drizzle-orm';
import { router, protectedProcedure, staffProcedure } from '../trpc';
import { db } from '../db';
import { appSettings } from '../db/schema';
import { CHAVE_FRETE, tabelaFreteInput, tabelaFreteSchema, type TabelaFrete } from '../lib/zapFrete';

export async function lerTabelaFrete(): Promise<TabelaFrete | null> {
  const [linha] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, CHAVE_FRETE));
  if (!linha) return null;
  try {
    const r = tabelaFreteSchema.safeParse(JSON.parse(linha.value));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

export const zapFreteRouter = router({
  /** Qualquer usuário logado. null = o admin ainda não cadastrou a tabela. */
  obter: protectedProcedure.query(async () => lerTabelaFrete()),

  /** Admin/gerente: grava a tabela inteira (upsert). Quem e quando salvou o servidor preenche. */
  salvar: staffProcedure.input(tabelaFreteInput).mutation(async ({ ctx, input }) => {
    const tabela: TabelaFrete = { ...input, atualizadoEm: new Date().toISOString(), atualizadoPor: ctx.user.name ?? null };
    const valor = JSON.stringify(tabela);
    await db
      .insert(appSettings)
      .values({ key: CHAVE_FRETE, value: valor, updatedAt: new Date() })
      .onConflictDoUpdate({ target: appSettings.key, set: { value: valor, updatedAt: new Date() } });
    return tabela;
  }),
});
