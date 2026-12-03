// Implementação SQL do ArmazemBackup (ver zapBackup.ts). Só mexe em zap_backups, zap_backup_partes e zap_backup_limite.
// O conteúdo (bytea) trafega em base64 via encode/decode do Postgres; nunca é lido pelo Drizzle nem escrito em log.
import { and, desc, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { db } from '../db';
import { sellers, users, zapBackups } from '../db/schema';
import type { ArmazemBackup, MetaBackup } from './zapBackup';

function linhas(r: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(r)) return r as Array<Record<string, unknown>>;
  const rows = (r as { rows?: unknown })?.rows;
  return Array.isArray(rows) ? (rows as Array<Record<string, unknown>>) : [];
}
// Postgres quebra o base64 a cada 76 caracteres; o contrato da extensão é base64 contínuo.
const B64 = (col: ReturnType<typeof sql>) => sql`translate(encode(${col}, 'base64'), E'\n', '')`;

const colunasMeta = {
  id: zapBackups.id, userId: zapBackups.userId, criadoEm: zapBackups.criadoEm, tamanhoBytes: zapBackups.tamanhoBytes,
  tamanhoOriginal: zapBackups.tamanhoOriginal, versaoExtensao: zapBackups.versaoExtensao, formato: zapBackups.formato,
  sha256: zapBackups.sha256, origem: zapBackups.origem,
};

export const armazemBackupSql: ArmazemBackup = {
  async limparPartesOrfas(horas) {
    await Promise.all([
      db.execute(sql`DELETE FROM zap_backup_partes WHERE criado_em < now() - make_interval(hours => ${horas})`),
      db.execute(sql`DELETE FROM zap_backup_limite WHERE dia < to_char(now() - interval '7 days', 'YYYY-MM-DD')`),
    ]);
  },

  async registrarEnvio(userId, dia, max) {
    const r = await db.execute(sql`
      INSERT INTO zap_backup_limite (user_id, dia, envios) VALUES (${userId}, ${dia}, 1)
      ON CONFLICT (user_id, dia) DO UPDATE SET envios = zap_backup_limite.envios + 1
        WHERE zap_backup_limite.envios < ${max}
      RETURNING envios`);
    return linhas(r).length > 0;
  },

  async acharPorSha(userId, sha) {
    const r = await db.select({ id: zapBackups.id }).from(zapBackups)
      .where(and(eq(zapBackups.userId, userId), eq(zapBackups.sha256, sha))).limit(1);
    return r[0]?.id ?? null;
  },

  async tocar(id, agora) {
    await db.update(zapBackups).set({ criadoEm: agora }).where(eq(zapBackups.id, id));
  },

  async guardarParte(p) {
    await db.execute(sql`
      INSERT INTO zap_backup_partes (upload_id, parte, user_id, total_partes, dados)
      VALUES (${p.uploadId}, ${p.parte}, ${p.userId}, ${p.totalPartes}, decode(${p.base64}, 'base64'))
      ON CONFLICT (upload_id, parte) DO UPDATE SET dados = EXCLUDED.dados, total_partes = EXCLUDED.total_partes, criado_em = now()
        WHERE zap_backup_partes.user_id = EXCLUDED.user_id`);
  },

  async partesRecebidas(uploadId, userId) {
    const r = await db.execute(sql`SELECT parte FROM zap_backup_partes WHERE upload_id = ${uploadId} AND user_id = ${userId}`);
    return linhas(r).map((l) => Number(l.parte));
  },

  async lerPartes(uploadId, userId) {
    const r = await db.execute(sql`
      SELECT parte, ${B64(sql`dados`)} AS b64 FROM zap_backup_partes
      WHERE upload_id = ${uploadId} AND user_id = ${userId} ORDER BY parte`);
    return linhas(r).map((l) => ({ parte: Number(l.parte), base64: String(l.b64) }));
  },

  async apagarPartes(uploadId, userId) {
    await db.execute(sql`DELETE FROM zap_backup_partes WHERE upload_id = ${uploadId} AND user_id = ${userId}`);
  },

  async inserirBackup(m, agora) {
    const r = await db.execute(sql`
      INSERT INTO zap_backups (user_id, criado_em, tamanho_bytes, tamanho_original, versao_extensao, formato, sha256, origem, dados)
      VALUES (${m.userId}, (${agora.toISOString()}::timestamptz AT TIME ZONE 'UTC'), ${m.tamanhoBytes}, ${m.tamanhoOriginal}, ${m.versaoExtensao},
              ${m.formato}, ${m.sha256}, ${m.origem}, decode(${m.base64}, 'base64'))
      RETURNING id`);
    return Number(linhas(r)[0]?.id);
  },

  async listarMetas() {
    return (await db.select(colunasMeta).from(zapBackups).orderBy(desc(zapBackups.criadoEm), desc(zapBackups.id))) as MetaBackup[];
  },

  async lerMeta(id) {
    const r = await db.select(colunasMeta).from(zapBackups).where(eq(zapBackups.id, id)).limit(1);
    return (r[0] as MetaBackup | undefined) ?? null;
  },

  async apagarBackups(ids) {
    if (ids.length === 0) return;
    // Cinto e suspensório: mesmo que a lista venha errada, a cópia mais recente de cada usuário não sai.
    await db.execute(sql`
      DELETE FROM zap_backups
      WHERE id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})
        AND id NOT IN (SELECT DISTINCT ON (user_id) id FROM zap_backups ORDER BY user_id, criado_em DESC, id DESC)`);
  },

  async lerFatia(id, offsetBytes, bytes) {
    const r = await db.execute(sql`
      SELECT ${B64(sql`substring(dados from ${offsetBytes + 1} for ${bytes})`)} AS b64 FROM zap_backups WHERE id = ${id}`);
    const l = linhas(r)[0];
    return l ? { base64: String(l.b64) } : null;
  },

  async usuariosParaResumo() {
    const r = await db.select({ userId: users.id, nome: users.name, email: users.email }).from(users)
      .leftJoin(sellers, eq(sellers.userId, users.id))
      .where(or(
        and(eq(users.role, 'user'), or(isNull(sellers.status), ne(sellers.status, 'inactive'))),
        inArray(users.id, db.select({ id: zapBackups.userId }).from(zapBackups)),
      ));
    const vistos = new Set<number>();
    return r.filter((u) => (vistos.has(u.userId) ? false : (vistos.add(u.userId), true)));
  },
};
