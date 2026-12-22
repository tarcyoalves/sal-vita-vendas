// INSERT de tarefas sem repetir, atômico no neon-http (sem transação interativa): db.batch = uma transação,
// com trava consultiva + INSERT ... WHERE NOT EXISTS. Usado por tasks.create e tasks.bulkCreate.
import { sql, type SQL } from 'drizzle-orm';
import { db } from '../db';
import type { tasks } from '../db/schema';
import { linhasDoResultado } from './recoveryTrack';

export type NovaTarefa = typeof tasks.$inferInsert;

/** Janela em que um pedido de criação idêntico conta como repetição (duplo clique, retry de rede). */
export const JANELA_REPETICAO_S = 60;

/** Linha com `semDocumento`: o CNPJ/CPF veio inválido e não foi gravado; repetição se reconhece pelo título. */
export type TarefaDeLote = NovaTarefa & { semDocumento?: boolean };

function linhas(rows: TarefaDeLote[]): SQL {
  const dados = rows.map((r) => ({
    user_id: r.userId ?? 0, client_id: r.clientId ?? 0, title: r.title, description: r.description ?? null,
    notes: r.notes ?? null, email: r.email ?? null, tags: r.tags ?? [], reminder_date: r.reminderDate ?? null,
    reminder_enabled: r.reminderEnabled ?? true, status: r.status ?? 'pending', priority: r.priority ?? 'medium',
    assigned_to: r.assignedTo ?? null, cnpj: r.cnpj ?? null, phone: r.phone ?? null,
    email_confirmed: r.emailConfirmed ?? false, email_confirmed_at: r.emailConfirmedAt ?? null,
    email_confirmed_by: r.emailConfirmedBy ?? null, sem_documento: r.semDocumento ?? false,
  }));
  return sql`jsonb_to_recordset(${JSON.stringify(dados)}::jsonb) AS r(
    user_id integer, client_id integer, title text, description text, notes text, email text, tags text[],
    reminder_date timestamp, reminder_enabled boolean, status text, priority text, assigned_to text, cnpj text,
    phone text, email_confirmed boolean, email_confirmed_at timestamp, email_confirmed_by text, sem_documento boolean)`;
}

const COLUNAS = sql.raw(
  'user_id, client_id, title, description, notes, email, tags, reminder_date, reminder_enabled, status, priority, assigned_to, cnpj, phone, email_confirmed, email_confirmed_at, email_confirmed_by',
);
const VALORES = sql.raw(
  'r.user_id, r.client_id, r.title, r.description, r.notes, r.email, r.tags, r.reminder_date, r.reminder_enabled, r.status, r.priority, r.assigned_to, r.cnpj, r.phone, r.email_confirmed, r.email_confirmed_at, r.email_confirmed_by',
);

const idsDe = (r: unknown): number[] => linhasDoResultado(r).map((x) => Number(x.id));

/** Todos os campos informados iguais, ainda pendente e criada há menos de JANELA_REPETICAO_S. */
const MESMA_TAREFA = sql.raw(`
  t.user_id = r.user_id AND t.title = r.title AND t.status = 'pending'
  AND t.created_at >= now() - interval '${JANELA_REPETICAO_S} seconds'
  AND t.client_id = r.client_id AND t.description IS NOT DISTINCT FROM r.description
  AND t.notes IS NOT DISTINCT FROM r.notes AND t.email IS NOT DISTINCT FROM r.email AND t.tags = r.tags
  AND t.reminder_date IS NOT DISTINCT FROM r.reminder_date AND t.reminder_enabled IS NOT DISTINCT FROM r.reminder_enabled
  AND t.priority = r.priority AND t.assigned_to IS NOT DISTINCT FROM r.assigned_to
  AND t.cnpj IS NOT DISTINCT FROM r.cnpj AND t.phone IS NOT DISTINCT FROM r.phone`);

/**
 * Cria a tarefa; se um pedido idêntico acabou de criá-la, devolve o id dela (`repetida: true`).
 * Segunda tarefa/follow-up do mesmo cliente (texto, data, dono... qualquer diferença) passa normalmente.
 */
export async function inserirTarefaSemRepetir(row: NovaTarefa): Promise<{ id: number; repetida: boolean }> {
  const fonte = linhas([row]);
  const [, ins] = await db.batch([
    db.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`tasks-create:${row.userId}:${row.title}`}))`),
    db.execute(sql`INSERT INTO tasks (${COLUNAS}) SELECT ${VALORES} FROM ${fonte}
      WHERE NOT EXISTS (SELECT 1 FROM tasks t WHERE ${MESMA_TAREFA}) RETURNING id`),
  ]);
  const novo = idsDe(ins)[0];
  if (novo !== undefined) return { id: novo, repetida: false };
  const ja = idsDe(await db.execute(sql`SELECT t.id FROM tasks t JOIN ${fonte} ON ${MESMA_TAREFA} ORDER BY t.id DESC LIMIT 1`))[0];
  if (ja === undefined) throw new Error('tarefa não criada');
  return { id: ja, repetida: true };
}

/**
 * Importação: insere só quem (CNPJ ou telefone) ainda não existe NA HORA DA GRAVAÇÃO, sob trava única, para duas
 * importações simultâneas não duplicarem. Repetidas dentro do arquivo já devem ter saído antes. Devolve os ids.
 */
export async function inserirTarefasEmLote(rows: TarefaDeLote[]): Promise<number[]> {
  const [, ins] = await db.batch([
    db.execute(sql`SELECT pg_advisory_xact_lock(hashtext('tasks-bulk-create'))`),
    db.execute(sql`INSERT INTO tasks (${COLUNAS}) SELECT ${VALORES} FROM ${linhas(rows)}
      WHERE NOT EXISTS (SELECT 1 FROM tasks t WHERE t.cnpj = r.cnpj)
        AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.phone = r.phone)
        AND NOT EXISTS (SELECT 1 FROM tasks t WHERE r.sem_documento AND t.title = r.title)
      RETURNING id`),
  ]);
  return idsDe(ins);
}
