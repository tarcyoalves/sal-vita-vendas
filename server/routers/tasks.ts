import { safeErr } from '../lib/logSafe';
import { z } from 'zod';
import { eq, inArray, or, isNotNull, isNull, and, gte, lte, count, sql, SQL, asc, desc } from 'drizzle-orm';
import { router, protectedProcedure, adminProcedure } from '../trpc';
import { TRPCError } from '@trpc/server';
import { db } from '../db';
import { tasks, sellers, users, taskDeletionLogs } from '../db/schema';
import { runTriggerNow, cancelAllEnrollments } from '../email/automations';
import { normalizeBrPhone, phoneOfTask } from '../../shared/phone';
import { foldText, searchTerms, SQL_ACENTOS, SQL_SEM_ACENTOS } from '../../shared/searchText';
import { ACOMPANHANDO_LIMITE, buscaDoVincularVeTodos, ETIQUETA_ACOMPANHAR, etiquetasAoConverter, extrairTermosBusca, findForWhatsappInput, FIND_WHATSAPP_LIMITE, phoneVariants, trechoDasNotas } from '../lib/whatsappLead';
import { validarDocumentoDaTarefa, anotarDocumentoInvalido } from '../lib/taskDocumento';
import { inserirTarefaSemRepetir, inserirTarefasEmLote, type TarefaDeLote } from '../lib/tasksInsert';
import { isNewContact } from '../lib/taskNotes';
import { camposVaziosParaIgnorar } from '../lib/taskTextoVazio';
import { emailDoWhatsappInput, planejarEmail } from '../lib/emailDoWhatsapp';
import { pickOrphans } from '../../shared/orphanAssignees';
import { matchAssignee, ehDuplicada, lembreteEscalonado, executarComOrcamento, deduplicarNoArquivo, janelaLembretes, janelaLembretesMeus } from '../lib/taskImport';

// Tag aplicada/removida automaticamente junto com tasks.emailConfirmed (ver
// confirmEmail e update abaixo), para permitir filtrar tarefas por confirmação
// de e-mail usando o filtro de tags já existente na UI. Sincronizada sempre
// que o flag muda — nunca editar manualmente sem também ajustar o flag.
const EMAIL_CONFIRMED_TAG = 'Email Confirmado';

// Normaliza CNPJ/telefone para somente dígitos. Para telefone, remove o código
// do país (55) quando presente, para casar números digitados com ou sem DDI.
function normalizeCnpj(value?: string | null): string | undefined {
  const digits = (value ?? '').replace(/\D/g, '');
  return digits || undefined;
}
function normalizePhone(value?: string | null): string | undefined {
  let digits = (value ?? '').replace(/\D/g, '');
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith('55')) {
    digits = digits.slice(2);
  }
  return digits || undefined;
}

// Build the assignedTo filter for a non-admin user.
// Uses case-insensitive comparison: tasks imported via CSV often have different
// capitalization than the seller name stored in the DB (e.g. "MATHEUS" vs "Matheus").
export async function userTaskFilter(userId: number, userName: string) {
  const sellerRows = await db.select({ name: sellers.name }).from(sellers).where(eq(sellers.userId, userId));
  const sellerName = sellerRows[0]?.name;
  const conditions: SQL<unknown>[] = [eq(tasks.userId, userId)];
  if (userName) conditions.push(sql`lower(${tasks.assignedTo}) = ${userName.toLowerCase()}`);
  if (sellerName) conditions.push(sql`lower(${tasks.assignedTo}) = ${sellerName.toLowerCase()}`);
  return or(...conditions);
}

/**
 * Leads DO PRÓPRIO atendente, inclusive para o admin (usado pela extensão Vita Zap): responsável = o usuário
 * (pelo nome de login ou de vendedor) ou, sem responsável, criada por ele. Diferente de userTaskFilter, não
 * inclui o que ele criou/importou e atribuiu a outra pessoa. Pedido do dono em 22/10/2026: cada atendente vê
 * só os próprios lembretes e leads na extensão.
 */
export async function meusLeadsFilter(userId: number, userName: string) {
  const sellerRows = await db.select({ name: sellers.name }).from(sellers).where(eq(sellers.userId, userId));
  const nomes = [...new Set([userName, sellerRows[0]?.name ?? ''].map((n) => n.trim().toLowerCase()).filter(Boolean))];
  const semResponsavel = and(sql`coalesce(trim(${tasks.assignedTo}), '') = ''`, eq(tasks.userId, userId))!;
  if (nomes.length === 0) return semResponsavel;
  return or(inArray(sql`lower(trim(${tasks.assignedTo}))`, nomes), semResponsavel)!;
}

// "Dono da tarefa" tem que existir: atendente cadastrado ou conta admin/gerente. Devolve a grafia
// do cadastro (lista, filtros e userTaskFilter comparam o nome em minúsculas, mas a tela mostra o texto).
async function resolveAssignee(raw: string): Promise<string> {
  const alvo = raw.trim().toLowerCase();
  const [sellerRows, staffRows] = await Promise.all([
    db.select({ name: sellers.name }).from(sellers).where(sql`lower(trim(${sellers.name})) = ${alvo}`),
    db.select({ name: users.name }).from(users).where(and(sql`lower(trim(${users.name})) = ${alvo}`, inArray(users.role, ['admin', 'manager']))),
  ]);
  const nome = matchAssignee(raw, sellerRows.map(r => r.name), staffRows.map(r => r.name));
  if (!nome) throw new TRPCError({ code: 'BAD_REQUEST', message: `Atendente "${raw.trim()}" não encontrado no cadastro. Escolha um atendente da lista.` });
  return nome;
}

// Columns returned by tasks.list — excludes `notes` (up to 5000 chars) and
// `description` (up to 2000 chars) to reduce transfer payload. Use tasks.getById
// to fetch the full task when opening a detail view.
const listColumns = {
  id: tasks.id,
  clientId: tasks.clientId,
  userId: tasks.userId,
  title: tasks.title,
  email: tasks.email,
  tags: tasks.tags,
  reminderDate: tasks.reminderDate,
  reminderEnabled: tasks.reminderEnabled,
  status: tasks.status,
  priority: tasks.priority,
  assignedTo: tasks.assignedTo,
  createdAt: tasks.createdAt,
  updatedAt: tasks.updatedAt,
  convertedAt: tasks.convertedAt,
  contactCount: tasks.contactCount,
  lastContactedAt: tasks.lastContactedAt,
  hotLead: tasks.hotLead,
  lastEngagementAt: tasks.lastEngagementAt,
  cnpj: tasks.cnpj,
  phone: tasks.phone,
  orderValue: tasks.orderValue,
  orderId: tasks.orderId,
  emailConfirmed: tasks.emailConfirmed,
  emailConfirmedAt: tasks.emailConfirmedAt,
  emailConfirmedBy: tasks.emailConfirmedBy,
};

export const tasksRouter = router({
  // Busca nas observações (a lista não traz `notes`: até 5.000 caracteres por tarefa). Sem acento e sem
  // diferença de maiúsculas; devolve, para cada termo, os ids das tarefas DO USUÁRIO cujas observações o contêm.
  searchNotes: protectedProcedure
    .input(z.object({ terms: z.array(z.string().min(1).max(60)).min(1).max(6) }))
    .query(async ({ ctx, input }) => {
      const terms = searchTerms(input.terms.join(' '), 6).filter((t) => t.length >= 2);
      if (terms.length === 0) return {} as Record<string, number[]>;
      const owner = ctx.user.role === 'admin' ? undefined : await userTaskFilter(ctx.user.id, ctx.user.name ?? '');
      const out: Record<string, number[]> = {};
      await Promise.all(terms.map(async (term) => {
        const folded = sql`lower(translate(coalesce(${tasks.notes}, ''), ${SQL_ACENTOS}, ${SQL_SEM_ACENTOS}))`;
        const match = sql`position(${term} in ${folded}) > 0`;
        const rows = await db.select({ id: tasks.id }).from(tasks)
          .where(owner ? and(owner, match) : match).limit(3000);
        out[term] = rows.map((r) => r.id);
      }));
      return out;
    }),

  // Responsáveis em tasks.assigned_to sem cadastro (atendente ou admin/gerente), com a contagem de tarefas.
  // Só leitura, só admin; não muda nenhuma regra de visibilidade.
  orphanAssignees: adminProcedure.query(async () => {
    const [grupos, sellerRows, staffRows] = await Promise.all([
      db.select({ name: sql<string>`min(trim(${tasks.assignedTo}))`, count: sql<number>`count(*)::int` })
        .from(tasks)
        .where(sql`coalesce(trim(${tasks.assignedTo}), '') <> ''`)
        .groupBy(sql`lower(trim(${tasks.assignedTo}))`),
      db.select({ name: sellers.name }).from(sellers),
      db.select({ name: users.name }).from(users).where(inArray(users.role, ['admin', 'manager'])),
    ]);
    return pickOrphans(grupos, [...sellerRows.map((r) => r.name), ...staffRows.map((r) => r.name)]);
  }),

  list: protectedProcedure.query(async ({ ctx }) => {
    if (ctx.user.role === 'admin') {
      return db.select(listColumns).from(tasks).orderBy(tasks.createdAt);
    }
    const filter = await userTaskFilter(ctx.user.id, ctx.user.name ?? '');
    return db.select(listColumns).from(tasks).where(filter).orderBy(tasks.createdAt);
  }),

  // Extensão Vita Zap: acha o lead pelo telefone (dígitos normalizados) e/ou por parte do título.
  // MESMO filtro de dono do list/update (admin vê tudo; atendente só as próprias). Devolve só o que
  // a faixa do lead precisa, com as notas truncadas nos últimos caracteres.
  findForWhatsapp: protectedProcedure
    .input(findForWhatsappInput)
    .query(async ({ input, ctx }) => {
      const conds: SQL<unknown>[] = [];
      const variantes = phoneVariants(input.phone);
      if (variantes.length > 0) {
        conds.push(sql`regexp_replace(coalesce(${tasks.phone}, ''), '[^0-9]', '', 'g') IN (${sql.join(variantes.map((v) => sql`${v}`), sql`, `)})`);
      }
      let score: SQL<number> | null = null;
      if (input.q) {
        const fraseFolded = foldText(input.q).trim();
        const termos = extrairTermosBusca(input.q, 6);
        const titleFolded = sql`lower(translate(coalesce(${tasks.title}, ''), ${SQL_ACENTOS}, ${SQL_SEM_ACENTOS}))`;
        const notesFolded = sql`lower(translate(coalesce(${tasks.notes}, ''), ${SQL_ACENTOS}, ${SQL_SEM_ACENTOS}))`;
        const digitos = input.q.replace(/\D/g, '');

        const qConds: SQL<unknown>[] = [];
        if (fraseFolded.length >= 2) {
          qConds.push(sql`position(${fraseFolded} in ${titleFolded}) > 0`);
        }
        for (const t of termos) {
          qConds.push(sql`position(${t} in ${titleFolded}) > 0`);
          qConds.push(sql`position(${t} in ${notesFolded}) > 0`);
        }
        if (digitos.length >= 4) {
          qConds.push(sql`position(${digitos} in regexp_replace(coalesce(${tasks.phone}, ''), '[^0-9]', '', 'g')) > 0`);
        }
        if (qConds.length > 0) conds.push(or(...qConds)!);

        const scoreParts: SQL<unknown>[] = [];
        if (fraseFolded.length >= 2) {
          scoreParts.push(sql`(CASE WHEN ${titleFolded} = ${fraseFolded} THEN 100 ELSE 0 END)`);
          scoreParts.push(sql`(CASE WHEN position(${fraseFolded} in ${titleFolded}) > 0 THEN 50 ELSE 0 END)`);
          scoreParts.push(sql`(CASE WHEN ${titleFolded} LIKE ${fraseFolded + '%'} THEN 25 ELSE 0 END)`);
        }
        if (termos.length > 1) {
          const allInTitle = and(...termos.map((t) => sql`position(${t} in ${titleFolded}) > 0`));
          if (allInTitle) {
            scoreParts.push(sql`(CASE WHEN ${allInTitle} THEN 30 ELSE 0 END)`);
          }
        }
        for (const t of termos) {
          scoreParts.push(sql`(CASE WHEN position(${t} in ${titleFolded}) > 0 THEN 10 ELSE 0 END)`);
          scoreParts.push(sql`(CASE WHEN position(${t} in ${notesFolded}) > 0 THEN 2 ELSE 0 END)`);
        }
        if (digitos.length >= 4) {
          scoreParts.push(sql`(CASE WHEN position(${digitos} in regexp_replace(coalesce(${tasks.phone}, ''), '[^0-9]', '', 'g')) > 0 THEN 40 ELSE 0 END)`);
        }
        if (scoreParts.length > 0) {
          score = sql<number>`(${sql.join(scoreParts, sql` + `)})`;
        }
      }
      if (conds.length === 0) return [];
      const busca = or(...conds)!;
      // Só os leads do próprio atendente. Exceção: o admin, ao buscar para VINCULAR (só `q`), vê todos e o responsável.
      const veTodos = buscaDoVincularVeTodos(ctx.user.role, input);
      const where = veTodos ? busca : and(await meusLeadsFilter(ctx.user.id, ctx.user.name ?? ''), busca);
      const orderByClauses = score ? [desc(score), desc(tasks.updatedAt)] : [desc(tasks.updatedAt)];
      const rows = await db.select({
        id: tasks.id, title: tasks.title, phone: tasks.phone, tags: tasks.tags,
        reminderDate: tasks.reminderDate, reminderEnabled: tasks.reminderEnabled, status: tasks.status,
        lastContactedAt: tasks.lastContactedAt, contactCount: tasks.contactCount, convertedAt: tasks.convertedAt,
        notes: tasks.notes, assignedTo: tasks.assignedTo,
      }).from(tasks).where(where).orderBy(...orderByClauses).limit(FIND_WHATSAPP_LIMITE);
      // O responsável só sai na busca ampliada do admin (o atendente só vê os próprios leads).
      return rows.map(({ notes, assignedTo, ...r }) => ({ ...r, notes: trechoDasNotas(notes), ...(veTodos ? { assignedTo: assignedTo?.trim() || null } : {}) }));
    }),

  // Extensão Vita Zap, aba "Acompanhar": os leads DO PRÓPRIO atendente com a etiqueta "Acompanhar", ainda
  // pendentes e não convertidos. Sem polling: a extensão só chama ao abrir a aba/clicar em Atualizar (no máximo
  // 1 a cada 15 min sozinha). Mesmo formato do findForWhatsapp.
  acompanhando: protectedProcedure.query(async ({ ctx }) => {
    const rows = await db.select({
      id: tasks.id, title: tasks.title, phone: tasks.phone, tags: tasks.tags,
      reminderDate: tasks.reminderDate, reminderEnabled: tasks.reminderEnabled, status: tasks.status,
      lastContactedAt: tasks.lastContactedAt, contactCount: tasks.contactCount, convertedAt: tasks.convertedAt,
      notes: tasks.notes,
    }).from(tasks)
      .where(and(
        await meusLeadsFilter(ctx.user.id, ctx.user.name ?? ''),
        sql`${tasks.tags} @> ARRAY[${ETIQUETA_ACOMPANHAR}]::text[]`,
        eq(tasks.status, 'pending'),
        isNull(tasks.convertedAt),
      ))
      .orderBy(asc(tasks.reminderDate))
      .limit(ACOMPANHANDO_LIMITE);
    return rows.map(({ notes, ...r }) => ({ ...r, notes: trechoDasNotas(notes) }));
  }),

  getById: protectedProcedure
    .input(z.object({ id: z.number() }))
    .query(async ({ input, ctx }) => {
      const [task] = await db.select().from(tasks).where(eq(tasks.id, input.id));
      if (!task) throw new TRPCError({ code: 'NOT_FOUND' });
      if (ctx.user.role !== 'admin') {
        const filter = await userTaskFilter(ctx.user.id, ctx.user.name ?? '');
        const [owned] = await db.select({ id: tasks.id }).from(tasks).where(and(eq(tasks.id, input.id), filter));
        if (!owned) throw new TRPCError({ code: 'FORBIDDEN' });
      }
      return task;
    }),

  create: protectedProcedure
    .input(z.object({
      clientId: z.number().optional().default(0),
      title: z.string().min(1).max(500),
      description: z.string().max(2000).optional(),
      notes: z.string().max(5000).optional(),
      email: z.string().email().max(200).optional().or(z.literal('')),
      tags: z.array(z.string()).optional(),
      reminderDate: z.date({ required_error: 'Data do lembrete é obrigatória' }),
      reminderEnabled: z.boolean().optional().default(true),
      priority: z.enum(['low', 'medium', 'high']).optional().default('medium'),
      assignedTo: z.string().optional(),
      cnpj: z.string().optional(),
      phone: z.string().optional(),
    }))
    .mutation(async ({ input, ctx }) => {
      // CNPJ/CPF da tarefa libera leitura de crédito: vazio é ok, preenchido tem que ter DV válido.
      const doc = validarDocumentoDaTarefa(input.cnpj);
      if (!doc.ok) throw new TRPCError({ code: 'BAD_REQUEST', message: doc.erro });
      // assignedTo livre plantava tarefa na lista de outro atendente: o nome informado
      // tem que existir no cadastro (o padrão, o próprio usuário, não precisa).
      const assignedTo = input.assignedTo?.trim()
        ? await resolveAssignee(input.assignedTo)
        : (ctx.user.role !== 'admin' ? ctx.user.name : undefined);
      const email = input.email ? input.email.toLowerCase().trim() : undefined;
      // E-mail digitado à mão pelo atendente já entra confirmado (importações não
      // passam o campo `email` — elas o preenchem depois via backfill, logo ficam
      // não-confirmadas até o atendente editar/confirmar).
      const emailConfirmer = ctx.user.name ?? ctx.user.email;
      // Duplo clique/retry devolve a tarefa já criada (e não redispara a automação).
      const { id, repetida } = await inserirTarefaSemRepetir({
        userId: ctx.user.id,
        clientId: input.clientId,
        title: input.title,
        description: input.description,
        notes: input.notes,
        email,
        tags: input.tags,
        reminderDate: input.reminderDate,
        reminderEnabled: input.reminderEnabled,
        priority: input.priority,
        assignedTo,
        status: 'pending',
        cnpj: doc.documento,
        // Telefone só no título/anotações também vale: sem isto os botões de WhatsApp/Ligar
        // da lista só apareciam depois da primeira edição.
        phone: normalizePhone(input.phone) ?? phoneOfTask({ title: input.title, notes: input.notes ?? null }),
        emailConfirmed: !!email,
        emailConfirmedAt: email ? new Date() : null,
        emailConfirmedBy: email ? emailConfirmer : null,
      });
      const [created] = await db.select().from(tasks).where(eq(tasks.id, id));

      if (created?.email && !repetida) {
        try {
          await runTriggerNow('lead_created', {
            id: created.id,
            email: created.email,
            title: created.title,
            tags: created.tags,
            assignedTo: created.assignedTo,
          });
        } catch (err) {
          console.error('[tasks.create] runTriggerNow(lead_created) failed:', safeErr(err));
        }
      }

      return created;
    }),

  // Cria N tarefas em um único INSERT (usado pela importação de CSV, que antes
  // fazia uma chamada `create` por linha). Mesma validação e normalização de
  // create acima, linha a linha — só o INSERT é agrupado. Mantém o mesmo efeito
  // colateral de disparar `lead_created` para cada tarefa criada com e-mail.
  bulkCreate: protectedProcedure
    .input(z.object({
      items: z.array(z.object({
        clientId: z.number().optional().default(0),
        title: z.string().min(1).max(500),
        description: z.string().max(2000).optional(),
        notes: z.string().max(5000).optional(),
        email: z.string().email().max(200).optional().or(z.literal('')),
        tags: z.array(z.string()).optional(),
        // Sem data: o servidor escalona (1 a cada 2 min a partir de agora + 5 min) em vez de
        // empilhar todas no mesmo minuto.
        reminderDate: z.date().optional(),
        reminderEnabled: z.boolean().optional().default(true),
        priority: z.enum(['low', 'medium', 'high']).optional().default('medium'),
        assignedTo: z.string().optional(),
        cnpj: z.string().optional(),
        phone: z.string().optional(),
      })).min(1).max(2000),
    }))
    .mutation(async ({ input, ctx }) => {
      const emailConfirmer = ctx.user.name ?? ctx.user.email;

      // Reimportar o mesmo arquivo não pode duplicar: ignora linhas cujo CNPJ ou telefone
      // (normalizados) já existem em tasks.
      const cnpjs = [...new Set(input.items.map(i => normalizeCnpj(i.cnpj)).filter((v): v is string => !!v))];
      const phones = [...new Set(input.items.map(i => normalizePhone(i.phone)).filter((v): v is string => !!v))];
      const jaExistem = { cnpjs: new Set<string>(), phones: new Set<string>() };
      const conds: SQL<unknown>[] = [];
      if (cnpjs.length) conds.push(inArray(tasks.cnpj, cnpjs));
      if (phones.length) conds.push(inArray(tasks.phone, phones));
      if (conds.length) {
        const existentes = await db.select({ cnpj: tasks.cnpj, phone: tasks.phone }).from(tasks).where(or(...conds));
        for (const e of existentes) {
          if (e.cnpj) jaExistem.cnpjs.add(e.cnpj);
          if (e.phone) jaExistem.phones.add(e.phone);
        }
      }
      // Além do que já existe no banco, repetidas dentro do próprio arquivo (mesmo CNPJ/telefone normalizado) entram uma só vez.
      const novos = deduplicarNoArquivo(
        input.items.map(item => ({ item, cnpj: normalizeCnpj(item.cnpj), phone: normalizePhone(item.phone) })),
        jaExistem,
      ).map(x => x.item);
      const duplicadas = input.items.length - novos.length;
      if (novos.length === 0) return { created: [], length: 0, duplicadas, documentosInvalidos: 0 };

      // Mesmo critério do create: cada nome distinto informado é validado uma vez.
      const resolvidos = new Map<string, string>();
      for (const nome of new Set(novos.map(i => i.assignedTo?.trim()).filter((v): v is string => !!v))) {
        resolvidos.set(nome, await resolveAssignee(nome));
      }

      const baseLembrete = new Date(Date.now() + 5 * 60 * 1000);
      let semData = 0;
      let documentosInvalidos = 0;
      const rows: TarefaDeLote[] = novos.map(item => {
        // Mesma regra do create para o campo CNPJ/CPF, sem recusar a linha: o inválido fica nas observações.
        const doc = validarDocumentoDaTarefa(item.cnpj);
        if (!doc.ok) documentosInvalidos++;
        const assignedTo = item.assignedTo?.trim()
          ? resolvidos.get(item.assignedTo.trim())
          : (ctx.user.role !== 'admin' ? ctx.user.name : undefined);
        const email = item.email ? item.email.toLowerCase().trim() : undefined;
        return {
          userId: ctx.user.id,
          clientId: item.clientId,
          title: item.title,
          description: item.description,
          notes: doc.ok ? item.notes : anotarDocumentoInvalido(item.notes, item.cnpj!),
          email,
          tags: item.tags,
          reminderDate: item.reminderDate ?? lembreteEscalonado(baseLembrete, semData++),
          reminderEnabled: item.reminderEnabled,
          priority: item.priority,
          assignedTo,
          status: 'pending' as const,
          cnpj: doc.ok ? doc.documento : undefined,
          semDocumento: !doc.ok,
          phone: normalizePhone(item.phone),
          emailConfirmed: !!email,
          emailConfirmedAt: email ? new Date() : null,
          emailConfirmedBy: email ? emailConfirmer : null,
        };
      });

      const ids = await inserirTarefasEmLote(rows);
      const created = ids.length ? await db.select().from(tasks).where(inArray(tasks.id, ids)).orderBy(asc(tasks.id)) : [];

      // 2000 runTriggerNow em sequência estouram os 60 s da função: as 200 primeiras uma a uma,
      // o resto 10 por vez, tudo sob orçamento de 40 s. A tarefa já está criada; o que não rodar
      // só perde a automação "lead criado" (reaparece ao confirmar o e-mail) e fica no log.
      const comEmail = created.filter(r => !!r.email);
      const r = await executarComOrcamento(comEmail, async (row) => {
        try {
          await runTriggerNow('lead_created', {
            id: row.id,
            email: row.email,
            title: row.title,
            tags: row.tags,
            assignedTo: row.assignedTo,
          });
        } catch (err) {
          console.error('[tasks.bulkCreate] runTriggerNow(lead_created) failed:', safeErr(err));
        }
      }, { sequenciais: 200, concorrencia: 10, orcamentoMs: 40_000 });
      if (r.naoExecutados.length > 0) {
        console.warn(`[tasks.bulkCreate] orçamento de tempo esgotado: ${r.naoExecutados.length} automações lead_created não rodaram (ids ${r.naoExecutados.slice(0, 20).map(t => t.id).join(',')}...)`);
      }

      // `length` mantém compatibilidade com o front antigo (que lia `created.length` do array).
      // `rows - created` = quem outra importação gravou entre a checagem e o INSERT.
      return { created, length: created.length, duplicadas: duplicadas + rows.length - created.length, documentosInvalidos };
    }),

  // Reatribuição em massa (usada pelo botão "Designar" da seleção múltipla).
  // Diferente de `update`, esta ação só toca assignedTo — não mexe em
  // email/tags/notes, então nenhuma das trilhas de automação de `update`
  // (email confirmado, tag_added) se aplica aqui. Por isso um endpoint dedicado
  // e simples (1 UPDATE com inArray) é suficiente, em vez de generalizar todo
  // o `update` complexo para lote.
  bulkAssign: protectedProcedure
    .input(z.object({
      ids: z.array(z.number()).min(1).max(2000),
      assignedTo: z.string().trim().min(1),
    }))
    .mutation(async ({ input, ctx }) => {
      const assignedTo = await resolveAssignee(input.assignedTo);
      const ownerFilter = ctx.user.role === 'admin'
        ? inArray(tasks.id, input.ids)
        : and(inArray(tasks.id, input.ids), await userTaskFilter(ctx.user.id, ctx.user.name ?? ''));
      const updated = await db.update(tasks)
        .set({ assignedTo, updatedAt: new Date() })
        .where(ownerFilter)
        .returning({ id: tasks.id });
      return { updated: updated.length };
    }),

  update: protectedProcedure
    .input(z.object({
      id: z.number(),
      title: z.string().trim().min(1, 'Título não pode ficar vazio').max(500).optional(),
      description: z.string().max(2000).optional(),
      notes: z.string().max(5000).optional(),
      // Sinal explícito de que o usuário apagou de propósito um texto que estava carregado. Sem ele,
      // `notes`/`description` vazios não sobrescrevem texto existente (ver server/lib/taskTextoVazio.ts).
      limparNotas: z.boolean().optional(),
      limparDescricao: z.boolean().optional(),
      email: z.string().email().max(200).optional().or(z.literal('')),
      tags: z.array(z.string()).optional(),
      reminderDate: z.date().optional().nullable(),
      reminderEnabled: z.boolean().optional(),
      priority: z.enum(['low', 'medium', 'high']).optional(),
      assignedTo: z.string().trim().optional(),
      status: z.enum(['pending', 'completed', 'cancelled']).optional(),
      // Quando o atendente edita o e-mail para um novo valor, o front envia
      // `emailConfirmed: true` (e-mail digitado = confirmado). Em saves que não
      // mexem no e-mail, o campo vem `undefined` e a confirmação não é tocada.
      emailConfirmed: z.boolean().optional(),
    }))
    .mutation(async ({ input, ctx }) => {
      const { id, emailConfirmed, limparNotas, limparDescricao, ...data } = input;
      const ownerFilter = ctx.user.role === 'admin'
        ? eq(tasks.id, id)
        : and(eq(tasks.id, id), await userTaskFilter(ctx.user.id, ctx.user.name ?? ''));
      // "" sem sinal explícito não apaga texto existente: o campo é ignorado (cliente que não carregou a tarefa).
      if (data.notes === '' || data.description === '') {
        const [atual] = await db.select({ notes: tasks.notes, description: tasks.description }).from(tasks).where(ownerFilter).limit(1);
        for (const campo of camposVaziosParaIgnorar({ notes: data.notes, description: data.description, limparNotas, limparDescricao }, atual)) {
          delete data[campo];
        }
      }
      // Mark real contact: attendant manually saved notes (>15 chars = real annotation)
      const now = new Date();
      const setData: Record<string, any> = { ...data, updatedAt: now };
      // assignedTo vazio = tarefa sem responsável (null), nunca a string vazia
      if (data.assignedTo !== undefined) {
        setData.assignedTo = data.assignedTo || null;
        if (data.assignedTo) {
          // A tela reenvia o responsável atual em todo save: só valida (e normaliza) quando mudou,
          // senão uma tarefa antiga com nome fora do cadastro ficaria impossível de editar.
          const [atual] = await db.select({ assignedTo: tasks.assignedTo }).from(tasks).where(ownerFilter).limit(1);
          if ((atual?.assignedTo ?? '').trim().toLowerCase() !== data.assignedTo.trim().toLowerCase()) {
            setData.assignedTo = await resolveAssignee(data.assignedTo);
          }
        }
      }
      let confirmedNow = false;
      if (data.email !== undefined) {
        const newEmail = data.email ? data.email.toLowerCase().trim() : null;
        setData.email = newEmail;
        if (!newEmail) {
          // E-mail removido → deixa de ser confirmado.
          setData.emailConfirmed = false;
          setData.emailConfirmedAt = null;
          setData.emailConfirmedBy = null;
        } else if (emailConfirmed === true) {
          setData.emailConfirmed = true;
          setData.emailConfirmedAt = now;
          setData.emailConfirmedBy = ctx.user.name ?? ctx.user.email;
          confirmedNow = true;
        } else if (emailConfirmed === false) {
          setData.emailConfirmed = false;
          setData.emailConfirmedAt = null;
          setData.emailConfirmedBy = null;
        }
        // emailConfirmed === undefined → e-mail inalterado: não mexe na confirmação.
      }
      // Uma leitura só do registro atual: serve ao contato (notas mudaram?) e ao telefone.
      if (data.title !== undefined || data.notes !== undefined) {
        const [cur] = await db.select({ phone: tasks.phone, title: tasks.title, notes: tasks.notes }).from(tasks).where(ownerFilter).limit(1);
        if (cur && data.notes !== undefined && isNewContact(cur.notes, data.notes)) {
          setData.lastContactedAt = now;
          setData.contactCount = sql`${tasks.contactCount} + 1`;
        }
        // Telefone digitado depois da criação (título/anotações): preenche a coluna `phone` se estiver
        // vazia, para o Buscador, o dedupe e o botão de WhatsApp enxergarem o número.
        if (cur && !normalizeBrPhone(cur.phone)) {
          const found = phoneOfTask({ title: data.title ?? cur.title, notes: data.notes ?? cur.notes });
          if (found) setData.phone = found;
        }
      }
      const needsPrev = data.email !== undefined || data.tags !== undefined;
      let oldEmail: string | null = null;
      let oldTags: string[] = [];
      if (needsPrev) {
        const [prev] = await db.select({ email: tasks.email, tags: tasks.tags }).from(tasks).where(ownerFilter).limit(1);
        oldEmail = prev?.email?.toLowerCase().trim() ?? null;
        oldTags = prev?.tags ?? [];
      }

      // Mesma tag "Email Confirmado" sincronizada em tasks.confirmEmail — aqui
      // cobre o caso de o atendente confirmar implicitamente ao digitar um e-mail novo.
      if ('emailConfirmed' in setData) {
        const baseTags: string[] = setData.tags !== undefined ? setData.tags : oldTags;
        setData.tags = setData.emailConfirmed
          ? (baseTags.includes(EMAIL_CONFIRMED_TAG) ? baseTags : [...baseTags, EMAIL_CONFIRMED_TAG])
          : baseTags.filter((t: string) => t !== EMAIL_CONFIRMED_TAG);
      }

      const [updated] = await db
        .update(tasks)
        .set(setData)
        .where(ownerFilter)
        .returning();
      if (!updated) throw new TRPCError({ code: 'FORBIDDEN', message: 'Tarefa não encontrada ou sem permissão' });

      if (oldEmail && oldEmail !== (updated.email?.toLowerCase().trim() ?? null)) {
        try {
          await cancelAllEnrollments(oldEmail);
        } catch (err) {
          console.error('[tasks.update] cancelAllEnrollments for old email failed:', safeErr(err));
        }
      }

      if (confirmedNow && updated.email) {
        try {
          await runTriggerNow('lead_created', {
            id: updated.id, email: updated.email, title: updated.title, tags: updated.tags, assignedTo: updated.assignedTo,
          });
        } catch (err) {
          console.error('[tasks.update] runTriggerNow(lead_created) failed:', safeErr(err));
        }
      }

      if (data.tags && updated.email) {
        const newTags = updated.tags ?? [];
        const addedTags = newTags.filter(t => !oldTags.includes(t));
        for (const tag of addedTags) {
          try {
            await runTriggerNow('tag_added', {
              id: updated.id, email: updated.email, title: updated.title, tags: updated.tags, assignedTo: updated.assignedTo,
            }, { addedTag: tag });
          } catch (err) {
            console.error(`[tasks.update] runTriggerNow(tag_added, ${tag}) failed:`, safeErr(err));
          }
        }
      }
      let burstWarning = false;
      let burstCount = 0;
      if (ctx.user.role !== 'admin' && setData.lastContactedAt) {
        const tenMinAgo = new Date(now.getTime() - 10 * 60 * 1000);
        const [burstRow] = await db.select({ cnt: count() })
          .from(tasks)
          .where(and(eq(tasks.userId, ctx.user.id), isNotNull(tasks.lastContactedAt), gte(tasks.lastContactedAt, tenMinAgo)));
        burstCount = Number(burstRow?.cnt ?? 0);
        burstWarning = burstCount >= 10;
      }
      return { ...updated, burstWarning, burstCount };
    }),

  // Confirma manualmente o e-mail de uma tarefa (sem alterar o valor) — usado para
  // liberar e-mails IMPORTADOS, que começam não-confirmados. Só após isso o e-mail
  // pode ser usado em campanhas/sequências/automações.
  confirmEmail: protectedProcedure
    .input(z.object({ id: z.number(), confirmed: z.boolean().optional().default(true) }))
    .mutation(async ({ input, ctx }) => {
      const ownerFilter = ctx.user.role === 'admin'
        ? eq(tasks.id, input.id)
        : and(eq(tasks.id, input.id), await userTaskFilter(ctx.user.id, ctx.user.name ?? ''));

      const [task] = await db.select({ id: tasks.id, email: tasks.email, tags: tasks.tags }).from(tasks).where(ownerFilter).limit(1);
      if (!task) throw new TRPCError({ code: 'NOT_FOUND', message: 'Tarefa não encontrada ou sem permissão' });
      if (input.confirmed && !task.email) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'Esta tarefa não tem e-mail para confirmar' });
      }

      // Aplica/remove a tag "Email Confirmado" junto com o flag, para permitir
      // filtrar tarefas por confirmação de e-mail via o filtro de tags já existente.
      const currentTags = task.tags ?? [];
      const newTags = input.confirmed
        ? (currentTags.includes(EMAIL_CONFIRMED_TAG) ? currentTags : [...currentTags, EMAIL_CONFIRMED_TAG])
        : currentTags.filter(t => t !== EMAIL_CONFIRMED_TAG);

      const now = new Date();
      const [updated] = await db.update(tasks)
        .set(input.confirmed
          ? { emailConfirmed: true, emailConfirmedAt: now, emailConfirmedBy: ctx.user.name ?? ctx.user.email, updatedAt: now, tags: newTags }
          : { emailConfirmed: false, emailConfirmedAt: null, emailConfirmedBy: null, updatedAt: now, tags: newTags })
        .where(ownerFilter)
        .returning();

      // Ao desconfirmar, o lead deixa de ser elegível: cancela as sequências pendentes
      // (mesmo cancelamento que update/delete já fazem), senão elas seguiriam enviando.
      if (!input.confirmed && task.email) {
        try {
          await cancelAllEnrollments(task.email);
        } catch (err) {
          console.error('[tasks.confirmEmail] cancelAllEnrollments failed:', safeErr(err));
        }
      }

      // Ao confirmar, o lead "entra" de fato no marketing → dispara a automação
      // "lead criado" (idempotente, seguro re-disparar).
      if (input.confirmed && updated?.email) {
        const taskPayload = { id: updated.id, email: updated.email, title: updated.title, tags: updated.tags, assignedTo: updated.assignedTo };
        try { await runTriggerNow('lead_created', taskPayload); } catch (err) {
          console.error('[tasks.confirmEmail] runTriggerNow(lead_created) failed:', safeErr(err));
        }
        try { await runTriggerNow('email_confirmed', taskPayload); } catch (err) {
          console.error('[tasks.confirmEmail] runTriggerNow(email_confirmed) failed:', safeErr(err));
        }
      }

      return updated;
    }),

  // Extensão Vita Zap: o atendente digita/salva o e-mail do lead no WhatsApp. DECISÃO DO DONO: digitar e salvar
  // é a confirmação (emailConfirmed=true + tag "Email Confirmado", como confirmEmail), com nota datada.
  // Dono: admin em qualquer tarefa; os demais só nos leads próprios (meusLeadsFilter, o mesmo do findForWhatsapp).
  // Não conta como contato (não mexe em lastContactedAt/contactCount).
  setEmailFromWhatsapp: protectedProcedure
    .input(emailDoWhatsappInput)
    .mutation(async ({ input, ctx }) => {
      const ownerFilter = ctx.user.role === 'admin'
        ? eq(tasks.id, input.taskId)
        : and(eq(tasks.id, input.taskId), await meusLeadsFilter(ctx.user.id, ctx.user.name ?? ''));
      const [task] = await db.select().from(tasks).where(ownerFilter).limit(1);
      if (!task) throw new TRPCError({ code: 'NOT_FOUND', message: 'Tarefa não encontrada ou sem permissão' });

      const plano = planejarEmail(task, input.email, new Date(), ctx.user.name ?? ctx.user.email);
      if (!plano.mudou) return task;

      const [updated] = await db.update(tasks).set(plano.set).where(ownerFilter).returning();
      if (!updated) throw new TRPCError({ code: 'NOT_FOUND', message: 'Tarefa não encontrada ou sem permissão' });

      // Trocou de e-mail: as sequências pendentes do antigo não podem continuar.
      if (plano.emailAnterior && plano.emailAnterior !== input.email) {
        try { await cancelAllEnrollments(plano.emailAnterior); } catch (err) {
          console.error('[tasks.setEmailFromWhatsapp] cancelAllEnrollments failed:', safeErr(err));
        }
      }
      const payload = { id: updated.id, email: input.email, title: updated.title, tags: updated.tags, assignedTo: updated.assignedTo };
      try { await runTriggerNow('lead_created', payload); } catch (err) {
        console.error('[tasks.setEmailFromWhatsapp] runTriggerNow(lead_created) failed:', safeErr(err));
      }
      try { await runTriggerNow('email_confirmed', payload); } catch (err) {
        console.error('[tasks.setEmailFromWhatsapp] runTriggerNow(email_confirmed) failed:', safeErr(err));
      }
      return updated;
    }),

  // Marca/desmarca o lead como cliente ativo (conversão). Não altera status do lembrete —
  // lembretes continuam recorrentes; isto é apenas um marco de negócio (virou venda).
  toggleConverted: protectedProcedure
    .input(z.object({
      id: z.number(),
      converted: z.boolean(),
      orderValue: z.number().min(0).max(999999.99).optional(),
      orderId: z.string().max(100).optional(),
    }))
    .mutation(async ({ input, ctx }) => {
      const ownerFilter = ctx.user.role === 'admin'
        ? eq(tasks.id, input.id)
        : and(eq(tasks.id, input.id), await userTaskFilter(ctx.user.id, ctx.user.name ?? ''));

      // Leitura já com ownerFilter: atendente não lê/regrava tags de tarefa alheia
      const [existing] = await db.select({ tags: tasks.tags, convertedAt: tasks.convertedAt })
        .from(tasks).where(ownerFilter).limit(1);
      if (!existing) throw new TRPCError({ code: 'FORBIDDEN', message: 'Tarefa não encontrada ou sem permissão' });
      const currentTags = existing.tags ?? [];
      const newTags = input.converted
        ? etiquetasAoConverter(currentTags) // 'ativo' entra e 'Acompanhar' (extensão Vita Zap) sai na mesma gravação
        : currentTags.filter(t => t !== 'ativo');
      const alreadyConverted = !!existing.convertedAt;

      const setData: Record<string, any> = {
        updatedAt: new Date(),
        tags: newTags,
      };
      if (input.converted) {
        // Já convertida: não regrava convertedAt (mantém a data original). Só atualiza valor/pedido.
        if (!alreadyConverted) setData.convertedAt = new Date();
        if (input.orderValue !== undefined) setData.orderValue = input.orderValue.toFixed(2);
        if (input.orderId !== undefined) setData.orderId = input.orderId;
      } else {
        setData.convertedAt = null;
        setData.orderValue = null;
        setData.orderId = null;
      }

      // Não convertida → convertida: UPDATE condicional (converted_at IS NULL). Num clique
      // duplo só uma das requisições "vira" a conversão e dispara lead_converted.
      const becomingConverted = input.converted && !alreadyConverted;
      const [updated] = await db.update(tasks)
        .set(setData)
        .where(becomingConverted ? and(ownerFilter, isNull(tasks.convertedAt)) : ownerFilter)
        .returning();
      if (!updated) {
        const [current] = await db.select().from(tasks).where(ownerFilter).limit(1);
        if (!current) throw new TRPCError({ code: 'FORBIDDEN', message: 'Tarefa não encontrada ou sem permissão' });
        return current; // perdeu a corrida: a outra requisição já converteu e disparou a automação
      }

      if (becomingConverted && updated.email) {
        try {
          await runTriggerNow('lead_converted', {
            id: updated.id,
            email: updated.email,
            title: updated.title,
            tags: updated.tags,
            assignedTo: updated.assignedTo,
          });
        } catch (err) {
          console.error('[tasks.toggleConverted] runTriggerNow(lead_converted) failed:', safeErr(err));
        }
      }

      return updated;
    }),

  delete: protectedProcedure
    .input(z.object({
      id: z.number(),
      reason: z.string().max(500).optional().default('Não informado'),
    }))
    .mutation(async ({ input, ctx }) => {
      const ownerFilter = ctx.user.role === 'admin'
        ? eq(tasks.id, input.id)
        : and(eq(tasks.id, input.id), await userTaskFilter(ctx.user.id, ctx.user.name ?? ''));

      const [task] = await db.select({ id: tasks.id, title: tasks.title, notes: tasks.notes, cnpj: tasks.cnpj, phone: tasks.phone, email: tasks.email })
        .from(tasks).where(ownerFilter).limit(1);
      if (!task) throw new TRPCError({ code: 'NOT_FOUND', message: 'Tarefa não encontrada ou sem permissão' });

      await db.insert(taskDeletionLogs).values({
        taskId: task.id,
        taskTitle: task.title,
        taskNotes: task.notes ?? null,
        deletedByUserId: ctx.user.id,
        deletedByName: ctx.user.name ?? ctx.user.email,
        reason: input.reason,
        reviewedByAdmin: ctx.user.role === 'admin',
        cnpj: task.cnpj,
        phone: task.phone,
      });

      // Lead excluído não pode continuar recebendo sequência de e-mail (mesmo cancelamento do update).
      if (task.email) {
        try {
          await cancelAllEnrollments(task.email);
        } catch (err) {
          console.error('[tasks.delete] cancelAllEnrollments failed:', safeErr(err));
        }
      }

      await db.delete(tasks).where(eq(tasks.id, task.id));
      return { ok: true };
    }),

  deleteMany: protectedProcedure
    .input(z.object({
      ids: z.array(z.number()).min(1).max(2000),
      reason: z.string().max(500).optional().default('Não informado'),
    }))
    .mutation(async ({ input, ctx }) => {
      const ownerFilter = ctx.user.role === 'admin'
        ? inArray(tasks.id, input.ids)
        : and(inArray(tasks.id, input.ids), await userTaskFilter(ctx.user.id, ctx.user.name ?? ''));

      const found = await db.select({ id: tasks.id, title: tasks.title, notes: tasks.notes, cnpj: tasks.cnpj, phone: tasks.phone, email: tasks.email })
        .from(tasks).where(ownerFilter);
      if (found.length === 0) throw new TRPCError({ code: 'NOT_FOUND', message: 'Nenhuma tarefa encontrada ou sem permissão' });

      const emails = [...new Set(found.map(t => t.email?.toLowerCase().trim()).filter((e): e is string => !!e))];
      for (const email of emails) {
        try {
          await cancelAllEnrollments(email);
        } catch (err) {
          console.error('[tasks.deleteMany] cancelAllEnrollments failed:', safeErr(err));
        }
      }

      // Apaga PRIMEIRO e loga só o que este pedido de fato apagou (DELETE ... RETURNING): duas chamadas
      // simultâneas não geram log em dobro, e um log nunca descreve uma tarefa que continua existindo.
      const apagadas = await db.delete(tasks).where(inArray(tasks.id, found.map(t => t.id)))
        .returning({ id: tasks.id, title: tasks.title, notes: tasks.notes, cnpj: tasks.cnpj, phone: tasks.phone });
      if (apagadas.length > 0) {
        try {
          await db.insert(taskDeletionLogs).values(apagadas.map(t => ({
            taskId: t.id,
            taskTitle: t.title,
            taskNotes: t.notes ?? null,
            deletedByUserId: ctx.user.id,
            deletedByName: ctx.user.name ?? ctx.user.email,
            reason: input.reason,
            reviewedByAdmin: ctx.user.role === 'admin',
            cnpj: t.cnpj,
            phone: t.phone,
          })));
        } catch (err) {
          // A exclusão já aconteceu; sem o log a revisão do admin perde a linha — fica registrado com os ids.
          console.error('[tasks.deleteMany] log de exclusão falhou (tarefas já apagadas, ids):', apagadas.map(a => a.id).join(','), safeErr(err));
        }
      }
      return { ok: true, count: apagadas.length };
    }),

  // Verifica, antes de importar, quais CNPJs/telefones já correspondem a uma tarefa
  // excluída anteriormente (task_deletion_logs) — usado para não reimportar leads
  // que um atendente já removeu.
  checkCancelledMatches: protectedProcedure
    .input(z.object({
      items: z.array(z.object({ cnpj: z.string().optional(), phone: z.string().optional() })).max(2000),
    }))
    .query(async ({ input }) => {
      const cnpjs = [...new Set(input.items.map(i => normalizeCnpj(i.cnpj)).filter((v): v is string => !!v))];
      const phones = [...new Set(input.items.map(i => normalizePhone(i.phone)).filter((v): v is string => !!v))];
      if (cnpjs.length === 0 && phones.length === 0) return { cnpjs: [], phones: [] };

      const conditions: SQL<unknown>[] = [];
      if (cnpjs.length) conditions.push(inArray(taskDeletionLogs.cnpj, cnpjs));
      if (phones.length) conditions.push(inArray(taskDeletionLogs.phone, phones));

      const rows = await db.select({ cnpj: taskDeletionLogs.cnpj, phone: taskDeletionLogs.phone })
        .from(taskDeletionLogs)
        .where(or(...conditions));

      return {
        cnpjs: [...new Set(rows.map(r => r.cnpj).filter((v): v is string => !!v))],
        phones: [...new Set(rows.map(r => r.phone).filter((v): v is string => !!v))],
      };
    }),

  // Admin: list pending deletion log reviews
  deletionLogs: adminProcedure
    .input(z.object({ onlyUnreviewed: z.boolean().optional().default(true) }).optional())
    .query(async ({ input }) => {
      const filter = input?.onlyUnreviewed !== false
        ? eq(taskDeletionLogs.reviewedByAdmin, false)
        : undefined;
      return db.select().from(taskDeletionLogs)
        .where(filter)
        .orderBy(desc(taskDeletionLogs.createdAt))
        .limit(100);
    }),

  // Admin: mark a deletion log as reviewed
  markDeletionReviewed: adminProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input }) => {
      await db.update(taskDeletionLogs)
        .set({ reviewedByAdmin: true })
        .where(eq(taskDeletionLogs.id, input.id));
      return { ok: true };
    }),

  fraudAlerts: protectedProcedure.query(async ({ ctx }) => {
    if (ctx.user.role !== 'admin') throw new TRPCError({ code: 'FORBIDDEN' });
    const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000);
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
    const [burstRows, hourRows, allSellers] = await Promise.all([
      db.select({ userId: tasks.userId, cnt: count() }).from(tasks)
        .where(and(isNotNull(tasks.lastContactedAt), gte(tasks.lastContactedAt, tenMinAgo)))
        .groupBy(tasks.userId),
      db.select({ userId: tasks.userId, cnt: count() }).from(tasks)
        .where(and(isNotNull(tasks.lastContactedAt), gte(tasks.lastContactedAt, oneHourAgo)))
        .groupBy(tasks.userId),
      db.select({ name: sellers.name, userId: sellers.userId }).from(sellers),
    ]);
    const alerts: { sellerName: string; type: string; message: string; severity: 'high' | 'medium'; count: number }[] = [];
    for (const row of burstRows) {
      if (Number(row.cnt) >= 10) {
        const seller = allSellers.find(s => s.userId === row.userId);
        if (seller) alerts.push({ sellerName: seller.name, type: 'burst', message: `${row.cnt} contatos em menos de 10 minutos`, severity: 'high', count: Number(row.cnt) });
      }
    }
    for (const row of hourRows) {
      if (Number(row.cnt) >= 45) {
        const seller = allSellers.find(s => s.userId === row.userId);
        if (seller && !alerts.some(a => a.sellerName === seller.name)) {
          alerts.push({ sellerName: seller.name, type: 'burst_hour', message: `${row.cnt} contatos em menos de 1 hora`, severity: 'medium', count: Number(row.cnt) });
        }
      }
    }
    return alerts;
  }),

  reminders: protectedProcedure
    // `meus: true` (extensão Vita Zap): só os lembretes do próprio atendente, mesmo sendo admin.
    .input(z.object({ meus: z.boolean().optional() }).optional())
    .query(async ({ ctx, input }) => {
    // Só o que as notificações e o painel usam: pendentes, com lembrete ligado (nulo conta como ligado), de ontem
    // até +7 dias. A janela de cima impede que o limit(300) corte lembretes próximos por causa de datas distantes.
    const { de: yesterday, ate: ateData } = janelaLembretes(new Date());
    const filtroLembrete = and(
      isNotNull(tasks.reminderDate), gte(tasks.reminderDate, yesterday), lte(tasks.reminderDate, ateData),
      eq(tasks.status, 'pending'), sql`${tasks.reminderEnabled} IS DISTINCT FROM false`,
    );
    const reminderFields = {
      id: tasks.id, title: tasks.title, reminderDate: tasks.reminderDate,
      reminderEnabled: tasks.reminderEnabled, status: tasks.status,
      // Truncated: only used for short notification bodies, no need for the full text.
      notes: sql<string | null>`substring(${tasks.notes}, 1, 300)`,
      assignedTo: tasks.assignedTo,
      // Telefone: a extensão Vita Zap abre a conversa do WhatsApp por ele ao clicar no lembrete.
      phone: tasks.phone,
    };
    if (input?.meus) {
      // Extensão: só os do próprio atendente, mas inclui os vencidos antigos (até 180 dias), que ficavam
      // invisíveis com a janela de ontem. Os já vencidos há tempo não geram notificação na extensão.
      const { de: desdeMeus } = janelaLembretesMeus(new Date());
      const filtroMeus = and(
        isNotNull(tasks.reminderDate), gte(tasks.reminderDate, desdeMeus), lte(tasks.reminderDate, ateData),
        eq(tasks.status, 'pending'), sql`${tasks.reminderEnabled} IS DISTINCT FROM false`,
      );
      return db.select(reminderFields).from(tasks)
        .where(and(await meusLeadsFilter(ctx.user.id, ctx.user.name ?? ''), filtroMeus))
        .orderBy(asc(tasks.reminderDate))
        .limit(500);
    }
    if (ctx.user.role === 'admin') {
      return db.select(reminderFields).from(tasks)
        .where(filtroLembrete)
        .orderBy(asc(tasks.reminderDate))
        .limit(300);
    }
    const filter = await userTaskFilter(ctx.user.id, ctx.user.name ?? '');
    return db.select(reminderFields).from(tasks)
      .where(and(filter, filtroLembrete))
      .orderBy(asc(tasks.reminderDate))
      .limit(300);
  }),
});
