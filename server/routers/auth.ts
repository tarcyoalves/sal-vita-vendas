import { z } from 'zod';
import { TRPCError } from '@trpc/server';
import { eq, and, or, gt, isNull, count, sql, notLike } from 'drizzle-orm';
import { randomBytes, randomInt } from 'crypto';
import { router, publicProcedure, protectedProcedure, adminProcedure } from '../trpc';
import { db } from '../db';
import { users, sellers, passwordResetTokens } from '../db/schema';
import { hashPassword, verifyPassword, signToken, getDummyHash, sessionCookieHeader, clearSessionCookieHeader } from '../auth';
import {
  cifrarSegredo, decifrarSegredo, gerarCodigosRecuperacao, gerarSegredoTotp, hashCodigoRecuperacao, otpauthUri, verificarTotp,
} from '../lib/totp';
import { validarSegundoFator } from '../lib/totpFluxo';
import { armazenamentoTotp, contadorTotp, MSG_CODIGO_BLOQUEADO, MSG_CODIGO_INVALIDO, MSG_PRECISA_CODIGO } from '../lib/totpDb';
import { definirExigirTotpParaAdmins, exigirTotpParaAdmins } from '../lib/totpRequisito';
import { sendEmail } from '../email/resend';
import { COOKIE_NAME } from '../../shared/const';
import { SENHA_MINIMA, SENHA_MINIMA_MSG } from '../../shared/senha';
import { comTempoMinimo } from '../lib/tempoUniforme';
import { isSellerBlocked } from '../lib/authGate';
import { cached, cacheInvalidate } from '../lib/cache';
import { safeEqual } from '../lib/safeEqual';
import { emailEquals } from '../lib/userEmail';
import { getClientIp } from '../lib/clientIp';
import { tokenNoCorpo } from '../lib/sessionToken';
import { createEmergencyThrottle } from '../lib/emergencyThrottle';
import { hashResetToken, PREFIXO_HASH_RESET } from '../lib/resetToken';
import {
  bloqueadoCompartilhado, chaveHash, ContadorIndisponivel, crmAttemptsDb, limparCompartilhado, registrarFalhaCompartilhada,
} from '../lib/authAttempts';

// Piso de duração da resposta de requestPasswordReset (envio de e-mail costuma levar menos que isso).
const RESET_TEMPO_MINIMO_MS = 1500;

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function generatePassword(length = 12): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$%';
  return Array.from({ length }, () => chars[randomInt(chars.length)]).join('');
}

const emergencyThrottle = createEmergencyThrottle();

/** Confere o código do 2º fator de um usuário; traduz o resultado em erros tRPC. */
async function exigirSegundoFator(user: { id: number; totpSecretEnc: string | null; totpLastStep: number | null }, codigo: string) {
  const r = await validarSegundoFator({ usuario: user, codigo, armazenamento: armazenamentoTotp, contador: contadorTotp(user.id) });
  if (r.ok) return r;
  if (r.motivo === 'bloqueado') throw new TRPCError({ code: 'TOO_MANY_REQUESTS', message: MSG_CODIGO_BLOQUEADO });
  throw new TRPCError({ code: 'UNAUTHORIZED', message: MSG_CODIGO_INVALIDO });
}

function invalidarCacheUsuario(userId: number) {
  cacheInvalidate(`auth:me:${userId}`);
  cacheInvalidate(`user:${userId}`);
}

const CAMPOS_TOTP_LIMPOS = { totpSecretEnc: null, totpEnabledAt: null, totpRecoveryHashes: [] as string[], totpLastStep: null };

// Limites do contador compartilhado (janela de 15 min, ver server/lib/authAttempts.ts). Iguais aos do Express.
const LOGIN_MAX_IP_EMAIL = 10;
const LOGIN_MAX_IP = 30;
const EMERGENCIA_MAX_IP_EMAIL = 5;
const EMERGENCIA_MAX_EMAIL = 10;

export const authRouter = router({
  me: publicProcedure.query(async ({ ctx }) => {
    if (!ctx.user) return null;
    const me = await cached(`auth:me:${ctx.user.id}`, 30_000, async () => {
      const [dbUser] = await db.select().from(users).where(eq(users.id, ctx.user!.id));
      if (!dbUser) return null;
      return {
        id: dbUser.id,
        email: dbUser.email,
        name: dbUser.name,
        role: dbUser.role,
        mustChangePassword: dbUser.mustChangePassword,
        // Dupla verificação (só admin usa): o painel mostra o aviso e, com a exigência ligada, leva à tela de segurança.
        totpEnabled: !!dbUser.totpEnabledAt,
        mustSetupTotp: ctx.user!.mustSetupTotp,
      };
    });
    if (!me) return null;
    // Fora do cache: ele é por usuário e o token é de cada sessão.
    return { ...me, token: tokenNoCorpo(ctx.req.headers['sec-fetch-site'], ctx.token) };
  }),

  login: publicProcedure
    .input(z.object({ email: z.string().email(), password: z.string().min(1), totpCode: z.string().max(40).optional() }))
    .mutation(async ({ input, ctx }) => {
      // Segunda barreira, compartilhada entre instâncias (a primeira é o limitador em memória do Express).
      // Falha aberta: se o banco do contador cair, o login continua.
      const chavesLogin = {
        ipEmail: chaveHash('login:ipemail', ctx.clientIp, input.email),
        ip: chaveHash('login:ip', ctx.clientIp),
      };
      if (await bloqueadoCompartilhado(crmAttemptsDb, [{ chave: chavesLogin.ipEmail, max: LOGIN_MAX_IP_EMAIL }, { chave: chavesLogin.ip, max: LOGIN_MAX_IP }])) {
        throw new TRPCError({ code: 'TOO_MANY_REQUESTS', message: 'Muitas tentativas. Tente novamente em 15 minutos.' });
      }
      // Se houver duas contas que só diferem em maiúsculas (legado), a de grafia idêntica vem primeiro
      const [user] = await db.select().from(users).where(emailEquals(users.email, input.email))
        .orderBy(sql`(${users.email} = ${input.email}) desc`, users.id).limit(1);
      const valid = user ? verifyPassword(input.password, user.passwordHash) : (verifyPassword(input.password, getDummyHash()), false);
      if (!valid) {
        await registrarFalhaCompartilhada(crmAttemptsDb, [chavesLogin.ipEmail, chavesLogin.ip]);
        throw new TRPCError({ code: 'UNAUTHORIZED', message: 'Email ou senha inválidos' });
      }
      // (o contador de senha só é zerado depois do segundo fator, mais abaixo)
      // Atendente desativado: antes recebia o cookie e voltava ao login sem aviso
      // (createContext o tratava como deslogado). Avisa só depois de a senha conferir.
      const [seller] = await db.select({ status: sellers.status }).from(sellers)
        .where(eq(sellers.userId, user.id)).limit(1);
      if (isSellerBlocked(user.role, seller?.status)) {
        throw new TRPCError({ code: 'FORBIDDEN', message: 'Conta desativada. Fale com o administrador.' });
      }
      // Dupla verificação: com ela ativa, senha certa NÃO basta. Sem código, devolve "precisa do código"
      // (PRECONDITION_FAILED) e nenhum cookie é emitido; com código, valida (app ou recuperação) antes de abrir sessão.
      if (user.totpEnabledAt) {
        const codigo = input.totpCode?.trim();
        if (!codigo) throw new TRPCError({ code: 'PRECONDITION_FAILED', message: MSG_PRECISA_CODIGO });
        await exigirSegundoFator(user, codigo);
      }
      await limparCompartilhado(crmAttemptsDb, [chavesLogin.ipEmail]);
      const token = signToken({ id: user.id, email: user.email, name: user.name, role: user.role }, user.passwordHash);
      ctx.res.setHeader('Set-Cookie', sessionCookieHeader(token));
      // login não é bloqueado por restrição de IP (só as chamadas seguintes são) —
      // por isso captura o IP real mesmo se o usuário estiver restrito, dando ao
      // admin o dado que falta pra configurar a restrição corretamente. Aguarda
      // (em vez de fire-and-forget) porque a função serverless pode encerrar antes
      // de uma promise pendente terminar assim que a resposta é enviada.
      await db.update(users).set({ lastLoginIp: ctx.clientIp, lastLoginAt: new Date() })
        .where(eq(users.id, user.id)).catch(() => {});
      return {
        id: user.id, name: user.name, email: user.email, role: user.role,
        token: tokenNoCorpo(ctx.req.headers['sec-fetch-site'], token),
      };
    }),

  // ── Dupla verificação (TOTP) — só admin ───────────────────────────────────────

  totpStatus: adminProcedure.query(async ({ ctx }) => {
    const [u] = await db.select({
      enabledAt: users.totpEnabledAt, secret: users.totpSecretEnc, rec: users.totpRecoveryHashes,
    }).from(users).where(eq(users.id, ctx.user.id));
    return {
      enabled: !!u?.enabledAt,
      enabledAt: u?.enabledAt ?? null,
      pendingSetup: !!u?.secret && !u?.enabledAt,
      recoveryCodesLeft: u?.enabledAt ? (u.rec?.length ?? 0) : 0,
      requiredForAdmins: await exigirTotpParaAdmins(),
    };
  }),

  /** Passo 1: confirma a senha e gera o segredo (ainda NÃO vale como dupla verificação). */
  totpSetupStart: adminProcedure
    .input(z.object({ password: z.string().min(1) }))
    .mutation(async ({ input, ctx }) => {
      const [user] = await db.select().from(users).where(eq(users.id, ctx.user.id));
      if (!user) throw new TRPCError({ code: 'NOT_FOUND', message: 'Usuário não encontrado' });
      if (user.totpEnabledAt) throw new TRPCError({ code: 'BAD_REQUEST', message: 'A dupla verificação já está ativa.' });
      const contador = contadorTotp(user.id);
      if (await contador.bloqueado()) throw new TRPCError({ code: 'TOO_MANY_REQUESTS', message: MSG_CODIGO_BLOQUEADO });
      if (!verifyPassword(input.password, user.passwordHash)) {
        await contador.falhar();
        throw new TRPCError({ code: 'UNAUTHORIZED', message: 'Senha incorreta' });
      }
      const secret = gerarSegredoTotp();
      await db.update(users)
        .set({ ...CAMPOS_TOTP_LIMPOS, totpSecretEnc: cifrarSegredo(secret, user.id) })
        .where(eq(users.id, user.id));
      return { secret, otpauthUri: otpauthUri(secret, user.email) };
    }),

  /** Passo 2: confere o primeiro código do app, liga a dupla verificação e mostra os 8 códigos de recuperação UMA vez. */
  totpSetupConfirm: adminProcedure
    .input(z.object({ code: z.string().min(1).max(40) }))
    .mutation(async ({ input, ctx }) => {
      const [user] = await db.select().from(users).where(eq(users.id, ctx.user.id));
      if (!user) throw new TRPCError({ code: 'NOT_FOUND', message: 'Usuário não encontrado' });
      if (user.totpEnabledAt) throw new TRPCError({ code: 'BAD_REQUEST', message: 'A dupla verificação já está ativa.' });
      if (!user.totpSecretEnc) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Comece a ativação de novo (passo 1).' });
      const contador = contadorTotp(user.id);
      if (await contador.bloqueado()) throw new TRPCError({ code: 'TOO_MANY_REQUESTS', message: MSG_CODIGO_BLOQUEADO });
      let segredo: string;
      try { segredo = decifrarSegredo(user.totpSecretEnc, user.id); }
      catch { throw new TRPCError({ code: 'BAD_REQUEST', message: 'Comece a ativação de novo (passo 1).' }); }
      const r = verificarTotp(segredo, input.code);
      if (!r.ok) {
        await contador.falhar();
        throw new TRPCError({ code: 'BAD_REQUEST', message: MSG_CODIGO_INVALIDO });
      }
      const codes = gerarCodigosRecuperacao();
      const [ativado] = await db.update(users)
        .set({ totpEnabledAt: new Date(), totpRecoveryHashes: codes.map(hashCodigoRecuperacao), totpLastStep: r.passo })
        .where(and(eq(users.id, user.id), isNull(users.totpEnabledAt)))
        .returning({ id: users.id });
      if (!ativado) throw new TRPCError({ code: 'BAD_REQUEST', message: 'A dupla verificação já está ativa.' });
      await contador.limpar();
      invalidarCacheUsuario(user.id);
      console.info(`[auth] dupla verificação ativada (usuário ${user.id})`);
      return { recoveryCodes: codes };
    }),

  /** Desligar exige senha E um código válido (app ou recuperação). */
  totpDisable: adminProcedure
    .input(z.object({ password: z.string().min(1), code: z.string().min(1).max(40) }))
    .mutation(async ({ input, ctx }) => {
      const [user] = await db.select().from(users).where(eq(users.id, ctx.user.id));
      if (!user) throw new TRPCError({ code: 'NOT_FOUND', message: 'Usuário não encontrado' });
      if (!user.totpEnabledAt) throw new TRPCError({ code: 'BAD_REQUEST', message: 'A dupla verificação não está ativa.' });
      const contador = contadorTotp(user.id);
      if (await contador.bloqueado()) throw new TRPCError({ code: 'TOO_MANY_REQUESTS', message: MSG_CODIGO_BLOQUEADO });
      if (!verifyPassword(input.password, user.passwordHash)) {
        await contador.falhar();
        throw new TRPCError({ code: 'UNAUTHORIZED', message: 'Senha incorreta' });
      }
      await exigirSegundoFator(user, input.code);
      await db.update(users).set(CAMPOS_TOTP_LIMPOS).where(eq(users.id, user.id));
      invalidarCacheUsuario(user.id);
      console.info(`[auth] dupla verificação desligada (usuário ${user.id})`);
      return { ok: true };
    }),

  /** Gera 8 códigos novos (os antigos deixam de valer). Exige um código válido. */
  totpRegenerateRecovery: adminProcedure
    .input(z.object({ code: z.string().min(1).max(40) }))
    .mutation(async ({ input, ctx }) => {
      const [user] = await db.select().from(users).where(eq(users.id, ctx.user.id));
      if (!user?.totpEnabledAt) throw new TRPCError({ code: 'BAD_REQUEST', message: 'A dupla verificação não está ativa.' });
      await exigirSegundoFator(user, input.code);
      const codes = gerarCodigosRecuperacao();
      await db.update(users).set({ totpRecoveryHashes: codes.map(hashCodigoRecuperacao) }).where(eq(users.id, user.id));
      invalidarCacheUsuario(user.id);
      return { recoveryCodes: codes };
    }),

  /** "Exigir dupla verificação para admins". Só liga quem já ativou a sua (senão trancaria a si mesmo). */
  totpSetRequired: adminProcedure
    .input(z.object({ required: z.boolean() }))
    .mutation(async ({ input, ctx }) => {
      if (input.required) {
        const [u] = await db.select({ enabledAt: users.totpEnabledAt }).from(users).where(eq(users.id, ctx.user.id));
        if (!u?.enabledAt) {
          throw new TRPCError({ code: 'PRECONDITION_FAILED', message: 'Ative primeiro a sua própria dupla verificação; só então dá para exigir dos outros admins.' });
        }
      }
      await definirExigirTotpParaAdmins(input.required);
      // O gate fica no cache de 30 s de cada usuário: zera o de todos para valer já.
      cacheInvalidate('user:');
      cacheInvalidate('auth:me:');
      console.info(`[auth] exigir dupla verificação para admins: ${input.required} (por usuário ${ctx.user.id})`);
      return { required: input.required };
    }),

  logout: publicProcedure.mutation(({ ctx }) => {
    ctx.res.setHeader('Set-Cookie', clearSessionCookieHeader());
    return { ok: true };
  }),

  // Any authenticated user can change their own password
  changePassword: protectedProcedure
    .input(z.object({
      currentPassword: z.string().min(1),
      newPassword: z.string().min(SENHA_MINIMA, SENHA_MINIMA_MSG),
    }))
    .mutation(async ({ input, ctx }) => {
      const [user] = await db.select().from(users).where(eq(users.id, ctx.user.id));
      if (!user) throw new Error('Usuário não encontrado');
      if (!verifyPassword(input.currentPassword, user.passwordHash)) {
        throw new Error('Senha atual incorreta');
      }
      const newHash = hashPassword(input.newPassword);
      await db.update(users)
        .set({ passwordHash: newHash, mustChangePassword: false })
        .where(eq(users.id, ctx.user.id));
      cacheInvalidate(`auth:me:${ctx.user.id}`);
      cacheInvalidate(`user:${ctx.user.id}`);
      // O pv do token mudou com a senha: reemite o cookie para não derrubar quem trocou.
      const token = signToken({ id: user.id, email: user.email, name: user.name, role: user.role }, newHash);
      ctx.res.setHeader('Set-Cookie', sessionCookieHeader(token));
      return { ok: true };
    }),

  forceChangePassword: protectedProcedure
    .input(z.object({ newPassword: z.string().min(SENHA_MINIMA, SENHA_MINIMA_MSG) }))
    .mutation(async ({ input, ctx }) => {
      const [user] = await db.select().from(users).where(eq(users.id, ctx.user.id));
      if (!user) throw new Error('Usuário não encontrado');
      if (!user.mustChangePassword) throw new Error('Operação não permitida');
      const newHash = hashPassword(input.newPassword);
      await db.update(users)
        .set({ passwordHash: newHash, mustChangePassword: false })
        .where(eq(users.id, ctx.user.id));
      cacheInvalidate(`auth:me:${ctx.user.id}`);
      cacheInvalidate(`user:${ctx.user.id}`);
      // O pv do token mudou com a senha: reemite o cookie para não derrubar quem trocou.
      const token = signToken({ id: user.id, email: user.email, name: user.name, role: user.role }, newHash);
      ctx.res.setHeader('Set-Cookie', sessionCookieHeader(token));
      return { ok: true };
    }),

  adminResetPassword: adminProcedure
    .input(z.object({ userId: z.number() }))
    .mutation(async ({ input }) => {
      const [user] = await db.select().from(users).where(eq(users.id, input.userId));
      if (!user) throw new Error('Usuário não encontrado');
      const generated = generatePassword();
      await db.update(users)
        .set({ passwordHash: hashPassword(generated), mustChangePassword: true })
        .where(eq(users.id, input.userId));
      cacheInvalidate(`auth:me:${input.userId}`);
      cacheInvalidate(`user:${input.userId}`);
      return { name: user.name, email: user.email, generatedPassword: generated };
    }),

  emergencyReset: publicProcedure
    .input(z.object({ email: z.string().email(), secret: z.string().min(1), desligarDuplaVerificacao: z.boolean().optional() }))
    .mutation(async ({ input, ctx }) => {
      const ip = getClientIp(ctx.req);
      if (emergencyThrottle.isBlocked(ip, input.email)) {
        throw new TRPCError({ code: 'TOO_MANY_REQUESTS', message: 'Muitas tentativas. Tente novamente em alguns minutos.' });
      }

      // Contador compartilhado entre instâncias. Aqui FALHA FECHADA: sem o contador, a recuperação de emergência
      // (que redefine a senha de um admin) não roda.
      const chavesEmergencia = [chaveHash('emerg:ipemail', ip, input.email), chaveHash('emerg:email', input.email)];
      const indisponivel = new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Recuperação indisponível no momento. Tente novamente em instantes.' });
      try {
        if (await bloqueadoCompartilhado(crmAttemptsDb, [
          { chave: chavesEmergencia[0], max: EMERGENCIA_MAX_IP_EMAIL }, { chave: chavesEmergencia[1], max: EMERGENCIA_MAX_EMAIL },
        ], { falhaFechada: true })) {
          throw new TRPCError({ code: 'TOO_MANY_REQUESTS', message: 'Muitas tentativas. Tente novamente em alguns minutos.' });
        }
      } catch (e) { throw e instanceof ContadorIndisponivel ? indisponivel : e; }

      const envSecret = process.env.ADMIN_RESET_SECRET;
      const genericError = 'Credenciais de recuperação inválidas';

      if (!envSecret || !safeEqual(input.secret, envSecret)) {
        emergencyThrottle.fail(ip, input.email);
        try { await registrarFalhaCompartilhada(crmAttemptsDb, chavesEmergencia, { falhaFechada: true }); }
        catch (e) { throw e instanceof ContadorIndisponivel ? indisponivel : e; }
        throw new TRPCError({ code: 'UNAUTHORIZED', message: genericError });
      }

      const [user] = await db.select().from(users).where(emailEquals(users.email, input.email));
      if (!user || user.role !== 'admin') {
        throw new TRPCError({ code: 'UNAUTHORIZED', message: genericError });
      }

      emergencyThrottle.succeed(ip, input.email);
      const generated = generatePassword();
      // Perdeu o celular do autenticador e os códigos de recuperação? Com este pedido explícito, a recuperação de
      // emergência (que exige ADMIN_RESET_SECRET) também desliga a dupla verificação deste admin.
      const desligarTotp = input.desligarDuplaVerificacao === true;
      await db.update(users)
        .set({ passwordHash: hashPassword(generated), mustChangePassword: true, ...(desligarTotp ? CAMPOS_TOTP_LIMPOS : {}) })
        .where(eq(users.id, user.id));
      invalidarCacheUsuario(user.id);
      return { name: user.name, generatedPassword: generated, duplaVerificacaoDesligada: desligarTotp && !!user.totpEnabledAt };
    }),

  requestPasswordReset: publicProcedure
    .input(z.object({ email: z.string().email() }))
    // Duração mínima fixa em TODOS os caminhos (e-mail inexistente, limite de 3 links, envio): o tempo
    // não revela se o e-mail está cadastrado. Falha no envio também vira a resposta genérica.
    .mutation(({ input }) => comTempoMinimo(RESET_TEMPO_MINIMO_MS, async () => {
      const [user] = await db.select().from(users).where(emailEquals(users.email, input.email));
      if (!user) return { ok: true };

      // Limite por e-mail: no máximo 3 links ainda não usados nos últimos 15 min.
      // Acima disso devolve a mesma resposta genérica, sem enviar (anti-spam de caixa postal).
      const [recent] = await db.select({ n: count() }).from(passwordResetTokens).where(and(
        eq(passwordResetTokens.userId, user.id),
        isNull(passwordResetTokens.usedAt),
        gt(passwordResetTokens.createdAt, new Date(Date.now() - 15 * 60 * 1000)),
      ));
      if (Number(recent?.n ?? 0) >= 3) return { ok: true };

      const token = randomBytes(32).toString('hex');
      const expiresAt = new Date(Date.now() + 30 * 60 * 1000);

      // O banco guarda só o SHA-256; o link do e-mail leva o token em claro (ver server/lib/resetToken.ts).
      await db.insert(passwordResetTokens).values({
        userId: user.id,
        token: hashResetToken(token),
        expiresAt,
      });

      const baseUrl = process.env.PUBLIC_APP_URL ?? 'https://lembretes.salvitarn.com.br';
      const resetLink = `${baseUrl}/?reset=${token}`;

      const html = `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="UTF-8"/></head>
<body style="margin:0;padding:0;background:#f4f4f4;font-family:system-ui,Arial,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f4f4;">
<tr><td align="center" style="padding:24px 8px;">
<table width="600" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;width:100%;background:#fff;border-radius:8px;overflow:hidden;box-shadow:0 1px 4px rgba(0,0,0,.08);">
<tr><td style="padding:32px 32px 24px;">
<p style="margin:0 0 16px;font-size:15px;color:#444;">Olá, <strong>${escapeHtml(user.name)}</strong>!</p>
<p style="margin:0 0 16px;font-size:15px;color:#444;">Recebemos uma solicitação para redefinir sua senha. Clique no botão abaixo para criar uma nova senha:</p>
<table cellpadding="0" cellspacing="0" border="0" style="margin:24px auto;">
<tr><td style="background:#0C3680;border-radius:6px;">
<a href="${resetLink}" style="display:block;padding:14px 32px;color:#fff;text-decoration:none;font-size:15px;font-weight:bold;">Redefinir minha senha</a>
</td></tr></table>
<p style="margin:16px 0 0;font-size:13px;color:#888;">Se você não solicitou essa alteração, ignore este e-mail. O link expira em 30 minutos.</p>
<p style="margin:16px 0 0;font-size:12px;color:#aaa;word-break:break-all;">Link direto: ${resetLink}</p>
</td></tr>
<tr><td style="background:#f4f4f4;padding:16px 32px;border-top:1px solid #e0e0e0;text-align:center;">
<p style="margin:0;font-size:12px;color:#888;"><strong>Sal Vita</strong> — Sistema de Gestão</p>
</td></tr>
</table></td></tr></table></body></html>`;

      try {
        await sendEmail(user.email, 'Recuperação de Senha — Sal Vita', html);
      } catch (err) {
        console.error('[auth.requestPasswordReset] envio falhou:', err instanceof Error ? err.name : 'erro');
      }
      return { ok: true };
    })),

  resetPasswordWithToken: publicProcedure
    .input(z.object({
      token: z.string().min(1).max(200),
      newPassword: z.string().min(SENHA_MINIMA, SENHA_MINIMA_MSG),
    }))
    .mutation(async ({ input }) => {
      // Consome o token de forma atômica ANTES de trocar a senha: duas requisições
      // simultâneas com o mesmo link não passam as duas (só um UPDATE devolve linha).
      const now = new Date();
      const [resetToken] = await db.update(passwordResetTokens)
        .set({ usedAt: now })
        .where(and(
          // Formato novo (hash) OU legado em claro (válido por até 30 min após o deploy). O legado exclui
          // linhas `sha256:` para que um hash vazado não sirva como se fosse um token em claro.
          or(
            eq(passwordResetTokens.token, hashResetToken(input.token)),
            and(eq(passwordResetTokens.token, input.token), notLike(passwordResetTokens.token, `${PREFIXO_HASH_RESET}%`)),
          ),
          isNull(passwordResetTokens.usedAt),
          gt(passwordResetTokens.expiresAt, now),
        ))
        .returning({ userId: passwordResetTokens.userId });

      if (!resetToken) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'Link inválido ou expirado. Solicite uma nova recuperação.' });
      }

      const [user] = await db.select().from(users).where(eq(users.id, resetToken.userId));
      if (!user) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'Usuário não encontrado.' });
      }

      await db.update(users)
        .set({ passwordHash: hashPassword(input.newPassword), mustChangePassword: false })
        .where(eq(users.id, user.id));
      // Invalida os demais links pendentes do usuário (um e-mail antigo não vale mais).
      await db.update(passwordResetTokens)
        .set({ usedAt: now })
        .where(and(eq(passwordResetTokens.userId, user.id), isNull(passwordResetTokens.usedAt)));

      cacheInvalidate(`auth:me:${user.id}`);
      cacheInvalidate(`user:${user.id}`);
      return { ok: true, name: user.name };
    }),
});
