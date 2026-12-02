import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

// Login em dois passos, ativação, desligamento, exigência e recuperação de emergência, com banco e contador em
// memória (dados fictícios). A lógica de TOTP em si é testada em tests/totp.test.ts.
const h = vi.hoisted(() => {
  process.env.JWT_SECRET = 'teste-jwt-secret-apenas-para-vitest-0123456789';
  process.env.ADMIN_RESET_SECRET = 'segredo-de-emergencia-teste';
  return {
    leituras: [] as unknown[][],
    updates: [] as Record<string, unknown>[],
    retornos: [] as unknown[][],
    falhas: new Map<string, number>(),
    exigir: { v: false },
    estado: { lastStep: null as number | null, hashes: [] as string[] },
  };
});

vi.mock('../server/db', () => {
  const q: Record<string, unknown> = {
    select: () => q, from: () => q, where: () => q, orderBy: () => q, limit: () => q,
    update: () => q, insert: () => q, values: () => q,
    set: (v: Record<string, unknown>) => (h.updates.push(v), q),
    returning: () => Promise.resolve(h.retornos.shift() ?? []),
    catch: () => Promise.resolve(),
    then: (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(h.leituras.shift() ?? []).then(ok, ko),
  };
  return { db: q, sql: vi.fn() };
});
vi.mock('../server/email/resend', () => ({ sendEmail: vi.fn() }));
// Contador compartilhado em memória: mesma regra do authAttempts (bloqueia ao atingir o máximo da chave).
vi.mock('../server/lib/authAttempts', async (orig) => {
  const real = await orig<typeof import('../server/lib/authAttempts')>();
  return {
    ...real,
    bloqueadoCompartilhado: async (_g: unknown, limites: Array<{ chave: string; max: number }>) => limites.some(l => (h.falhas.get(l.chave) ?? 0) >= l.max),
    registrarFalhaCompartilhada: async (_g: unknown, chaves: string[]) => { for (const c of chaves) h.falhas.set(c, (h.falhas.get(c) ?? 0) + 1); },
    limparCompartilhado: async (_g: unknown, chaves: string[]) => { for (const c of chaves) h.falhas.delete(c); },
  };
});
// Armazenamento atômico em memória (o SQL condicional real é conferido por leitura do código, abaixo).
vi.mock('../server/lib/totpDb', async (orig) => {
  const real = await orig<typeof import('../server/lib/totpDb')>();
  return {
    ...real,
    armazenamentoTotp: {
      async consumirPasso(_id: number, passo: number) { if (h.estado.lastStep !== null && h.estado.lastStep >= passo) return false; h.estado.lastStep = passo; return true; },
      async consumirRecuperacao(_id: number, hash: string) { const i = h.estado.hashes.indexOf(hash); if (i < 0) return false; h.estado.hashes.splice(i, 1); return true; },
    },
  };
});
vi.mock('../server/lib/totpRequisito', () => ({
  exigirTotpParaAdmins: async () => h.exigir.v,
  definirExigirTotpParaAdmins: async (v: boolean) => { h.exigir.v = v; },
}));

import { authRouter } from '../server/routers/auth';
import { hashPassword } from '../server/auth';
import { base32Decodificar, cifrarSegredo, codigoTotp, gerarCodigosRecuperacao, gerarSegredoTotp, hashCodigoRecuperacao, passoDe } from '../server/lib/totp';

const SENHA = 'senha-correta-de-teste-9';
const HASH = hashPassword(SENHA);
const T = 1_700_000_010_000;

function novoAdmin(comTotp: boolean) {
  const segredo = gerarSegredoTotp();
  const codigos = gerarCodigosRecuperacao();
  h.estado.lastStep = null;
  h.estado.hashes = comTotp ? codigos.map(hashCodigoRecuperacao) : [];
  const user = {
    id: 9, name: 'Admin Teste', email: 'admin@exemplo.test', role: 'admin', passwordHash: HASH, mustChangePassword: false,
    totpSecretEnc: cifrarSegredo(segredo, 9), totpEnabledAt: comTotp ? new Date('2026-12-01') : null, totpRecoveryHashes: h.estado.hashes, totpLastStep: null as number | null,
  };
  return { user, segredo, codigos, codigoAgora: () => codigoTotp(base32Decodificar(segredo), Date.now()) };
}

const cookies: string[] = [];
const publico = () => authRouter.createCaller({ req: { headers: {} }, res: { setHeader: (_: string, v: string) => { cookies.push(v); } }, user: null, premiumAdmin: null, clientIp: '203.0.113.9' } as never);
const logado = (extra: Record<string, unknown> = {}) => authRouter.createCaller({
  req: { headers: {} }, res: { setHeader: () => {} }, premiumAdmin: null, clientIp: '203.0.113.9',
  user: { id: 9, email: 'admin@exemplo.test', name: 'Admin Teste', role: 'admin', mustChangePassword: false, mustSetupTotp: false, ...extra },
} as never);

/** Fila de leituras do banco para um login: usuário, atendente (nenhum). */
const prepararLogin = (user: unknown) => { h.leituras.push([user], []); };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T);
  h.leituras.length = 0; h.updates.length = 0; h.retornos.length = 0; h.falhas.clear(); h.exigir.v = false; cookies.length = 0;
});
afterEach(() => { vi.useRealTimers(); });

describe('login em dois passos', () => {
  it('admin SEM dupla verificação entra como antes (nada muda)', async () => {
    const a = novoAdmin(false);
    prepararLogin(a.user);
    const r = await publico().login({ email: a.user.email, password: SENHA });
    expect(r.token).toBeTruthy();
    expect(cookies).toHaveLength(1);
  });

  it('com dupla verificação, senha certa SEM código: "precisa do código" e nenhuma sessão', async () => {
    const a = novoAdmin(true);
    prepararLogin(a.user);
    await expect(publico().login({ email: a.user.email, password: SENHA })).rejects.toMatchObject({ code: 'PRECONDITION_FAILED' });
    expect(cookies).toHaveLength(0);
  });

  it('senha errada continua dando o erro genérico (não revela que há dupla verificação)', async () => {
    const a = novoAdmin(true);
    prepararLogin(a.user);
    await expect(publico().login({ email: a.user.email, password: 'errada-errada' })).rejects.toMatchObject({ code: 'UNAUTHORIZED', message: 'Email ou senha inválidos' });
    expect(cookies).toHaveLength(0);
  });

  it('com o código certo abre a sessão; o MESMO código de novo é recusado (reuso)', async () => {
    const a = novoAdmin(true);
    const codigo = a.codigoAgora();
    prepararLogin(a.user);
    const r = await publico().login({ email: a.user.email, password: SENHA, totpCode: codigo });
    expect(r.token).toBeTruthy();
    expect(cookies).toHaveLength(1);
    expect(h.estado.lastStep).toBe(passoDe(T));
    prepararLogin(a.user);
    await expect(publico().login({ email: a.user.email, password: SENHA, totpCode: codigo })).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(cookies).toHaveLength(1);
  });

  it('5 códigos errados bloqueiam; depois nem o código certo entra (TOO_MANY_REQUESTS)', async () => {
    const a = novoAdmin(true);
    for (let i = 0; i < 5; i++) {
      prepararLogin(a.user);
      await expect(publico().login({ email: a.user.email, password: SENHA, totpCode: '000000' })).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    }
    prepararLogin(a.user);
    await expect(publico().login({ email: a.user.email, password: SENHA, totpCode: a.codigoAgora() })).rejects.toMatchObject({ code: 'TOO_MANY_REQUESTS' });
    expect(cookies).toHaveLength(0);
  });

  it('código de recuperação abre a sessão uma vez e é consumido', async () => {
    const a = novoAdmin(true);
    prepararLogin(a.user);
    const r = await publico().login({ email: a.user.email, password: SENHA, totpCode: a.codigos[0] });
    expect(r.token).toBeTruthy();
    expect(h.estado.hashes).toHaveLength(7);
    prepararLogin(a.user);
    await expect(publico().login({ email: a.user.email, password: SENHA, totpCode: a.codigos[0] })).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });

  it('o segundo fator não é exigido de quem não ativou (código extra é ignorado)', async () => {
    const a = novoAdmin(false);
    prepararLogin(a.user);
    expect((await publico().login({ email: a.user.email, password: SENHA, totpCode: '123456' })).token).toBeTruthy();
  });

  it('login: o 2º fator vem ANTES do cookie e do zeramento do contador de senha (leitura do código)', () => {
    const src = readFileSync('server/routers/auth.ts', 'utf8');
    const corpo = src.slice(src.indexOf('  login:'), src.indexOf('  logout:'));
    const i2 = corpo.indexOf('exigirSegundoFator(user, codigo)');
    expect(i2).toBeGreaterThan(0);
    expect(i2).toBeLessThan(corpo.indexOf('limparCompartilhado'));
    expect(i2).toBeLessThan(corpo.indexOf('Set-Cookie'));
  });
});

describe('ativação, desligamento e exigência', () => {
  it('totpSetupStart pede a senha, grava o segredo CIFRADO e devolve a URI otpauth', async () => {
    const a = novoAdmin(false);
    h.leituras.push([a.user]);
    await expect(logado().totpSetupStart({ password: 'errada-errada' })).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    h.leituras.push([a.user]);
    const r = await logado().totpSetupStart({ password: SENHA });
    expect(r.secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(r.otpauthUri).toContain(`secret=${r.secret}`);
    const gravado = h.updates.at(-1)!;
    expect(String(gravado.totpSecretEnc)).toMatch(/^v1\./);
    expect(String(gravado.totpSecretEnc)).not.toContain(r.secret);
    expect(gravado.totpEnabledAt).toBeNull();
  });

  it('totpSetupConfirm: código errado não ativa; certo ativa e devolve 8 códigos UMA vez (só hashes no banco)', async () => {
    const a = novoAdmin(false);
    h.leituras.push([a.user]);
    await expect(logado().totpSetupConfirm({ code: '000000' })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(h.updates).toHaveLength(0);
    h.leituras.push([a.user]); h.retornos.push([{ id: 9 }]);
    const r = await logado().totpSetupConfirm({ code: a.codigoAgora() });
    expect(r.recoveryCodes).toHaveLength(8);
    const gravado = h.updates.at(-1)!;
    expect(gravado.totpEnabledAt).toBeInstanceOf(Date);
    expect(gravado.totpLastStep).toBe(passoDe(T));
    const hashes = gravado.totpRecoveryHashes as string[];
    expect(hashes).toEqual(r.recoveryCodes.map(hashCodigoRecuperacao));
    expect(JSON.stringify(hashes)).not.toContain(r.recoveryCodes[0].replace('-', ''));
  });

  it('já ativa: não reinicia a ativação', async () => {
    const a = novoAdmin(true);
    h.leituras.push([a.user]);
    await expect(logado().totpSetupStart({ password: SENHA })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('desligar exige senha E código; com os dois limpa tudo', async () => {
    const a = novoAdmin(true);
    h.leituras.push([a.user]);
    await expect(logado().totpDisable({ password: 'errada-errada', code: a.codigoAgora() })).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    h.leituras.push([a.user]);
    await expect(logado().totpDisable({ password: SENHA, code: '000000' })).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(h.updates).toHaveLength(0);
    h.leituras.push([a.user]);
    await logado().totpDisable({ password: SENHA, code: a.codigoAgora() });
    expect(h.updates.at(-1)).toEqual({ totpSecretEnc: null, totpEnabledAt: null, totpRecoveryHashes: [], totpLastStep: null });
  });

  it('exigir para admins: só liga quem já ativou a própria; nasce desligado', async () => {
    expect(h.exigir.v).toBe(false);
    const sem = novoAdmin(false);
    h.leituras.push([{ enabledAt: sem.user.totpEnabledAt }]);
    await expect(logado().totpSetRequired({ required: true })).rejects.toMatchObject({ code: 'PRECONDITION_FAILED' });
    expect(h.exigir.v).toBe(false);
    const com = novoAdmin(true);
    h.leituras.push([{ enabledAt: com.user.totpEnabledAt }]);
    await logado().totpSetRequired({ required: true });
    expect(h.exigir.v).toBe(true);
    await logado().totpSetRequired({ required: false });
    expect(h.exigir.v).toBe(false);
  });

  it('só admin: atendente não alcança nenhuma procedure de dupla verificação', async () => {
    const ctxAtendente = authRouter.createCaller({ req: { headers: {} }, res: { setHeader: () => {} }, premiumAdmin: null, clientIp: '1.1.1.1',
      user: { id: 2, email: 'a@b.c', name: 'Ana', role: 'user', mustChangePassword: false, mustSetupTotp: false } } as never);
    await expect(ctxAtendente.totpStatus()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(ctxAtendente.totpSetupStart({ password: 'x' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(ctxAtendente.totpSetRequired({ required: true })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('o SQL de consumo é condicional e atômico (leitura do código)', () => {
    const src = readFileSync('server/lib/totpDb.ts', 'utf8');
    expect(src).toMatch(/or\(isNull\(users\.totpLastStep\), lt\(users\.totpLastStep, passo\)\)/);
    expect(src).toMatch(/array_remove\(\$\{users\.totpRecoveryHashes\}, \$\{hash\}\)/);
    expect(src).toMatch(/\$\{hash\} = ANY\(\$\{users\.totpRecoveryHashes\}\)/);
    expect(src).toMatch(/falhaFechada: true/);
  });
});

describe('recuperação de emergência (ADMIN_RESET_SECRET)', () => {
  it('sem o pedido explícito, redefine a senha e MANTÉM a dupla verificação', async () => {
    const a = novoAdmin(true);
    h.leituras.push([a.user]);
    const r = await publico().emergencyReset({ email: a.user.email, secret: 'segredo-de-emergencia-teste' });
    expect(r.generatedPassword).toBeTruthy();
    expect(r.duplaVerificacaoDesligada).toBe(false);
    expect(h.updates.at(-1)).not.toHaveProperty('totpSecretEnc');
  });

  it('com desligarDuplaVerificacao, também desliga o TOTP do admin', async () => {
    const a = novoAdmin(true);
    h.leituras.push([a.user]);
    const r = await publico().emergencyReset({ email: a.user.email, secret: 'segredo-de-emergencia-teste', desligarDuplaVerificacao: true });
    expect(r.duplaVerificacaoDesligada).toBe(true);
    const g = h.updates.at(-1)!;
    expect(g).toMatchObject({ mustChangePassword: true, totpSecretEnc: null, totpEnabledAt: null, totpRecoveryHashes: [], totpLastStep: null });
  });

  it('segredo errado nunca desliga nada', async () => {
    const a = novoAdmin(true);
    h.leituras.push([a.user]);
    await expect(publico().emergencyReset({ email: a.user.email, secret: 'errado', desligarDuplaVerificacao: true })).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(h.updates).toHaveLength(0);
  });
});
