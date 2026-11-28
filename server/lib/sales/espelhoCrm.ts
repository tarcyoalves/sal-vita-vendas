// Cópia diária do CRM no banco da Loja (regras em espelhoCrmPuro.ts).
//
// Único ponto do Sales AI que LÊ o banco do CRM fora da saída de tarefas: no máximo uma vez a cada
// 20 h, no ciclo. O envio (hermes.ts) e o ciclo só leem a cópia, no banco da Loja.
//
// Sem transação (neon-http): cada cópia grava numa geração nova, confere a contagem e só então vira
// a vigente, num UPDATE condicional (contagem certa E geração maior que a atual). Uma cópia que cai no
// meio nunca vira vigente; a anterior continua valendo até vencer (24 h) e aí o envio bloqueia.
import { sql, type SQL } from 'drizzle-orm';
import { ordersDb } from '../../db/ordersDb';
import { db as crmDb } from '../../db';
import {
  ESPELHO_CHAVE, ESPELHO_HISTORICO_DIAS, espelhoValido, lerMetaEspelho, mesclarEspelho, novaGeracao,
  precisaRenovarEspelho, type MetaEspelho,
} from './espelhoCrmPuro';

const PAGINA_CRM = 5000;
const LOTE_GRAVACAO = 500;

const lista = (vals: readonly (string | number)[]): SQL => sql.join(vals.map((v) => sql`${v}`), sql`, `);

export async function lerMetaVigente(): Promise<MetaEspelho | null> {
  const r = await ordersDb.execute<{ value: unknown }>(sql`SELECT value FROM sales_settings WHERE key = ${ESPELHO_CHAVE}`);
  return lerMetaEspelho(r.rows[0]?.value);
}

/** Geração da cópia válida agora, ou null (sem cópia, vencida ou ilegível): quem chama bloqueia. */
export async function geracaoValida(agora: Date = new Date()): Promise<number | null> {
  const meta = await lerMetaVigente();
  return espelhoValido(meta, agora) && meta ? meta.geracao : null;
}

async function lerSuprimidosCrm(): Promise<string[]> {
  const out: string[] = [];
  let apos = '';
  for (;;) {
    const r = await crmDb.execute<{ email: string }>(sql`
      SELECT DISTINCT lower(trim(email)) AS email FROM email_suppressions
      WHERE email IS NOT NULL AND lower(trim(email)) > ${apos}
      ORDER BY 1 LIMIT ${PAGINA_CRM}
    `);
    for (const row of r.rows) out.push(row.email);
    if (r.rows.length < PAGINA_CRM) return out;
    apos = r.rows[r.rows.length - 1].email;
  }
}

async function lerEnviosCrm(desde: Date): Promise<{ email: string; ms: number | null }[]> {
  const out: { email: string; ms: number | null }[] = [];
  const d = desde.toISOString();
  let apos = '';
  for (;;) {
    const r = await crmDb.execute<{ email: string; ms: number | null }>(sql`
      SELECT email, (extract(epoch FROM max(t)) * 1000)::float8 AS ms FROM (
        SELECT lower(trim(email)) AS email, sent_at AS t FROM email_campaign_recipients
          WHERE status = 'sent' AND sent_at >= ${d}::timestamp AND email IS NOT NULL
        UNION ALL
        SELECT lower(trim(en.email)), s.sent_at FROM email_sequence_sends s
          JOIN email_sequence_enrollments en ON en.id = s.enrollment_id
          WHERE s.status = 'sent' AND s.sent_at >= ${d}::timestamp AND en.email IS NOT NULL
      ) u
      WHERE email > ${apos}
      GROUP BY email ORDER BY email LIMIT ${PAGINA_CRM}
    `);
    for (const row of r.rows) out.push({ email: row.email, ms: row.ms === null ? null : Number(row.ms) });
    if (r.rows.length < PAGINA_CRM) return out;
    apos = r.rows[r.rows.length - 1].email;
  }
}

export type ResultadoEspelho =
  | { feito: false; motivo: 'recente'; meta: MetaEspelho }
  | { feito: true; meta: MetaEspelho }
  | { feito: false; motivo: 'outra_copia_venceu' };

/**
 * Renova a cópia se ela tiver mais de 20 h (ou não existir). `forcar` ignora a idade.
 * Erro de leitura no CRM ou de gravação na Loja SOBE (o ciclo registra o aviso); a cópia anterior
 * continua vigente até vencer.
 */
export async function renovarEspelhoCrm(opts: { agora?: Date; por: string; forcar?: boolean }): Promise<ResultadoEspelho> {
  const agora = opts.agora ?? new Date();
  const atual = await lerMetaVigente();
  if (!opts.forcar && atual && !precisaRenovarEspelho(atual, agora)) return { feito: false, motivo: 'recente', meta: atual };

  const desde = new Date(agora.getTime() - ESPELHO_HISTORICO_DIAS * 86_400_000);
  const [suprimidos, envios] = await Promise.all([lerSuprimidosCrm(), lerEnviosCrm(desde)]);
  const linhas = mesclarEspelho(suprimidos, envios);

  const geracao = novaGeracao(agora);
  for (let i = 0; i < linhas.length; i += LOTE_GRAVACAO) {
    const lote = linhas.slice(i, i + LOTE_GRAVACAO);
    await ordersDb.execute(sql`
      INSERT INTO sales_crm_espelho (geracao, email, suprimido, ultimo_envio)
      SELECT ${geracao}::bigint, x.email, x.suprimido,
             CASE WHEN x.ms < 0 THEN NULL ELSE to_timestamp(x.ms / 1000.0) AT TIME ZONE 'UTC' END
      FROM unnest(
        ARRAY[${lista(lote.map((l) => l.email))}]::text[],
        ARRAY[${lista(lote.map((l) => (l.suprimido ? 'true' : 'false')))}]::boolean[],
        ARRAY[${lista(lote.map((l) => l.ultimoEnvioMs ?? -1))}]::float8[]
      ) AS x(email, suprimido, ms)
      ON CONFLICT (geracao, email) DO NOTHING
    `);
  }

  const meta: MetaEspelho = {
    geracao, em: agora,
    suprimidos: linhas.filter((l) => l.suprimido).length,
    envios: linhas.filter((l) => l.ultimoEnvioMs !== null).length,
  };
  const valor = JSON.stringify({ geracao, em: agora.toISOString(), suprimidos: meta.suprimidos, envios: meta.envios });
  // Vira vigente só se a geração está completa E é mais nova que a atual (duas cópias ao mesmo tempo:
  // vence a mais nova; a mais velha nunca sobrescreve).
  const r = await ordersDb.execute<{ key: string }>(sql`
    INSERT INTO sales_settings (key, value, updated_at, updated_by)
    SELECT ${ESPELHO_CHAVE}, ${valor}::jsonb, now(), ${opts.por}
    WHERE (SELECT count(*) FROM sales_crm_espelho WHERE geracao = ${geracao}::bigint) = ${linhas.length}
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = EXCLUDED.updated_by
      WHERE (sales_settings.value->>'geracao')::bigint IS NULL OR (sales_settings.value->>'geracao')::bigint < ${geracao}::bigint
    RETURNING key
  `);
  if (r.rows.length === 0) {
    await ordersDb.execute(sql`DELETE FROM sales_crm_espelho WHERE geracao = ${geracao}::bigint`);
    return { feito: false, motivo: 'outra_copia_venceu' };
  }
  // Gerações antigas saem; a vigente e qualquer cópia mais nova em andamento ficam.
  await ordersDb.execute(sql`DELETE FROM sales_crm_espelho WHERE geracao < ${geracao}::bigint`);
  return { feito: true, meta };
}
