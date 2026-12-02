// Regras puras de acesso usadas por createContext/protectedProcedure (testáveis sem banco).

// Únicas procedures liberadas enquanto users.mustChangePassword = true:
// as que o próprio fluxo de troca de senha do AppShell usa.
const MUST_CHANGE_PASSWORD_ALLOWED = new Set([
  'auth.me',
  'auth.logout',
  'auth.changePassword',
  'auth.forceChangePassword',
]);

// Únicas procedures liberadas para um admin que ainda precisa ativar a dupla verificação
// (exigência ligada em Segurança da conta): ver a conta e ativar. Nada do painel.
const MUST_SETUP_TOTP_ALLOWED = new Set([
  'auth.me',
  'auth.logout',
  'auth.changePassword',
  'auth.forceChangePassword',
  'auth.totpStatus',
  'auth.totpSetupStart',
  'auth.totpSetupConfirm',
]);

export const MSG_TROQUE_SENHA = 'Troque a senha para continuar';
export const MSG_ATIVE_TOTP = 'Ative a dupla verificação para continuar (Segurança da conta)';

/** Atendente desativado (sellers.status='inactive') perde o acesso; admin nunca é barrado por isso. */
export function isSellerBlocked(role: string, sellerStatus: string | null | undefined): boolean {
  return role !== 'admin' && sellerStatus === 'inactive';
}

export interface UsuarioParaGate { mustChangePassword?: boolean | null; mustSetupTotp?: boolean | null }

/** Mensagem de FORBIDDEN quando a procedure `path` deve ser barrada para este usuário; null = pode seguir. */
export function bloqueioDeAcesso(user: UsuarioParaGate, path: string): string | null {
  if (user.mustChangePassword && !MUST_CHANGE_PASSWORD_ALLOWED.has(path)) return MSG_TROQUE_SENHA;
  if (user.mustSetupTotp && !MUST_SETUP_TOTP_ALLOWED.has(path)) return MSG_ATIVE_TOTP;
  return null;
}

/** false = bloquear (ver `bloqueioDeAcesso` para a mensagem). */
export function canProceed(user: UsuarioParaGate, path: string): boolean {
  return bloqueioDeAcesso(user, path) === null;
}
