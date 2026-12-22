// Sequências de e-mail do CRM: falha não avança, resultado incerto não reenvia,
// cancelamento/descadastro concorrente vence. Banco e provedor simulados: nada é enviado.
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Row = Record<string, any>;
const h = vi.hoisted(() => ({
  tables: new Map<unknown, Array<Record<string, any>>>(),
  sendBatch: vi.fn(),
  reserve: vi.fn(),
  refund: vi.fn(async () => undefined),
}));

// Os operadores do drizzle viram predicados em JS sobre as linhas em memória.
vi.mock('drizzle-orm', async (original) => {
  const actual = await original<typeof import('drizzle-orm')>();
  const get = (row: Row, col: any) => row[Object.keys(col.table).find(k => col.table[k] === col)!];
  return {
    ...actual,
    eq: (c: any, v: any) => (r: Row) => get(r, c) === v,
    ne: (c: any, v: any) => (r: Row) => get(r, c) !== v,
    lt: (c: any, v: any) => (r: Row) => get(r, c) < v,
    lte: (c: any, v: any) => (r: Row) => get(r, c) <= v,
    inArray: (c: any, v: any[]) => (r: Row) => v.includes(get(r, c)),
    isNotNull: (c: any) => (r: Row) => get(r, c) != null,
    isNull: (c: any) => (r: Row) => get(r, c) == null,
    and: (...p: Array<(r: Row) => boolean>) => (r: Row) => p.every(f => f(r)),
    asc: (c: any) => c,
  };
});

vi.mock('../server/db', () => {
  const rows = (t: unknown) => h.tables.get(t) ?? h.tables.set(t, []).get(t)!;
  const result = (list: Row[]) => {
    const q: any = {
      where: (p: (r: Row) => boolean) => result(list.filter(p)),
      orderBy: () => q,
      limit: (n: number) => result(list.slice(0, n)),
      then: (ok: any, ko: any) => Promise.resolve(list.map(r => ({ ...r }))).then(ok, ko),
    };
    return q;
  };
  const written = (list: Row[]) => ({
    returning: async () => list.map(r => ({ ...r })),
    then: (ok: any, ko: any) => Promise.resolve().then(ok, ko),
  });
  const db = {
    select: () => ({ from: (t: unknown) => result(rows(t)) }),
    update: (t: unknown) => ({
      set: (set: Row) => ({
        where: (p: (r: Row) => boolean) => {
          const hit = rows(t).filter(p);
          hit.forEach(r => Object.assign(r, set));
          return written(hit);
        },
      }),
    }),
    delete: (t: unknown) => ({
      where: async (p: (r: Row) => boolean) => { h.tables.set(t, rows(t).filter(r => !p(r))); },
    }),
    insert: (t: unknown) => ({
      values: (v: Row | Row[]) => ({
        onConflictDoNothing: () => {
          const key = (r: Row) => `${r.enrollmentId}:${r.stepId}:${r.retryNumber}:${r.cycleStartedAt?.getTime()}`;
          const inserted: Row[] = [];
          for (const item of Array.isArray(v) ? v : [v]) {
            if (rows(t).some(r => key(r) === key(item))) continue;
            const row = { id: rows(t).length + 100, sentAt: new Date(), error: null, ...item };
            rows(t).push(row);
            inserted.push(row);
          }
          return written(inserted);
        },
      }),
    }),
  };
  return { db, sql: vi.fn() };
});

vi.mock('../server/email/marketing', () => ({
  computeNextSendAt: (base: Date, steps: { delayDays: number }[], i: number) =>
    steps[i] ? new Date(base.getTime() + steps[i].delayDays * 86_400_000) : null,
  reserveSendQuota: h.reserve,
  refundDailyQuota: h.refund,
  sendBatch: h.sendBatch,
  layout: (b: string) => b,
  enrollmentEngagementBatch: async () => new Map(),
  conditionMet: () => true,
  renderSignature: () => '',
  renderTemplate: (s: string) => s,
  renderTemplateHtml: (s: string) => s,
}));
vi.mock('../server/email/frequency', () => ({ isEmailOverCapped: async () => false }));

import { classifySendError, processSequenceEnrollments } from '../server/email/automations';
import { emailSequences, emailSequenceSteps, emailSequenceEnrollments, emailSequenceSends, emailSuppressions } from '../server/db/schema';

const start = new Date(Date.now() - 86_400_000);
const enrollment = (id: number): Row => ({
  id, sequenceId: 1, email: `lead${id}@exemplo.com`, name: 'Lead', replyTo: null, taskId: null,
  currentStep: 0, status: 'active', unsubToken: `t${id}`, enrolledAt: start, cycleStartedAt: start, nextSendAt: start,
});
const enr = (id = 1) => h.tables.get(emailSequenceEnrollments)!.find(r => r.id === id)!;
const sends = () => h.tables.get(emailSequenceSends)!;
const fail = (error: string) => h.sendBatch.mockImplementation(async (_a: unknown, m: Array<{ to: string }>) => m.map(x => ({ to: x.to, ok: false, error })));
const succeed = () => h.sendBatch.mockImplementation(async (_a: unknown, m: Array<{ to: string }>) => m.map(x => ({ to: x.to, ok: true, messageId: `m-${x.to}` })));
/** Simula a próxima execução do cron, com o backoff já vencido. */
async function run() {
  for (const e of h.tables.get(emailSequenceEnrollments)!) if (e.nextSendAt) e.nextSendAt = start;
  return processSequenceEnrollments();
}

beforeEach(() => {
  h.tables.clear();
  h.tables.set(emailSequences, [{ id: 1, repeat: false }]);
  h.tables.set(emailSequenceSteps, [0, 1].map(i => ({
    id: 10 + i, sequenceId: 1, stepOrder: i, delayDays: i * 3, subject: 's', htmlBody: 'b',
    sendCondition: 'always', retryIfNotOpened: false, retryDelayHours: 24, maxRetries: 1, retrySubject: null,
  })));
  h.tables.set(emailSequenceEnrollments, [enrollment(1)]);
  h.tables.set(emailSequenceSends, []);
  h.tables.set(emailSuppressions, []);
  h.sendBatch.mockReset();
  h.refund.mockClear();
  h.reserve.mockReset().mockImplementation(async (want: number) => ({ account: { key: 'a' }, granted: want }));
  succeed();
});

describe('classifySendError', () => {
  it('separa recusa (tenta de novo), incerto e bloqueado', () => {
    for (const e of ['resend_429', 'resend_500', 'brevo_503', 'resend_422', 'brevo_401']) expect(classifySendError(e)).toBe('retry');
    for (const e of ['network_error', 'resend_502', 'brevo_504', 'resend_408', undefined]) expect(classifySendError(e)).toBe('uncertain');
    expect(classifySendError('blocked_domain')).toBe('blocked');
  });
});

describe('falha de envio', () => {
  it('sucesso avança o passo', async () => {
    await run();
    expect(enr()).toMatchObject({ currentStep: 1, status: 'active' });
    expect(sends()).toMatchObject([{ status: 'sent' }]);
  });

  it('recusa: não avança, agenda nova tentativa, devolve a cota e não entra em laço', async () => {
    fail('resend_500');
    await processSequenceEnrollments();
    expect(enr()).toMatchObject({ currentStep: 0, status: 'active' });
    expect(enr().nextSendAt.getTime()).toBeGreaterThan(Date.now());
    expect(h.refund).toHaveBeenCalledWith('a', 1);
    await processSequenceEnrollments(); // ainda no backoff
    expect(h.sendBatch).toHaveBeenCalledTimes(1);
    succeed();
    await run();
    expect(enr().currentStep).toBe(1);
    expect(sends()).toMatchObject([{ status: 'sent' }]); // mesma linha, reaproveitada
  });

  it('pausa após 3 recusas; retomar permite tentar de novo', async () => {
    fail('resend_429');
    await run(); await run(); await run(); await run();
    expect(h.sendBatch).toHaveBeenCalledTimes(3);
    expect(enr()).toMatchObject({ currentStep: 0, status: 'paused' });
    enr().status = 'active';
    succeed();
    await run();
    expect(enr().currentStep).toBe(1);
  });

  it('erro de rede: incerto, pausa sem reenviar; retomar pula o passo', async () => {
    fail('network_error');
    await run(); await run();
    expect(sends()).toMatchObject([{ status: 'uncertain' }]);
    expect(enr()).toMatchObject({ currentStep: 0, status: 'paused' });
    expect(h.refund).toHaveBeenCalledWith('a', 0);
    enr().status = 'active';
    await run();
    expect(h.sendBatch).toHaveBeenCalledTimes(1);
    expect(enr()).toMatchObject({ currentStep: 1, status: 'active' });
  });

  it("claim 'sending' abandonado vira incerto em vez de ser reenviado", async () => {
    sends().push({ id: 1, enrollmentId: 1, stepId: 10, retryNumber: 0, status: 'sending', cycleStartedAt: start, sentAt: new Date(Date.now() - 2 * 3_600_000), error: null });
    await run();
    expect(h.sendBatch).not.toHaveBeenCalled();
    expect(sends()).toMatchObject([{ status: 'uncertain' }]);
    expect(enr().status).toBe('paused');
  });

  it('domínio bloqueado encerra a inscrição', async () => {
    fail('blocked_domain');
    await run();
    expect(enr()).toMatchObject({ status: 'cancelled', currentStep: 0 });
  });

  it('lote recusado com 4xx: a nova tentativa vai um a um', async () => {
    h.tables.set(emailSequenceEnrollments, [enrollment(1), enrollment(2)]);
    fail('resend_422');
    await run();
    expect(h.sendBatch).toHaveBeenCalledTimes(1);
    succeed();
    await run();
    expect(h.sendBatch.mock.calls.slice(1).map(c => c[1].length)).toEqual([1, 1]);
    expect([enr(1).currentStep, enr(2).currentStep]).toEqual([1, 1]);
  });
});

describe('passo pulado', () => {
  it('pular o último passo ainda conclui a sequência', async () => {
    h.tables.set(emailSequenceEnrollments, [{ ...enrollment(1), currentStep: 1 }]);
    sends().push({ id: 1, enrollmentId: 1, stepId: 11, retryNumber: 0, status: 'uncertain', cycleStartedAt: start, sentAt: start, error: 'network_error' });
    await run();
    expect(h.sendBatch).not.toHaveBeenCalled();
    expect(enr()).toMatchObject({ status: 'completed', nextSendAt: null });
  });
});

describe('concorrência', () => {
  it('cancelamento durante o envio não é sobrescrito', async () => {
    h.sendBatch.mockImplementation(async () => {
      Object.assign(enr(), { status: 'cancelled', nextSendAt: null });
      return [{ ok: true, messageId: 'm' }];
    });
    await run();
    expect(enr()).toMatchObject({ status: 'cancelled', currentStep: 0, nextSendAt: null });
  });

  it('cancelamento entre a leitura e o envio: nada sai', async () => {
    h.reserve.mockImplementation(async (want: number) => {
      enr().status = 'cancelled';
      return { account: { key: 'a' }, granted: want };
    });
    await run();
    expect(h.sendBatch).not.toHaveBeenCalled();
    expect(sends()).toEqual([]);
    expect(h.refund).toHaveBeenCalledWith('a', 1);
    expect(enr().status).toBe('cancelled');
  });

  it('descadastro antes do envio: não envia e cancela', async () => {
    h.tables.set(emailSuppressions, [{ email: 'lead1@exemplo.com' }]);
    await run();
    expect(h.sendBatch).not.toHaveBeenCalled();
    expect(enr().status).toBe('cancelled');
  });
});
