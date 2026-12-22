import { beforeEach, describe, expect, it, vi } from 'vitest';

// O token de sessão no corpo existe só para a extensão Vita Zap: a página do CRM usa o cookie HttpOnly.
// E `sellers.updateRole` não pode devolver a linha inteira de `users` (dados fictícios).
const h = vi.hoisted(() => {
  process.env.JWT_SECRET ||= 'teste-jwt-secret-apenas-para-vitest-0123456789';
  return { leituras: [] as unknown[][], returning: [] as unknown[] };
});

vi.mock('../server/db', () => {
  const q: Record<string, unknown> = {
    select: () => q, from: () => q, where: () => q, orderBy: () => q, limit: () => q,
    update: () => q, set: () => q,
    returning: (campos?: unknown) => { h.returning.push(campos); return Promise.resolve([{ id: 3, role: 'manager' }]); },
    catch: () => Promise.resolve(),
    then: (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(h.leituras.shift() ?? []).then(ok, ko),
  };
  return { db: q, sql: vi.fn() };
});
vi.mock('../server/email/resend', () => ({ sendEmail: vi.fn() }));
vi.mock('../server/lib/authAttempts', async (orig) => ({
  ...(await orig<typeof import('../server/lib/authAttempts')>()),
  bloqueadoCompartilhado: async () => false,
  registrarFalhaCompartilhada: async () => {},
  limparCompartilhado: async () => {},
}));

import { authRouter } from '../server/routers/auth';
import { sellersRouter } from '../server/routers/sellers';
import { hashPassword } from '../server/auth';
import { cacheInvalidate } from '../server/lib/cache';

const usuario = { id: 3, name: 'Fulana', email: 'f@exemplo.test', role: 'user', mustChangePassword: false, passwordHash: hashPassword('senha-de-teste-123'), totpEnabledAt: null };

const ctx = (site: string | undefined, token?: string, role = 'user') => ({
  req: { headers: site ? { 'sec-fetch-site': site } : {} }, res: { setHeader: vi.fn() }, premiumAdmin: null, clientIp: '203.0.113.9', token,
  user: token ? { id: 3, name: 'Fulana', email: 'f@exemplo.test', role, mustChangePassword: false, mustSetupTotp: false } : null,
}) as never;

beforeEach(() => { h.leituras.length = 0; h.returning.length = 0; cacheInvalidate('auth:me:3'); });

describe('token de sessão no corpo', () => {
  it('auth.me: a página não recebe; a extensão (none) recebe o token DA SUA sessão, mesmo com cache', async () => {
    h.leituras.push([usuario]);
    const pagina = await authRouter.createCaller(ctx('same-origin', 'sessao-do-site')).me();
    expect(pagina).toMatchObject({ id: 3 });
    expect(pagina?.token).toBeUndefined();
    const ext = await authRouter.createCaller(ctx('none', 'sessao-da-extensao')).me();
    expect(ext?.token).toBe('sessao-da-extensao');
    expect((await authRouter.createCaller(ctx('none', 'outra-sessao')).me())?.token).toBe('outra-sessao');
  });

  it.each([['same-origin', false], ['same-site', false], ['none', true], [undefined, true]])(
    'auth.login com Sec-Fetch-Site=%s → token no corpo: %s', async (site, recebe) => {
      h.leituras.push([usuario], []);
      const c = ctx(site as string | undefined);
      const r = await authRouter.createCaller(c).login({ email: usuario.email, password: 'senha-de-teste-123' });
      expect(!!r.token).toBe(recebe);
      // O cookie é emitido em qualquer caso.
      expect((c as unknown as { res: { setHeader: ReturnType<typeof vi.fn> } }).res.setHeader).toHaveBeenCalledWith('Set-Cookie', expect.stringContaining('HttpOnly'));
    });
});

describe('sellers.updateRole', () => {
  it('pede ao banco só campos públicos (sem passwordHash nem segredo TOTP)', async () => {
    h.leituras.push([{ id: 1, userId: 3 }], [{ role: 'user' }]);
    await sellersRouter.createCaller(ctx('same-origin', 't', 'admin')).updateRole({ sellerId: 1, role: 'manager' });
    expect(Object.keys(h.returning[0] as object).sort()).toEqual(['email', 'id', 'name', 'role']);
  });
});
