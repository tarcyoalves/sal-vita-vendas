// Backup automático da extensão Vita Zap no CRM (03/12/2026). A extensão envia o backup compactado (gzip) em partes
// de ≤ 3 MB (base64) 2x/dia; o servidor monta, confere SHA-256 e guarda as 4 últimas cópias por atendente.
// Sem polling nem cron: tudo acontece dentro da requisição de envio. Contrato e regras em server/lib/zapBackup.ts.
import { router, protectedProcedure, staffProcedure } from '../trpc';
import { armazemBackupSql } from '../lib/zapBackupStore';
import { baixarInput, baixarParte, enviarInput, montarResumo, receberParte } from '../lib/zapBackup';

export const zapBackupRouter = router({
  /** Envia UMA parte do backup. A última parte monta, valida e grava; devolve `concluido: true`. */
  enviar: protectedProcedure.input(enviarInput).mutation(({ ctx, input }) =>
    receberParte(armazemBackupSql, ctx.user.id, input)),

  /** Metadados (nunca o conteúdo) dos meus backups, do mais novo para o mais antigo. */
  listarMeus: protectedProcedure.query(async ({ ctx }) => {
    const metas = await armazemBackupSql.listarMetas();
    return metas.filter((m) => m.userId === ctx.user.id);
  }),

  /** Uma parte (≤ ~2,8 MB em base64) do backup `id`. Atendente só o próprio; admin/gerente qualquer um. */
  baixar: protectedProcedure.input(baixarInput).query(({ ctx, input }) =>
    baixarParte(armazemBackupSql, ctx.user, input)),

  /** Situação por atendente + espaço usado. Admin/gerente. */
  resumoEquipe: staffProcedure.query(async () => {
    const [usuarios, metas] = await Promise.all([armazemBackupSql.usuariosParaResumo(), armazemBackupSql.listarMetas()]);
    return montarResumo(usuarios, metas);
  }),
});
