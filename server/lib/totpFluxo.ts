// Regras do segundo fator no login e na ativação, sem banco nem tRPC: tudo entra por interfaces
// (armazenamento e contador de tentativas), então os testes rodam com versões em memória.
import {
  decifrarSegredo, hashCodigoRecuperacao, tipoDoCodigo, verificarTotp,
} from './totp';

/** 5 códigos errados seguidos (por usuário, janela de 15 min do authAttempts) bloqueiam o segundo fator. */
export const TOTP_MAX_FALHAS = 5;

export interface UsuarioTotp {
  id: number;
  totpSecretEnc: string | null;
  totpLastStep: number | null;
}

export interface ArmazenamentoTotp {
  /** Grava `passo` como último aceito SÓ se for maior que o gravado (atômico). false = outro pedido chegou antes. */
  consumirPasso(userId: number, passo: number): Promise<boolean>;
  /** Remove o hash da lista SÓ se estiver nela (atômico). false = código inexistente ou já usado. */
  consumirRecuperacao(userId: number, hash: string): Promise<boolean>;
}

export interface ContadorTotp {
  bloqueado(): Promise<boolean>;
  falhar(): Promise<void>;
  limpar(): Promise<void>;
}

export type ResultadoSegundoFator =
  | { ok: true; via: 'totp' | 'recuperacao' }
  | { ok: false; motivo: 'bloqueado' | 'invalido' };

/**
 * Valida o código do segundo passo (app autenticador OU código de recuperação).
 * Exceções do contador (banco fora) sobem para quem chama decidir; no login a decisão é falhar fechado.
 */
export async function validarSegundoFator(args: {
  usuario: UsuarioTotp;
  codigo: string;
  armazenamento: ArmazenamentoTotp;
  contador: ContadorTotp;
  agora?: number;
}): Promise<ResultadoSegundoFator> {
  const { usuario, codigo, armazenamento, contador } = args;
  if (await contador.bloqueado()) return { ok: false, motivo: 'bloqueado' };

  const recusar = async (): Promise<ResultadoSegundoFator> => {
    await contador.falhar();
    return { ok: false, motivo: 'invalido' };
  };

  const tipo = tipoDoCodigo(codigo);
  if (tipo === 'totp') {
    if (!usuario.totpSecretEnc) return recusar();
    let segredo: string;
    try { segredo = decifrarSegredo(usuario.totpSecretEnc, usuario.id); }
    catch { return recusar(); }
    const r = verificarTotp(segredo, codigo, { agora: args.agora, ultimoPasso: usuario.totpLastStep });
    if (!r.ok) return recusar();
    // Dois pedidos com o mesmo código ao mesmo tempo: só o primeiro UPDATE condicional passa.
    if (!(await armazenamento.consumirPasso(usuario.id, r.passo))) return recusar();
    await contador.limpar();
    return { ok: true, via: 'totp' };
  }

  if (tipo === 'recuperacao') {
    if (!(await armazenamento.consumirRecuperacao(usuario.id, hashCodigoRecuperacao(codigo)))) return recusar();
    await contador.limpar();
    return { ok: true, via: 'recuperacao' };
  }

  return recusar();
}

/** Admin sem dupla verificação ativa, com a exigência ligada: só pode usar a tela de segurança. */
export function precisaAtivarTotp(role: string, totpEnabledAt: Date | null | undefined, exigirAdmins: boolean): boolean {
  return role === 'admin' && exigirAdmins && !totpEnabledAt;
}
