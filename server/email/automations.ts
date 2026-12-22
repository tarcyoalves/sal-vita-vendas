/**
 * E-mail Marketing Fase 2 — Automações.
 *
 * Funções puras chamadas tanto pelas mutations de `tasks` (lead_created,
 * lead_converted) quanto pelo cron diário (inactive_days). Todas são
 * defensivas: erros são logados e nunca propagados, pois o fluxo principal
 * (criar/atualizar uma task) nunca deve quebrar por causa de automações de
 * e-mail.
 */

import { safeErr, maskEmail, redact } from '../lib/logSafe';
import crypto from 'crypto';
import { and, eq, isNull, isNotNull, ne, or, sql, lte, lt, asc, inArray } from 'drizzle-orm';
import { db } from '../db';
import {
  automationRules, emailSequenceSteps, emailSequenceEnrollments, emailSequenceSends,
  emailCampaignRecipients, emailSuppressions, emailEvents, tasks, emailSequences, sellers,
} from '../db/schema';
import {
  computeNextSendAt, reserveSendQuota, refundDailyQuota, sendBatch, layout, enrollmentEngagementBatch,
  conditionMet, renderSignature, renderTemplate as renderMktTemplate, renderTemplateHtml as renderMktTemplateHtml, type BatchMessage,
} from './marketing';
import { isEmailOverCapped } from './frequency';

export type TriggerType = 'lead_created' | 'lead_converted' | 'inactive_days' | 'tag_added' | 'email_confirmed' | 'sequence_completed';

interface TriggerTask {
  id: number;
  email: string | null | undefined;
  title: string;
  tags?: string[] | null;
  assignedTo?: string | null;
}

// Tasks are titled "NOME - EMPRESA - telefone - email - cidade - UF" — use the
// first segment as the recipient's display name (same convention as emailMarketing.ts).
function firstPart(title: string): string {
  return (title.split(' - ')[0] || title).trim();
}

/**
 * Inscreve um e-mail numa sequência. Permite o mesmo e-mail na mesma sequência
 * se vier de tarefas diferentes (atendentes distintos trabalhando o mesmo lead).
 * Duplicata = mesmo (sequenceId, email, taskId) com status ativo.
 */
export async function enrollInSequence(
  sequenceId: number,
  opts: { email: string; name?: string | null; replyTo?: string | null; taskId?: number | null },
): Promise<{ enrolled: boolean; reason?: string }> {
  try {
    const email = opts.email.toLowerCase().trim();
    if (!email) return { enrolled: false, reason: 'empty_email' };

    const [suppressed] = await db.select({ email: emailSuppressions.email })
      .from(emailSuppressions).where(eq(emailSuppressions.email, email)).limit(1);
    if (suppressed) {
      console.log(`[enrollInSequence] SKIPPED ${maskEmail(email)}: suppressed`);
      return { enrolled: false, reason: 'suppressed' };
    }

    // Controle de frequência: não inscreve quem já atingiu o teto na janela.
    if (await isEmailOverCapped(email)) {
      console.log(`[enrollInSequence] SKIPPED ${maskEmail(email)}: frequency cap`);
      return { enrolled: false, reason: 'frequency_cap' };
    }

    const steps = await db.select({ delayDays: emailSequenceSteps.delayDays })
      .from(emailSequenceSteps)
      .where(eq(emailSequenceSteps.sequenceId, sequenceId))
      .orderBy(emailSequenceSteps.stepOrder);
    if (steps.length === 0) {
      console.log(`[enrollInSequence] SKIPPED ${maskEmail(email)}: sequence ${sequenceId} has 0 steps`);
      return { enrolled: false, reason: 'no_steps' };
    }

    // Check for existing active enrollment for same sequence + email + task
    const dupConditions = [
      eq(emailSequenceEnrollments.sequenceId, sequenceId),
      eq(emailSequenceEnrollments.email, email),
      eq(emailSequenceEnrollments.status, 'active'),
    ];
    if (opts.taskId) {
      dupConditions.push(eq(emailSequenceEnrollments.taskId, opts.taskId));
    }
    const [existing] = await db.select({ id: emailSequenceEnrollments.id })
      .from(emailSequenceEnrollments)
      .where(and(...dupConditions))
      .limit(1);
    if (existing) {
      console.log(`[enrollInSequence] SKIPPED ${maskEmail(email)}: duplicate (already active in sequence ${sequenceId} for task ${opts.taskId})`);
      return { enrolled: false, reason: 'duplicate' };
    }

    const enrolledAt = new Date();
    const nextSendAt = computeNextSendAt(enrolledAt, steps, 0);

    const [inserted] = await db.insert(emailSequenceEnrollments).values({
      sequenceId,
      email,
      name: opts.name ?? null,
      replyTo: opts.replyTo ?? null,
      taskId: opts.taskId ?? null,
      currentStep: 0,
      status: 'active',
      unsubToken: crypto.randomUUID(),
      enrolledAt,
      nextSendAt,
      cycleStartedAt: enrolledAt,
    })
      // email_seq_enroll_unique_v2_idx (sequência, e-mail, tarefa): corrida ou reinscrição não duplica.
      .onConflictDoNothing()
      .returning({ id: emailSequenceEnrollments.id });
    if (!inserted) return { enrolled: false, reason: 'duplicate' };

    if (nextSendAt && nextSendAt <= new Date()) {
      await processSequenceEnrollments({ enrollmentIds: [inserted.id] });
    }

    console.log(`[enrollInSequence] OK ${maskEmail(email)}: enrolled in sequence ${sequenceId}`);
    return { enrolled: true };
  } catch (err) {
    console.error('[automations] enrollInSequence failed:', safeErr(err));
    return { enrolled: false, reason: 'error' };
  }
}

/** Adds `tag` to tasks.tags without duplicating it (no-op if already present). */
export async function addTagToTask(taskId: number, tag: string): Promise<void> {
  try {
    const cleanTag = tag.trim();
    if (!cleanTag) return;
    await db.update(tasks)
      .set({
        tags: sql`(
          SELECT array_agg(DISTINCT t) FROM unnest(${tasks.tags} || ARRAY[${cleanTag}]::text[]) AS t
        )`,
        updatedAt: new Date(),
      })
      .where(eq(tasks.id, taskId));
  } catch (err) {
    console.error('[automations] addTagToTask failed:', safeErr(err));
  }
}

/**
 * Runs automation rules for `triggerType` (lead_created | lead_converted) for
 * the given task. Looks up active rules of that trigger type and dispatches
 * the configured action (enroll_sequence | add_tag). Never throws.
 */
export async function runTriggerNow(
  triggerType: Exclude<TriggerType, 'inactive_days'>,
  task: TriggerTask,
  extra?: { addedTag?: string; completedSequenceId?: number },
): Promise<void> {
  try {
    if (!task.email) return;

    const rules = await db.select().from(automationRules)
      .where(and(eq(automationRules.triggerType, triggerType), eq(automationRules.active, true)));
    if (rules.length === 0) return;

    const email = task.email.toLowerCase().trim();
    const name = firstPart(task.title);
    const taskTags = task.tags ?? [];

    for (const rule of rules) {
      try {
        if (!matchesTagFilters(taskTags, rule.requiredTags, rule.excludedTags)) continue;

        const triggerConfig = JSON.parse(rule.triggerConfig || '{}') as { tag?: string; sequenceId?: number };

        if (triggerType === 'tag_added') {
          if (!triggerConfig.tag || triggerConfig.tag !== extra?.addedTag) continue;
        }
        if (triggerType === 'sequence_completed') {
          if (triggerConfig.sequenceId && triggerConfig.sequenceId !== extra?.completedSequenceId) continue;
        }

        const actionConfig = JSON.parse(rule.actionConfig || '{}') as { sequenceId?: number; tag?: string };
        if (rule.actionType === 'enroll_sequence' && actionConfig.sequenceId) {
          if (rule.cancelOtherSequences) {
            await cancelActiveEnrollments(email, actionConfig.sequenceId);
          }
          await enrollInSequence(actionConfig.sequenceId, {
            email, name, taskId: task.id,
          });
        } else if (rule.actionType === 'add_tag' && actionConfig.tag) {
          await addTagToTask(task.id, actionConfig.tag);
        }
      } catch (err) {
        console.error(`[automations] rule ${rule.id} (${rule.name}) failed:`, safeErr(err));
      }
    }
  } catch (err) {
    console.error('[automations] runTriggerNow failed:', safeErr(err));
  }
}

function matchesTagFilters(taskTags: string[], requiredTags?: string[] | null, excludedTags?: string[] | null): boolean {
  if (requiredTags?.length) {
    if (!requiredTags.every(t => taskTags.includes(t))) return false;
  }
  if (excludedTags?.length) {
    if (excludedTags.some(t => taskTags.includes(t))) return false;
  }
  return true;
}

export async function cancelAllEnrollments(email: string): Promise<void> {
  try {
    await db.update(emailSequenceEnrollments)
      .set({ status: 'cancelled', nextSendAt: null })
      .where(and(
        eq(emailSequenceEnrollments.email, email.toLowerCase().trim()),
        eq(emailSequenceEnrollments.status, 'active'),
      ));
  } catch (err) {
    console.error('[automations] cancelAllEnrollments failed:', safeErr(err));
  }
}

async function cancelActiveEnrollments(email: string, exceptSequenceId: number): Promise<void> {
  try {
    await db.update(emailSequenceEnrollments)
      .set({ status: 'cancelled', nextSendAt: null })
      .where(and(
        eq(emailSequenceEnrollments.email, email),
        eq(emailSequenceEnrollments.status, 'active'),
        ne(emailSequenceEnrollments.sequenceId, exceptSequenceId),
      ));
  } catch (err) {
    console.error('[automations] cancelActiveEnrollments failed:', safeErr(err));
  }
}

/**
 * Cron-only: evaluates active `inactive_days` automation rules and enrolls
 * eligible leads (email present, not converted, COALESCE(lastContactedAt,
 * createdAt) older than `days`, not suppressed) into the configured sequence.
 * Idempotent via UNIQUE(sequence_id, email) — re-running is safe.
 */
export async function evaluateInactiveDaysRules(): Promise<{ rulesEvaluated: number; enrolled: number }> {
  let enrolled = 0;
  let rulesEvaluated = 0;
  try {
    const rules = await db.select().from(automationRules)
      .where(and(eq(automationRules.triggerType, 'inactive_days'), eq(automationRules.active, true)));

    for (const rule of rules) {
      rulesEvaluated++;
      try {
        const triggerConfig = JSON.parse(rule.triggerConfig || '{}') as { days?: number };
        const actionConfig = JSON.parse(rule.actionConfig || '{}') as { sequenceId?: number; tag?: string };
        const days = triggerConfig.days;
        if (!days || days <= 0) continue;
        if (rule.actionType !== 'enroll_sequence' || !actionConfig.sequenceId) continue;

        const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

        const eligible = await db.select({
          id: tasks.id, email: tasks.email, title: tasks.title, tags: tasks.tags,
        }).from(tasks).where(and(
          isNotNull(tasks.email),
          ne(tasks.email, ''),
          eq(tasks.emailConfirmed, true),
          isNull(tasks.convertedAt),
          sql`COALESCE(${tasks.lastContactedAt}, ${tasks.createdAt}) < ${cutoff}`,
        )).limit(300);

        for (const t of eligible) {
          if (!t.email) continue;
          if (!matchesTagFilters(t.tags ?? [], rule.requiredTags, rule.excludedTags)) continue;
          if (rule.cancelOtherSequences) {
            await cancelActiveEnrollments(t.email, actionConfig.sequenceId!);
          }
          const result = await enrollInSequence(actionConfig.sequenceId, {
            email: t.email,
            name: firstPart(t.title),
            taskId: t.id,
          });
          if (result.enrolled) enrolled++;
        }
      } catch (err) {
        console.error(`[automations] inactive_days rule ${rule.id} (${rule.name}) failed:`, safeErr(err));
      }
    }
  } catch (err) {
    console.error('[automations] evaluateInactiveDaysRules failed:', safeErr(err));
  }
  return { rulesEvaluated, enrolled };
}

/**
 * E-mail Marketing Fase 3 — lead scoring.
 *
 * Resolves the `taskId` linked to a `messageId` (campaign recipient OR
 * sequence send → enrollment, same UNION used by `engagementByTaskIds`, but
 * in reverse: from message_id to task_id) and updates `tasks.lastEngagementAt`.
 * Clicks are a strong signal of interest: mark the task `hotLead`, raise its
 * `priority` to `high`, tag it with `🔥 quente`, and bring its `reminderDate`
 * to now if it's null or already past. Opens only update `lastEngagementAt`
 * (opens are noisy due to Apple Mail Privacy Protection).
 *
 * Never throws — fire-and-forget after the webhook already responded 200.
 */
// Janela de dedupe do lembrete de lead quente: no máximo um lembrete de clique
// a cada 48h por tarefa (cliques repetidos no intervalo são ignorados).
const HOT_LEAD_REMINDER_DEDUPE_MS = 48 * 60 * 60 * 1000;

/**
 * F4 — lembrete automático de lead quente para o atendente.
 *
 * Quando um clique marca/renova hotLead numa tarefa COM atendente (assignedTo)
 * e e-mail, cria um lembrete usando a MESMA infra que as telas do atendente
 * exibem: `tasks.reminderDate` + `tasks.reminderEnabled` (consumidos por
 * `tasks.reminders` → useReminderNotifications e o dashboard). O texto vai em
 * `tasks.notes` (prepend NÃO-destrutivo), que é exatamente o corpo mostrado na
 * notificação do lembrete.
 *
 * Barato e silencioso: uma ÚNICA UPDATE, com todo o gate (atendente + e-mail +
 * dedupe de 48h via `hotLeadReminderAt`) no WHERE — cliques repetidos casam 0
 * linhas e não fazem nada. O texto (empresa/nome) é montado direto em SQL a
 * partir do `title` ("NOME - EMPRESA - ..."), sem SELECT extra.
 */
async function createHotLeadReminder(taskId: number, now: Date): Promise<void> {
  try {
    const dedupeCutoff = new Date(now.getTime() - HOT_LEAD_REMINDER_DEDUPE_MS);
    await db.update(tasks)
      .set({
        reminderDate: now,          // "Ligar hoje": traz o lembrete para agora
        reminderEnabled: true,      // garante que a notificação dispare
        hotLeadReminderAt: now,     // marcador de dedupe
        notes: sql`'Lead quente: ' || COALESCE(NULLIF(split_part(${tasks.title}, ' - ', 2), ''), split_part(${tasks.title}, ' - ', 1)) || ' clicou num e-mail. Ligar hoje.' || E'\n\n' || COALESCE(${tasks.notes}, '')`,
        updatedAt: now,
      })
      .where(and(
        eq(tasks.id, taskId),
        isNotNull(tasks.assignedTo),
        ne(tasks.assignedTo, ''),
        isNotNull(tasks.email),
        ne(tasks.email, ''),
        or(isNull(tasks.hotLeadReminderAt), lt(tasks.hotLeadReminderAt, dedupeCutoff)),
      ));
  } catch (err) {
    console.error('[automations] createHotLeadReminder failed:', safeErr(err));
  }
}

export async function flagEngagementByMessageId(
  messageId: string,
  eventType: 'opened' | 'clicked',
): Promise<void> {
  try {
    if (!messageId) return;

    // Resolve taskId: campaign recipients first, then sequence sends → enrollments.
    const [campaignRow] = await db.select({ taskId: emailCampaignRecipients.taskId })
      .from(emailCampaignRecipients)
      .where(and(eq(emailCampaignRecipients.messageId, messageId), isNotNull(emailCampaignRecipients.taskId)))
      .limit(1);

    let taskId = campaignRow?.taskId ?? null;

    if (!taskId) {
      const [sequenceRow] = await db.select({ taskId: emailSequenceEnrollments.taskId })
        .from(emailSequenceSends)
        .innerJoin(emailSequenceEnrollments, eq(emailSequenceEnrollments.id, emailSequenceSends.enrollmentId))
        .where(and(eq(emailSequenceSends.messageId, messageId), isNotNull(emailSequenceEnrollments.taskId)))
        .limit(1);
      taskId = sequenceRow?.taskId ?? null;
    }

    if (!taskId) return; // standalone e-mail, not linked to a task

    const now = new Date();

    if (eventType === 'clicked') {
      await db.update(tasks)
        .set({
          hotLead: true,
          priority: 'high',
          lastEngagementAt: now,
          reminderDate: sql`CASE WHEN ${tasks.reminderDate} IS NULL OR ${tasks.reminderDate} <= ${now} THEN ${now} ELSE ${tasks.reminderDate} END`,
          updatedAt: now,
        })
        .where(eq(tasks.id, taskId));
      await addTagToTask(taskId, '🔥 quente');
      await createHotLeadReminder(taskId, now);
    } else {
      await db.update(tasks)
        .set({ lastEngagementAt: now, updatedAt: now })
        .where(eq(tasks.id, taskId));
    }
  } catch (err) {
    console.error('[automations] flagEngagementByMessageId failed:', safeErr(err));
  }
}

/** Tentativas por passo quando o provedor recusa (nada saiu). Esgotou: a inscrição é pausada. */
const MAX_SEND_ATTEMPTS = 3;
// ponytail: o cron é diário, então na prática o backoff vira "próxima execução".
const RETRY_BACKOFF_HOURS = [1, 6];

/**
 * 'retry'     = o provedor respondeu recusando (nada saiu), pode tentar de novo;
 * 'uncertain' = o e-mail pode ter saído (rede/timeout/gateway): nunca reenviar sozinho;
 * 'blocked'   = domínio bloqueado pelo dono: encerra a inscrição.
 */
export function classifySendError(error: string | undefined): 'retry' | 'uncertain' | 'blocked' {
  if (error === 'blocked_domain') return 'blocked';
  const status = Number(/_(\d{3})$/.exec(error ?? '')?.[1]);
  if (!status || status === 408 || status === 502 || status === 504) return 'uncertain';
  return 'retry';
}

// O número da tentativa fica no próprio texto de erro ("t2:resend_500"): sem coluna nova.
function attemptsOf(error: string | null | undefined): number {
  return Number(/^t(\d+):/.exec(error ?? '')?.[1] ?? 0);
}

/** 4xx (fora 429) pode ser UM destinatário ruim derrubando o lote: a nova tentativa vai sozinha. */
function needsIsolation(error: string | null | undefined): boolean {
  return /_4(?!29)\d\d$/.test(error ?? '');
}

/**
 * Compare-and-swap: só altera se a inscrição continua 'active' no passo que foi lido.
 * false = alguém cancelou/pausou/avançou no meio; a decisão dele vale.
 */
async function updateIfUnchanged(
  id: number,
  expectedStep: number,
  set: Partial<typeof emailSequenceEnrollments.$inferInsert>,
): Promise<boolean> {
  const rows = await db.update(emailSequenceEnrollments)
    .set({ ...set, updatedAt: new Date() })
    .where(and(
      eq(emailSequenceEnrollments.id, id),
      eq(emailSequenceEnrollments.status, 'active'),
      eq(emailSequenceEnrollments.currentStep, expectedStep),
    ))
    .returning({ id: emailSequenceEnrollments.id });
  return rows.length > 0;
}

export interface ProcessSequenceEnrollmentsResult {
  enrollmentsDue: number;
  sent: number;
  failed: number;
  completed: number;
  skipped: number;
  retried: number;
  quotaExhausted: boolean;
}

/**
 * Processa inscrições de sequência devidas (status='active' e nextSendAt <= now):
 * roda o skip-loop de condições de envio e, para os passos elegíveis, envia em
 * lote via pool de contas Resend, atualizando currentStep/nextSendAt/status e
 * registrando em email_sequence_sends.
 *
 * Usado (a) pelo cron diário, sem filtro — processa tudo que estiver devido —
 * e (b) por `enrollInSequence`, passando `enrollmentIds: [novaInscrição]`
 * quando o passo 0 tem delayDays = 0, para enviar o "Dia 0" imediatamente em
 * vez de esperar a próxima execução do cron.
 */
export async function processSequenceEnrollments(opts?: { enrollmentIds?: number[] }): Promise<ProcessSequenceEnrollmentsResult> {
  const result: ProcessSequenceEnrollmentsResult = {
    enrollmentsDue: 0, sent: 0, failed: 0, completed: 0, skipped: 0, retried: 0, quotaExhausted: false,
  };

  const now = new Date();
  const conditions = [
    eq(emailSequenceEnrollments.status, 'active'),
    isNotNull(emailSequenceEnrollments.nextSendAt),
    lte(emailSequenceEnrollments.nextSendAt, now),
  ];
  if (opts?.enrollmentIds) {
    if (opts.enrollmentIds.length === 0) return result;
    conditions.push(inArray(emailSequenceEnrollments.id, opts.enrollmentIds));
  }

  const dueEnrollments = await db.select().from(emailSequenceEnrollments)
    .where(and(...conditions))
    .orderBy(asc(emailSequenceEnrollments.nextSendAt))
    .limit(opts?.enrollmentIds ? opts.enrollmentIds.length : 300);
  result.enrollmentsDue = dueEnrollments.length;
  if (dueEnrollments.length === 0) return result;

  const sequenceIds = [...new Set(dueEnrollments.map(e => e.sequenceId))];
  const allSteps = await db.select().from(emailSequenceSteps)
    .where(inArray(emailSequenceSteps.sequenceId, sequenceIds))
    .orderBy(asc(emailSequenceSteps.stepOrder));
  const stepsBySequence = new Map<number, typeof allSteps>();
  for (const step of allSteps) {
    const list = stepsBySequence.get(step.sequenceId) ?? [];
    list.push(step);
    stepsBySequence.set(step.sequenceId, list);
  }

  const allSequences = await db.select().from(emailSequences)
    .where(inArray(emailSequences.id, sequenceIds));
  const sequenceById = new Map(allSequences.map(s => [s.id, s]));

  const unsubBase = process.env.PUBLIC_APP_URL ?? 'https://lembretes.salvitarn.com.br';

  const engMap = await enrollmentEngagementBatch(dueEnrollments.map(e => e.id));

  // Pre-load existing sends per enrollment+step for retry detection (single query).
  const enrollmentIds = dueEnrollments.map(e => e.id);

  // Claims abandonados ('sending' há mais de 1h: a execução morreu entre o claim e o
  // resultado). O e-mail PODE ter saído: vira 'uncertain' e a inscrição é pausada, sem
  // reenvio automático. Retomar a inscrição pula esse passo.
  const abandoned = await db.update(emailSequenceSends)
    .set({ status: 'uncertain', error: 'abandoned' })
    .where(and(
      inArray(emailSequenceSends.enrollmentId, enrollmentIds),
      eq(emailSequenceSends.status, 'sending'),
      lt(emailSequenceSends.sentAt, new Date(Date.now() - 60 * 60 * 1000)),
    ))
    .returning({ enrollmentId: emailSequenceSends.enrollmentId, stepId: emailSequenceSends.stepId });
  const pausedNow = new Set<number>();
  for (const a of abandoned) {
    const e = dueEnrollments.find(d => d.id === a.enrollmentId);
    if (!e || stepsBySequence.get(e.sequenceId)?.[e.currentStep]?.id !== a.stepId) continue;
    await updateIfUnchanged(e.id, e.currentStep, { status: 'paused' });
    pausedNow.add(e.id);
  }

  // Base time of each enrollment's CURRENT cycle. For recurring sequences
  // (repeat=true) this is bumped every time the loop restarts; sends from
  // earlier cycles (sentAt < cycleStart) must be ignored below, otherwise every
  // step of cycle 2+ looks "already sent" and the sequence stalls after the
  // first cycle.
  const cycleStartByEnrollment = new Map<number, number>();
  for (const e of dueEnrollments) {
    cycleStartByEnrollment.set(e.id, (e.cycleStartedAt ?? e.enrolledAt).getTime());
  }

  const allSends = await db.select({
    id: emailSequenceSends.id,
    error: emailSequenceSends.error,
    cycleStartedAt: emailSequenceSends.cycleStartedAt,
    enrollmentId: emailSequenceSends.enrollmentId,
    stepId: emailSequenceSends.stepId,
    status: emailSequenceSends.status,
    retryNumber: emailSequenceSends.retryNumber,
    messageId: emailSequenceSends.messageId,
    sentAt: emailSequenceSends.sentAt,
  }).from(emailSequenceSends)
    .where(inArray(emailSequenceSends.enrollmentId, enrollmentIds));
  const existingSends = allSends.filter(s => s.status === 'sent');

  // Linhas não entregues do ciclo atual (mesma chave do índice único de envios).
  const unsentByKey = new Map<string, typeof allSends[number]>();
  for (const s of allSends) {
    if (s.status === 'sent') continue;
    const cycleStart = cycleStartByEnrollment.get(s.enrollmentId);
    if (cycleStart === undefined || (s.cycleStartedAt ?? s.sentAt).getTime() < cycleStart) continue;
    unsentByKey.set(`${s.enrollmentId}:${s.stepId}:${s.retryNumber}`, s);
  }

  // Build map: enrollmentId → stepId → { maxRetryNumber, messageIds[] }.
  // Only sends belonging to the enrollment's current cycle are considered.
  const sendsByEnrollmentStep = new Map<string, { maxRetryNumber: number; messageIds: string[] }>();
  for (const s of existingSends) {
    const cycleStart = cycleStartByEnrollment.get(s.enrollmentId);
    if (cycleStart !== undefined && s.sentAt.getTime() < cycleStart) continue; // prior cycle — ignore
    const key = `${s.enrollmentId}:${s.stepId}`;
    const entry = sendsByEnrollmentStep.get(key) ?? { maxRetryNumber: -1, messageIds: [] };
    entry.maxRetryNumber = Math.max(entry.maxRetryNumber, s.retryNumber);
    if (s.messageId) entry.messageIds.push(s.messageId);
    sendsByEnrollmentStep.set(key, entry);
  }

  // Check which message_ids have 'opened' events (single query for all retry candidates).
  const allRetryMessageIds = [...new Set(existingSends.filter(s => s.messageId).map(s => s.messageId!))];
  const openedMessageIds = new Set<string>();
  if (allRetryMessageIds.length > 0) {
    const openRows = await db.select({ messageId: emailEvents.messageId })
      .from(emailEvents)
      .where(and(
        inArray(emailEvents.messageId, allRetryMessageIds),
        eq(emailEvents.eventType, 'opened'),
      ));
    for (const r of openRows) openedMessageIds.add(r.messageId);
  }

  type Enrollment = typeof dueEnrollments[number];
  type StepInfo = typeof allSteps[number];
  const sendable: {
    enrollment: Enrollment; step: StepInfo; retryNumber: number; subjectOverride?: string;
    failed?: typeof allSends[number];
  }[] = [];

  // Enfileira o envio, a menos que já exista uma linha não entregue que encerre o passo.
  // true = encerrado sem enviar ('uncertain' retomada por uma pessoa, ou 'skipped' órfã).
  const enqueue = (enrollment: Enrollment, step: StepInfo, retryNumber: number, subjectOverride?: string): boolean => {
    const row = unsentByKey.get(`${enrollment.id}:${step.id}:${retryNumber}`);
    if (row?.status === 'uncertain' || row?.status === 'skipped') return true;
    sendable.push({ enrollment, step, retryNumber, subjectOverride, failed: row?.status === 'failed' ? row : undefined });
    return false;
  };

  for (const original of dueEnrollments) {
    if (pausedNow.has(original.id)) continue;
    let enrollment: Enrollment = original;
    const steps = stepsBySequence.get(enrollment.sequenceId) ?? [];
    const seq = sequenceById.get(enrollment.sequenceId);

    for (let iter = 0; iter < 10; iter++) {
      const step = steps[enrollment.currentStep];

      if (!step) {
        if (seq?.repeat && seq.repeatIntervalDays) {
          const newCycleStart = new Date(now.getTime() + seq.repeatIntervalDays * 24 * 60 * 60 * 1000);
          const nextSendAt = computeNextSendAt(newCycleStart, steps, 0);
          const expected = enrollment.currentStep;
          enrollment = { ...enrollment, currentStep: 0, cycleStartedAt: newCycleStart, nextSendAt, status: 'active' };
          if (!await updateIfUnchanged(enrollment.id, expected, { currentStep: 0, cycleStartedAt: newCycleStart, nextSendAt })) break;
          continue;
        }
        if (!await updateIfUnchanged(enrollment.id, enrollment.currentStep, { status: 'completed', nextSendAt: null })) break;
        result.completed++;
        if (enrollment.taskId && enrollment.email) {
          try {
            const [taskData] = await db.select({ id: tasks.id, email: tasks.email, title: tasks.title, tags: tasks.tags, assignedTo: tasks.assignedTo })
              .from(tasks).where(eq(tasks.id, enrollment.taskId)).limit(1);
            if (taskData?.email) {
              await runTriggerNow('sequence_completed', taskData, { completedSequenceId: enrollment.sequenceId });
            }
          } catch (err) {
            console.error('[automations] sequence_completed trigger failed:', safeErr(err));
          }
        }
        break;
      }

      // Check if this step was already sent (retry scenario).
      const sendKey = `${enrollment.id}:${step.id}`;
      const priorSends = sendsByEnrollmentStep.get(sendKey);
      // Passo encerrado sem envio por aqui: o seguinte espera a própria data.
      let closedUnsent = false;

      if (priorSends && priorSends.maxRetryNumber >= 0) {
        // Step was already sent at least once. Evaluate retry logic.
        if (step.retryIfNotOpened) {
          const wasOpened = priorSends.messageIds.some(mid => openedMessageIds.has(mid));
          if (!wasOpened && priorSends.maxRetryNumber < step.maxRetries) {
            // Not opened + retries remaining → resend with incremented retry number.
            const retryNum = priorSends.maxRetryNumber + 1;
            if (!enqueue(enrollment, step, retryNum, step.retrySubject || undefined)) break;
            closedUnsent = true;
          }
        }
        // Opened, or max retries reached, or retry not enabled → advance to next step.
        const newCurrentStep = enrollment.currentStep + 1;
        const cycleStart = enrollment.cycleStartedAt ?? enrollment.enrolledAt;
        const nextSendAt = computeNextSendAt(cycleStart, steps, newCurrentStep);
        const newStatus = nextSendAt ? 'active' : 'completed';
        const expected = enrollment.currentStep;
        enrollment = { ...enrollment, currentStep: newCurrentStep, nextSendAt, status: newStatus };
        if (!await updateIfUnchanged(enrollment.id, expected, { currentStep: newCurrentStep, nextSendAt, status: newStatus })) break;
        if (newStatus === 'completed') { result.completed++; break; }
        if (closedUnsent && nextSendAt! > now) break;
        continue;
      }

      // First send of this step — evaluate send condition.
      const eng = engMap.get(enrollment.id) ?? { opened: false, clicked: false };
      if (conditionMet(step.sendCondition, eng)) {
        if (!enqueue(enrollment, step, 0)) break;
        closedUnsent = true;
      }

      // Condition not met (ou passo já encerrado sem envio) — skip this step.
      await db.insert(emailSequenceSends).values({
        enrollmentId: enrollment.id,
        stepId: step.id,
        status: 'skipped',
        messageId: null,
        retryNumber: 0,
        cycleStartedAt: enrollment.cycleStartedAt ?? enrollment.enrolledAt,
      }).onConflictDoNothing();
      result.skipped++;

      const newCurrentStep = enrollment.currentStep + 1;
      const cycleStart = enrollment.cycleStartedAt ?? enrollment.enrolledAt;
      const nextSendAt = computeNextSendAt(cycleStart, steps, newCurrentStep);
      const expected = enrollment.currentStep;
      enrollment = { ...enrollment, currentStep: newCurrentStep, nextSendAt };
      if (!await updateIfUnchanged(enrollment.id, expected, { currentStep: newCurrentStep, nextSendAt })) break;
      if (closedUnsent && nextSendAt && nextSendAt > now) break;
    }
  }

  const signatureMap = new Map<string, string>();
  if (sendable.length > 0) {
    const sellerRows = await db.select({
      name: sellers.name, email: sellers.email, phone: sellers.phone, department: sellers.department,
      sig: sellers.emailSignatureHtml, sigOn: sellers.emailSignatureEnabled,
    }).from(sellers);
    for (const s of sellerRows) {
      if (!s.sigOn || !s.sig) continue;
      signatureMap.set(s.email.toLowerCase(), renderSignature(s.sig, s));
    }
  }

  // Isolados primeiro na ordem de fila, um por chamada ao provedor (ver needsIsolation).
  sendable.sort((a, b) => Number(needsIsolation(b.failed?.error)) - Number(needsIsolation(a.failed?.error)));

  let i = 0;
  while (i < sendable.length) {
    // Reserve daily quota BEFORE sending (atomic) so concurrent crons can't both
    // spend the same remaining quota and blow the daily cap. The reservation
    // walks the account cascade for us.
    const want = needsIsolation(sendable[i].failed?.error) ? 1 : Math.min(100, sendable.length - i);
    const reserved = await reserveSendQuota(want);
    if (!reserved) {
      result.quotaExhausted = true;
      break;
    }
    const { account, granted } = reserved;

    const batchSize = granted;
    const batch = sendable.slice(i, i + batchSize);
    i += batchSize;

    // Claim BEFORE sending: insert one 'sending' row per item. The unique index
    // (enrollment, step, retry, cycle) + onConflictDoNothing means a concurrent
    // cron — or a re-run after a timeout that already sent this step — conflicts
    // and is filtered out here, so each step's e-mail goes out at most once.
    // Only rows we actually claimed (returned) are sent.
    const fresh = batch.filter(it => !it.failed);
    const claimRows = fresh.length === 0 ? [] : await db.insert(emailSequenceSends)
      .values(fresh.map(it => ({
        enrollmentId: it.enrollment.id,
        stepId: it.step.id,
        status: 'sending',
        accountKey: account.key,
        messageId: null,
        retryNumber: it.retryNumber,
        cycleStartedAt: it.enrollment.cycleStartedAt ?? it.enrollment.enrolledAt,
      })))
      .onConflictDoNothing()
      .returning({
        id: emailSequenceSends.id,
        enrollmentId: emailSequenceSends.enrollmentId,
        stepId: emailSequenceSends.stepId,
        retryNumber: emailSequenceSends.retryNumber,
      });
    const claimIdByKey = new Map<string, number>();
    for (const r of claimRows) {
      claimIdByKey.set(`${r.enrollmentId}:${r.stepId}:${r.retryNumber}`, r.id);
    }
    // Nova tentativa: reaproveita a linha 'failed' (CAS, só uma execução leva).
    for (const it of batch) {
      if (!it.failed) continue;
      const [row] = await db.update(emailSequenceSends)
        .set({ status: 'sending', accountKey: account.key, sentAt: new Date() })
        .where(and(eq(emailSequenceSends.id, it.failed.id), eq(emailSequenceSends.status, 'failed')))
        .returning({ id: emailSequenceSends.id });
      if (row) claimIdByKey.set(`${it.enrollment.id}:${it.step.id}:${it.retryNumber}`, row.id);
    }

    // Revalida imediatamente antes de enviar: cancelamento/pausa ou descadastro podem
    // ter chegado depois da leitura inicial.
    const current = await db.select({
      id: emailSequenceEnrollments.id,
      status: emailSequenceEnrollments.status,
      currentStep: emailSequenceEnrollments.currentStep,
    }).from(emailSequenceEnrollments)
      .where(inArray(emailSequenceEnrollments.id, batch.map(it => it.enrollment.id)));
    const currentById = new Map(current.map(c => [c.id, c]));
    const suppressedRows = await db.select({ email: emailSuppressions.email })
      .from(emailSuppressions)
      .where(inArray(emailSuppressions.email, batch.map(it => it.enrollment.email.toLowerCase().trim())));
    const suppressed = new Set(suppressedRows.map(r => r.email));

    const messages: BatchMessage[] = [];
    const batchMeta: { item: typeof sendable[number]; sendId: number }[] = [];

    for (const item of batch) {
      const sendId = claimIdByKey.get(`${item.enrollment.id}:${item.step.id}:${item.retryNumber}`);
      if (sendId === undefined) continue; // already claimed by another run — skip
      const { enrollment, step, subjectOverride } = item;
      const state = currentById.get(enrollment.id);
      const optedOut = suppressed.has(enrollment.email.toLowerCase().trim());
      if (optedOut || state?.status !== 'active' || state.currentStep !== enrollment.currentStep) {
        // Nada saiu: libera o claim para não travar o passo caso a inscrição seja retomada.
        await db.delete(emailSequenceSends).where(eq(emailSequenceSends.id, sendId));
        if (optedOut) await updateIfUnchanged(enrollment.id, enrollment.currentStep, { status: 'cancelled', nextSendAt: null });
        continue;
      }
      const unsubUrl = `${unsubBase}/api/unsubscribe?t=${enrollment.unsubToken}`;
      const signatureHtml = enrollment.replyTo ? signatureMap.get(enrollment.replyTo.toLowerCase()) : undefined;
      const subject = subjectOverride
        ? renderMktTemplate(subjectOverride, { nome: enrollment.name ?? '' })
        : renderMktTemplate(step.subject, { nome: enrollment.name ?? '' });
      messages.push({
        to: enrollment.email,
        subject,
        html: layout(renderMktTemplateHtml(step.htmlBody, { nome: enrollment.name ?? '', unsubscribe: unsubUrl }), unsubUrl, signatureHtml),
        replyTo: enrollment.replyTo ?? undefined,
        unsubToken: enrollment.unsubToken,
      });
      batchMeta.push({ item, sendId });
    }

    let confirmedFailures = 0;
    if (messages.length > 0) {
      const results = await sendBatch(account, messages);
      for (let j = 0; j < batchMeta.length; j++) {
        const { item, sendId } = batchMeta[j];
        const { enrollment, step, retryNumber, failed } = item;
        const sendResult = results[j];
        const steps = stepsBySequence.get(enrollment.sequenceId) ?? [];
        const outcome = sendResult.ok ? 'sent' : classifySendError(sendResult.error);
        const attempt = attemptsOf(failed?.error) + 1;

        if (sendResult.ok) {
          result.sent++;
          if (retryNumber > 0) result.retried++;
        } else {
          result.failed++;
          // Only definitive provider rejections free their reserved slot;
          // uncertain outcomes keep it (the mail may have gone).
          if (outcome !== 'uncertain') confirmedFailures++;
        }

        // Finalize the claim row inserted above (was 'sending').
        await db.update(emailSequenceSends)
          .set({
            status: outcome === 'sent' || outcome === 'uncertain' ? outcome : 'failed',
            accountKey: account.key,
            messageId: sendResult.messageId,
            error: outcome === 'retry' ? `t${attempt}:${sendResult.error}` : sendResult.error,
          })
          .where(eq(emailSequenceSends.id, sendId));

        // Só avança com envio confirmado. Todas as escritas são CAS.
        let next: Partial<typeof emailSequenceEnrollments.$inferInsert>;
        if (outcome === 'blocked') {
          next = { status: 'cancelled', nextSendAt: null };
        } else if (outcome === 'uncertain' || (outcome === 'retry' && attempt >= MAX_SEND_ATTEMPTS)) {
          next = { status: 'paused' };
        } else if (outcome === 'retry') {
          next = { nextSendAt: new Date(now.getTime() + RETRY_BACKOFF_HOURS[attempt - 1] * 60 * 60 * 1000) };
        } else if (step.retryIfNotOpened && retryNumber < step.maxRetries) {
          next = { nextSendAt: new Date(now.getTime() + step.retryDelayHours * 60 * 60 * 1000) };
        } else {
          const newCurrentStep = enrollment.currentStep + 1;
          const cycleStart = enrollment.cycleStartedAt ?? enrollment.enrolledAt;
          const nextSendAt = computeNextSendAt(cycleStart, steps, newCurrentStep);
          next = { currentStep: newCurrentStep, nextSendAt, status: nextSendAt ? 'active' : 'completed' };
        }
        const applied = await updateIfUnchanged(enrollment.id, enrollment.currentStep, next);
        if (applied && next.status === 'completed') result.completed++;
      }
    }

    // Return quota reserved but not spent: items another run had already claimed
    // (not in `messages`) plus provider-confirmed rejections. Timeouts/unknown
    // are deliberately NOT refunded.
    const unusedReservation = Math.max(0, granted - messages.length);
    await refundDailyQuota(account.key, unusedReservation + confirmedFailures);

    if (i >= sendable.length) break;
  }

  return result;
}
