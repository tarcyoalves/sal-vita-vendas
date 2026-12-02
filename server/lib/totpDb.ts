// Ligação do segundo fator com o banco do CRM e com o contador de tentativas (authAttempts).
import { and, eq, isNull, lt, or, sql } from 'drizzle-orm';
import { TRPCError } from '@trpc/server';
import { db } from '../db';
import { users } from '../db/schema';
import {
  bloqueadoCompartilhado, chaveHash, ContadorIndisponivel, crmAttemptsDb, limparCompartilhado, registrarFalhaCompartilhada,
} from './authAttempts';
import { TOTP_MAX_FALHAS, type ArmazenamentoTotp, type ContadorTotp } from './totpFluxo';

export const armazenamentoTotp: ArmazenamentoTotp = {
  async consumirPasso(userId, passo) {
    const r = await db.update(users).set({ totpLastStep: passo })
      .where(and(eq(users.id, userId), or(isNull(users.totpLastStep), lt(users.totpLastStep, passo))))
      .returning({ id: users.id });
    return r.length === 1;
  },
  async consumirRecuperacao(userId, hash) {
    const r = await db.update(users)
      .set({ totpRecoveryHashes: sql`array_remove(${users.totpRecoveryHashes}, ${hash})` })
      .where(and(eq(users.id, userId), sql`${hash} = ANY(${users.totpRecoveryHashes})`))
      .returning({ id: users.id });
    return r.length === 1;
  },
};

/**
 * Contador de erros do segundo fator por USUÁRIO (não por IP: um atacante com a senha e vários IPs não
 * ganha mais tentativas). Falha FECHADA: sem o contador no ar, o segundo fator não valida.
 */
export function contadorTotp(userId: number): ContadorTotp {
  const chave = chaveHash('totp:user', String(userId));
  const trad = <T>(p: Promise<T>) => p.catch((e) => {
    throw e instanceof ContadorIndisponivel
      ? new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Verificação indisponível no momento. Tente novamente em instantes.' })
      : e;
  });
  return {
    bloqueado: () => trad(bloqueadoCompartilhado(crmAttemptsDb, [{ chave, max: TOTP_MAX_FALHAS }], { falhaFechada: true })),
    falhar: () => trad(registrarFalhaCompartilhada(crmAttemptsDb, [chave], { falhaFechada: true })),
    limpar: () => limparCompartilhado(crmAttemptsDb, [chave]),
  };
}

export const MSG_CODIGO_BLOQUEADO = 'Muitas tentativas com código errado. Tente novamente em 15 minutos.';
export const MSG_CODIGO_INVALIDO = 'Código inválido. Confira o código do aplicativo (ele muda a cada 30 segundos) ou use um código de recuperação.';
export const MSG_PRECISA_CODIGO = 'Digite o código de 6 dígitos do aplicativo autenticador (dupla verificação).';
