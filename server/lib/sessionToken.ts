// Revogação do JWT sem coluna nova: o token carrega `pv`, uma impressão digital da
// senha (HMAC do passwordHash com o JWT_SECRET). Trocou/redefiniu a senha → o pv do
// banco muda → tokens antigos deixam de valer. Funções puras (sem env, sem banco).
import { createHmac } from 'crypto';
import { safeEqual } from './safeEqual';

/** 16 hex do HMAC-SHA256(secret, passwordHash). Nunca guarde o hash em cache: só o pv. */
export function passwordVersion(secret: string, passwordHash: string): string {
  return createHmac('sha256', secret).update(passwordHash).digest('hex').slice(0, 16);
}

/**
 * true = o token vale para a senha atual (`currentPv`, calculado do banco). Sem pv não vale:
 * a compatibilidade com tokens antigos venceu (todos já expiraram, o JWT dura 7 dias).
 */
export function tokenMatchesPassword(decoded: { pv?: unknown } | null | undefined, currentPv: string): boolean {
  return typeof decoded?.pv === 'string' && safeEqual(decoded.pv, currentPv);
}

/**
 * Token que pode ir no corpo da resposta (`auth.login`/`auth.me`). Só a extensão Vita Zap precisa dele (Bearer);
 * o site usa o cookie HttpOnly. O navegador marca pedido vindo de página com Sec-Fetch-Site `same-origin`
 * (ou `same-site`, ex.: domínio premium) e o JavaScript não consegue forjar isso, então um XSS não o lê.
 * A extensão chega com `none`; clientes sem o cabeçalho continuam recebendo.
 */
export function tokenNoCorpo(secFetchSite: string | string[] | undefined, token: string | undefined): string | undefined {
  return secFetchSite === 'same-origin' || secFetchSite === 'same-site' ? undefined : token;
}
