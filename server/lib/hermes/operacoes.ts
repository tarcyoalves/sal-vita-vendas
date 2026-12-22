// Operações da ponte Hermes comercial → CRM Lembretes (banco do CRM). Regras puras em ./puro.ts.
// Lead = linha de `tasks`. Corrida por telefone: pg_advisory_xact_lock + INSERT condicional na MESMA transação
// (db.batch do neon-http, mesmo padrão de server/lib/recoveryTrack.ts).
import { sql, type SQL } from 'drizzle-orm';
import { db } from '../../db';
import { runTriggerNow } from '../../email/automations';
import { normalizeBrPhone } from '../../../shared/phone';
import { phoneVariants } from '../whatsappLead';
import { chaveTelefone } from '../zapContatos';
import { safeErr } from '../logSafe';
import { linhasDoResultado } from '../recoveryTrack';
import { definirAtendente, type ArmazemAtendente } from './atendente';
import {
  ORIGEM_HERMES, TAG_HERMES, TAG_TAREFA, anexarNota, chaveIdempotencia, cnpjValido, decidirEmail, escolherAtendente,
  idsDaFila, linhaAtendenteDono, linhaEmail, linhaInteracao, linhaOrigem, modoAtendente, mesclarTags, notasDoLead, planejarTarefa, toneladasDosItens, validarTags,
  type Atendente, type AtendenteBody, type InteracaoBody, type LeadBody, type TarefaBody,
} from './puro';

export interface RespostaHermes { http: number; corpo: Record<string, unknown> }

export const crmUserId = (): number => {
  const n = Number(process.env.HERMES_COMERCIAL_CRM_USER_ID);
  return Number.isInteger(n) && n >= 0 ? n : 0;
};

export const lista = (xs: readonly string[]): SQL => sql.join(xs.map((x) => sql`${x}`), sql`, `);
export const arrayTexto = (xs: readonly string[]): SQL => sql`ARRAY[${lista(xs)}]::text[]`;
const SO_DIGITOS = sql`regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g')`;
const naoETarefa = sql`NOT ('hermes-tarefa' = ANY(tags))`;
export const trava = (chave: string) => sql`SELECT pg_advisory_xact_lock(hashtext(${chave}))`;

interface LinhaLead { id: number; title: string; notes: string | null; tags: string[]; cnpj: string | null; email: string | null; status: string }

function paraLead(r: Record<string, unknown>): LinhaLead {
  return {
    id: Number(r.id), title: String(r.title ?? ''), notes: (r.notes as string | null) ?? null,
    tags: Array.isArray(r.tags) ? (r.tags as string[]) : [], cnpj: (r.cnpj as string | null) ?? null,
    email: (r.email as string | null) ?? null, status: String(r.status ?? ''),
  };
}

export async function catalogoDeTags(): Promise<string[]> {
  const r = await db.execute(sql`SELECT name FROM tags ORDER BY name`);
  return linhasDoResultado(r).map((x) => String(x.name));
}

async function emSuprimido(email: string): Promise<boolean> {
  const r = await db.execute(sql`SELECT 1 AS x FROM email_suppressions WHERE email = ${email} LIMIT 1`);
  return linhasDoResultado(r).length > 0;
}

export async function emOptOut(telefone: string): Promise<boolean> {
  const c = chaveTelefone(telefone);
  const v = phoneVariants(telefone);
  const alvos = [...new Set([...(c ? [c] : []), ...v])];
  if (alvos.length === 0) return false;
  const r = await db.execute(sql`SELECT 1 AS x FROM zap_opt_outs WHERE chave IN (${lista(alvos)}) OR telefone IN (${lista(alvos)}) LIMIT 1`);
  return linhasDoResultado(r).length > 0;
}

/** Lead existente do número (ou do CNPJ): prefere pendente, depois o mais recente. Ignora as linhas de tarefa do Hermes e canceladas. */
async function acharLead(variantes: string[], cnpj: string | null): Promise<LinhaLead | null> {
  const porFone = variantes.length > 0 ? sql`${SO_DIGITOS} IN (${lista(variantes)})` : sql`FALSE`;
  const porCnpj = cnpj ? sql`cnpj = ${cnpj}` : sql`FALSE`;
  const r = await db.execute(sql`
    SELECT id, title, notes, tags, cnpj, email, status FROM tasks
    WHERE status <> 'cancelled' AND ${naoETarefa} AND (${porFone} OR ${porCnpj})
    ORDER BY (${porFone}) DESC, (status = 'pending') DESC, updated_at DESC LIMIT 1`);
  const row = linhasDoResultado(r)[0];
  return row ? paraLead(row) : null;
}

function tituloDoLead(b: LeadBody, fone: string): string {
  const partes = [b.nome, b.empresa, fone, b.cidade, b.uf?.toUpperCase()].map((p) => (p ?? '').trim()).filter(Boolean);
  return (b.nome || b.empresa ? partes.join(' - ') : `Lead WhatsApp - ${fone}${b.cidade ? ` - ${b.cidade}` : ''}`).slice(0, 200);
}

interface NovoLead { b: LeadBody; fone: string; variantes: string[]; cnpj: string | null; tags: string[]; email: string | null; notas: string; agora: Date; contato: boolean }

/** INSERT atômico: devolve o id novo, ou null se já existia (inclusive criado por uma requisição concorrente). */
async function criarLeadSeAusente(n: NovoLead): Promise<number | null> {
  const porFone = sql`${SO_DIGITOS} IN (${lista(n.variantes)})`;
  const porCnpj = n.cnpj ? sql` OR cnpj = ${n.cnpj}` : sql``;
  const ts = n.agora.toISOString();
  const [, ins] = await db.batch([
    db.execute(trava(`hermes-lead:${n.fone}`)),
    db.execute(sql`
      INSERT INTO tasks (user_id, client_id, title, notes, email, tags, reminder_enabled, status, priority, cnpj, phone,
        email_confirmed, last_contacted_at, contact_count)
      SELECT ${crmUserId()}::integer, 0, ${tituloDoLead(n.b, n.fone)}::text, ${n.notas}::text, ${n.email}::text,
        ${arrayTexto(n.tags)}, TRUE, 'pending', 'medium', ${n.cnpj}::text, ${n.fone}::text,
        FALSE, ${n.contato ? sql`${ts}::timestamp` : sql`NULL::timestamp`}, ${n.contato ? 1 : 0}::integer
      WHERE NOT EXISTS (
        SELECT 1 FROM tasks WHERE status <> 'cancelled' AND ${naoETarefa} AND (${porFone}${porCnpj})
      )
      RETURNING id`),
  ]);
  const id = linhasDoResultado(ins)[0]?.id;
  return id !== undefined && id !== null ? Number(id) : null;
}

/** Atualiza as notas por compare-and-set (sem transação interativa no neon-http); reexecuta se alguém mexeu. */
export async function atualizarNotas(id: number, linha: string, extra: SQL | null): Promise<void> {
  for (let i = 0; i < 4; i++) {
    const r = await db.execute(sql`SELECT notes FROM tasks WHERE id = ${id}`);
    const atual = (linhasDoResultado(r)[0]?.notes as string | null) ?? null;
    const novas = anexarNota(atual, linha);
    const u = await db.execute(sql`
      UPDATE tasks SET notes = ${novas}, updated_at = now()${extra ? sql`, ${extra}` : sql``}
      WHERE id = ${id} AND notes IS NOT DISTINCT FROM ${atual} RETURNING id`);
    if (linhasDoResultado(u).length > 0) return;
  }
  throw new Error('notas em disputa');
}

/** Vendedores ativos da fila única (opcionalmente restrita por `HERMES_FILA_ATENDENTES`). */
export async function atendentesAtivos(aplicarFila = true): Promise<Atendente[]> {
  const ids = aplicarFila ? idsDaFila(process.env.HERMES_FILA_ATENDENTES) : [];
  const filtro = ids.length ? sql` AND id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})` : sql``;
  const r = await db.execute(sql`SELECT name, user_id FROM sellers WHERE status = 'active'${filtro} ORDER BY id`);
  return linhasDoResultado(r).map((x) => ({ nome: String(x.name), userId: Number(x.user_id) || 0 }));
}

/** user_id da linha: o do atendente quando ele tem login; senão o dono padrão da ponte. */
export const userIdDe = (a: Atendente | null): number => (a && a.userId > 0 ? a.userId : crmUserId());

/** Lead com atendente mantém o dele; sem atendente: modo `fila` sorteia e grava só se ainda estiver vazio (CAS); modo `dono` não sorteia (null). */
async function garantirAtendente(id: number, agora: Date): Promise<Atendente | null> {
  const ler = async () => ((linhasDoResultado(await db.execute(sql`SELECT assigned_to FROM tasks WHERE id = ${id}`))[0]?.assigned_to as string | null) ?? null);
  const atual = await ler();
  const ativos = await atendentesAtivos();
  const esc = escolherAtendente(atual, ativos, Math.random, modoAtendente());
  if (!esc || (atual ?? '').trim()) return esc;
  const u = await db.execute(sql`
    UPDATE tasks SET assigned_to = ${esc.nome}, user_id = ${userIdDe(esc)}::integer, updated_at = now()
    WHERE id = ${id} AND COALESCE(assigned_to, '') = '' RETURNING id`);
  if (linhasDoResultado(u).length === 0) return escolherAtendente(await ler(), ativos, Math.random, modoAtendente());
  await atualizarNotas(id, linhaOrigem(agora, esc.nome), null);
  return esc;
}

interface ResultadoLead { id: number; criado: boolean; rejeitadas: { tag: string; motivo: string }[]; avisos: string[]; sequencia: boolean; atendente: Atendente | null }

/** Regra única de "lead do número": acha, ou cria sem duplicar; aplica tags (merge) e e-mail com consentimento. */
async function garantirLead(b: LeadBody, agora: Date, opts: { contato: boolean; notaExtra?: string }): Promise<ResultadoLead> {
  const fone = normalizeBrPhone(b.telefone)!;
  const variantes = phoneVariants(b.telefone);
  const cnpj = cnpjValido(b.cnpj);
  const avisos: string[] = [];
  if (b.cnpj && !cnpj) avisos.push('cnpj ignorado: precisa ter 14 dígitos');

  const { aplicar, rejeitadas } = validarTags(b.tags, b.tags?.length ? await catalogoDeTags() : []);
  const dec = decidirEmail(b.email, b.consentimento_email, b.email ? await emSuprimido(b.email.trim().toLowerCase()) : false);
  if (!dec.gravar && dec.aviso) avisos.push(dec.aviso);
  const email = dec.gravar ? dec.email : null;
  const notas = [notasDoLead(b, agora), ...(email ? [linhaEmail(agora)] : []), ...(opts.notaExtra ? [opts.notaExtra] : [])].filter(Boolean).join('\n');

  let id = await criarLeadSeAusente({ b, fone, variantes, cnpj, tags: aplicar, email, notas, agora, contato: opts.contato });
  let criado = id !== null;
  let emailGravado = criado && email !== null;
  let tagsNovas: string[] = criado ? aplicar : [];

  if (id === null) {
    const ex = await acharLead(variantes, cnpj);
    if (!ex) throw new Error('lead sumiu entre a checagem e a leitura');
    id = ex.id;
    const merged = mesclarTags(ex.tags, aplicar);
    tagsNovas = merged.filter((t) => !ex.tags.includes(t));
    const sets: SQL[] = [sql`tags = ${arrayTexto(merged)}`];
    if (!ex.cnpj && cnpj) sets.push(sql`cnpj = ${cnpj}`);
    if (email) {
      if (!ex.email) { sets.push(sql`email = ${email}`); emailGravado = true; }
      else if (ex.email.toLowerCase() !== email) avisos.push('email ignorado: o lead já tem outro e-mail');
    }
    const linhas = [notasDoLead(b, agora), ...(emailGravado ? [linhaEmail(agora)] : []), ...(opts.notaExtra ? [opts.notaExtra] : [])].filter(Boolean);
    let n = ex.notes;
    for (const l of linhas) n = anexarNota(n, l);
    // Uma só gravação de notas (CAS): as linhas já vêm anexadas sobre o que lemos; se mudou, refaz com a linha única.
    const u = await db.execute(sql`
      UPDATE tasks SET ${sql.join(sets, sql`, `)}, notes = ${n}, updated_at = now()${opts.contato ? sql`, last_contacted_at = now(), contact_count = contact_count + 1` : sql``}
      WHERE id = ${id} AND notes IS NOT DISTINCT FROM ${ex.notes} RETURNING id`);
    if (linhasDoResultado(u).length === 0) {
      await atualizarNotas(id, linhas.join('\n'), sql.join(sets, sql`, `));
    }
  }

  let atendente: Atendente | null = null;
  try { atendente = await garantirAtendente(id, agora); } catch (err) { console.error('[hermes] fila de atendentes falhou:', safeErr(err)); }

  // Sequência: só quando ESTA chamada gravou o e-mail com consentimento (nada de disparar para e-mail antigo do CRM).
  let sequencia = false;
  if (emailGravado && email) {
    try {
      const tagsFinais = mesclarTags(criado ? [] : (await acharLead(variantes, cnpj))?.tags ?? [], aplicar);
      const t = { id, email, title: tituloDoLead(b, fone), tags: tagsFinais, assignedTo: atendente?.nome ?? null };
      await runTriggerNow('lead_created', t);
      for (const tag of tagsNovas) await runTriggerNow('tag_added', t, { addedTag: tag });
      sequencia = true;
    } catch (err) { console.error('[hermes] gatilhos de e-mail falharam:', safeErr(err)); }
  }
  return { id, criado, rejeitadas, avisos, sequencia, atendente };
}

// ── Rotas ────────────────────────────────────────────────────────────────────

export async function postLead(b: LeadBody): Promise<RespostaHermes> {
  const r = await garantirLead(b, new Date(), { contato: false });
  return { http: 200, corpo: { ok: true, task_id: r.id, criado: r.criado, sequencia_disparada: r.sequencia, atendente: r.atendente?.nome ?? null, ...(r.rejeitadas.length ? { tags_rejeitadas: r.rejeitadas } : {}), ...(r.avisos.length ? { avisos: r.avisos } : {}) } };
}

export async function postInteracao(b: InteracaoBody): Promise<RespostaHermes> {
  const agora = new Date();
  const linha = linhaInteracao(agora, b.categoria, b.resumo);
  const variantes = phoneVariants(b.telefone);
  const ex = await acharLead(variantes, null);
  if (!ex) {
    const r = await garantirLead({ chat_id: b.chat_id, telefone: b.telefone }, agora, { contato: true, notaExtra: linha });
    return { http: 200, corpo: { ok: true, task_id: r.id, criado: r.criado } };
  }
  await atualizarNotas(ex.id, linha, sql`last_contacted_at = now(), contact_count = contact_count + 1`);
  return { http: 200, corpo: { ok: true, task_id: ex.id, criado: false } };
}

export async function postTarefa(b: TarefaBody): Promise<RespostaHermes> {
  if (b.tipo === 'follow_up' && (await emOptOut(b.telefone))) return { http: 200, corpo: { ok: false, motivo: 'opt_out' } };
  const agora = new Date();
  const fone = normalizeBrPhone(b.telefone)!;
  const chave = chaveIdempotencia(b.chat_id, b.tipo);

  const { aplicar, rejeitadas } = validarTags(b.tags, b.tags?.length ? await catalogoDeTags() : []);
  const lead = await garantirLead({ chat_id: b.chat_id, telefone: b.telefone, tags: b.tags }, agora, { contato: false });
  const variantes = phoneVariants(b.telefone);
  const leadRow = await acharLead(variantes, null);
  const plano = planejarTarefa(b, agora, leadRow?.title.split(' - ')[0] ?? '');
  const linha = `[${agora.toISOString()}] hermes/${b.tipo}: ${b.resumo.replace(/\s+/g, ' ')} (lead #${lead.id}, tel ${fone}${b.toneladas !== undefined ? `, ${b.toneladas} t` : ''}; origem: ${ORIGEM_HERMES})`;
  const tagsTarefa = [...new Set([TAG_HERMES, TAG_TAREFA, ...aplicar])];
  const base = { ok: true as const, atendente: lead.atendente?.nome ?? null, ...(rejeitadas.length ? { tags_rejeitadas: rejeitadas } : {}), ...(lead.avisos.length ? { avisos: lead.avisos } : {}) };

  const tarefaPendente = async (): Promise<number | null> => {
    const r = await db.execute(sql`
      SELECT i.task_id FROM hermes_idempotencia i JOIN tasks t ON t.id = i.task_id
      WHERE i.chave = ${chave} AND t.status = 'pending' LIMIT 1`);
    const v = linhasDoResultado(r)[0]?.task_id;
    return v !== undefined && v !== null ? Number(v) : null;
  };
  const atualizarExistente = async (id: number) => {
    const r = await db.execute(sql`SELECT tags FROM tasks WHERE id = ${id}`);
    const merged = mesclarTags((linhasDoResultado(r)[0]?.tags as string[] | undefined) ?? [], tagsTarefa);
    await atualizarNotas(id, linha, sql`reminder_date = ${plano.prazo.toISOString()}::timestamp, tags = ${arrayTexto(merged)}`);
    return { http: 200, corpo: { ...base, task_id: id, duplicada: true } };
  };

  const ja = await tarefaPendente();
  if (ja !== null) return atualizarExistente(ja);

  // Tarefa e chave de idempotência nascem no MESMO comando (e sob a trava da chave): ou as duas ficam, ou nenhuma,
  // e o retry do Hermes não encontra tarefa sem chave (o que duplicava).
  const [, ins] = await db.batch([
    db.execute(trava(`hermes-tarefa:${chave}`)),
    db.execute(sql`
      WITH nova AS (
      INSERT INTO tasks (user_id, assigned_to, client_id, title, notes, tags, reminder_date, reminder_enabled, status, priority, hot_lead, cnpj, phone, email_confirmed)
      SELECT ${userIdDe(lead.atendente)}::integer, ${lead.atendente?.nome ?? null}::text, 0, ${plano.titulo}::text, ${linha}::text, ${arrayTexto(tagsTarefa)}, ${plano.prazo.toISOString()}::timestamp,
        TRUE, 'pending', ${plano.priority}::text, ${plano.hotLead}::boolean, ${leadRow?.cnpj ?? null}::text, ${fone}::text, FALSE
      WHERE NOT EXISTS (
        SELECT 1 FROM hermes_idempotencia i JOIN tasks t ON t.id = i.task_id WHERE i.chave = ${chave} AND t.status = 'pending'
      )
      RETURNING id
      ), gravada AS (
        INSERT INTO hermes_idempotencia (chave, task_id) SELECT ${chave}::text, id FROM nova
        ON CONFLICT (chave) DO UPDATE SET task_id = EXCLUDED.task_id, criado_em = now()
      )
      SELECT id FROM nova`),
  ]);
  const novo = linhasDoResultado(ins)[0]?.id;
  if (novo === undefined || novo === null) {
    const c = await tarefaPendente();
    if (c !== null) return atualizarExistente(c);
    throw new Error('tarefa não criada');
  }
  const id = Number(novo);
  if (plano.grande && leadRow) {
    await atualizarNotas(leadRow.id, `[${agora.toISOString()}] hermes: tarefa ${plano.titulo} (#${id})`, sql`hot_lead = TRUE`);
  }
  return { http: 200, corpo: { ...base, task_id: id, duplicada: false } };
}

export async function getLead(telefone: string): Promise<RespostaHermes> {
  const fone = normalizeBrPhone(telefone);
  if (!fone) return { http: 400, corpo: { error: 'telefone inválido' } };
  const ex = await acharLead(phoneVariants(telefone), null);
  if (!ex) return { http: 200, corpo: { ok: true, encontrado: false } };
  let ultima: string | null = null;
  let ton = 0;
  if (ex.cnpj) {
    const r = await db.execute(sql`
      SELECT COALESCE(faturado_em, criado_em) AS data, itens FROM fat_orders
      WHERE status = 'faturado' AND cnpj = ${ex.cnpj} AND COALESCE(faturado_em, criado_em) ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}'
      ORDER BY COALESCE(faturado_em, criado_em) DESC LIMIT 500`);
    const corte = Date.now() - 365 * 86_400_000;
    for (const o of linhasDoResultado(r)) {
      const d = String(o.data).slice(0, 10);
      if (!ultima) ultima = d;
      if (Date.parse(d) >= corte) ton += toneladasDosItens(o.itens);
    }
  }
  const nome = ex.title.split(' - ')[0]?.trim();
  return { http: 200, corpo: { ok: true, encontrado: true, task_id: ex.id, nome: nome || undefined, status: ex.status, ultima_compra: ultima, toneladas_ultimos_12m: Math.round(ton * 100) / 100 } };
}

export async function getTags(): Promise<RespostaHermes> {
  return { http: 200, corpo: { ok: true, tags: (await catalogoDeTags()).filter((t) => t.toLowerCase() !== TAG_TAREFA) } };
}

// ── Atendente definido pelo dono ──────────────────────────────────────────────

/** Tarefas ABERTAS (pending) do Hermes desse contato: pelo telefone (/tarefa) ou pelo CNPJ do lead (recompra/reativação). */
export function sqlTarefasAbertasDoContato(variantes: string[], cnpj: string | null): SQL {
  const porFone = variantes.length > 0 ? sql`${SO_DIGITOS} IN (${lista(variantes)})` : sql`FALSE`;
  const porCnpj = cnpj ? sql`cnpj = ${cnpj}` : sql`FALSE`;
  return sql`status = 'pending' AND 'hermes-tarefa' = ANY(tags) AND (${porFone} OR ${porCnpj})`;
}

const armazemDb: ArmazemAtendente = {
  achar: async (telefone) => {
    const ex = await acharLead(phoneVariants(telefone), null);
    return ex ? { id: ex.id, cnpj: ex.cnpj } : null;
  },
  ativos: () => atendentesAtivos(false),
  aplicar: async (lead, a, telefone) => {
    const [, tarefas] = await db.batch([
      db.execute(sql`UPDATE tasks SET assigned_to = ${a.nome}, user_id = ${userIdDe(a)}::integer, updated_at = now() WHERE id = ${lead.id}`),
      db.execute(sql`
        UPDATE tasks SET assigned_to = ${a.nome}, user_id = ${userIdDe(a)}::integer, updated_at = now()
        WHERE ${sqlTarefasAbertasDoContato(phoneVariants(telefone), lead.cnpj)} RETURNING id`),
    ]);
    return linhasDoResultado(tarefas).length;
  },
  nota: (id, linha) => atualizarNotas(id, linha, null),
};

export const postAtendente = (b: AtendenteBody): Promise<RespostaHermes> => definirAtendente(b, armazemDb);

export async function getAtendentes(): Promise<RespostaHermes> {
  return { http: 200, corpo: { ok: true, atendentes: await atendentesAtivos(false) } };
}
