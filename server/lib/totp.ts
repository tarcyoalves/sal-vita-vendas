// Dupla verificação (TOTP, RFC 6238) do CRM — só node:crypto, sem dependência nova.
//
// Peças puras (sem banco): base32, HOTP/TOTP, janela e anti-reuso, URI otpauth://, cifra do segredo e
// códigos de recuperação. O fluxo de login/ativação vive em totpFluxo.ts e em routers/auth.ts.
//
// Chaves: o segredo TOTP fica CIFRADO no banco (AES-256-GCM, com o id do usuário como dado autenticado, para
// o texto cifrado de um admin não servir em outro). A chave vem de TOTP_ENC_KEY, se definida; senão é derivada
// de JWT_SECRET (HKDF). Sem a variável nova tudo funciona; trocar JWT_SECRET (ou TOTP_ENC_KEY) depois de ativar
// invalida os segredos já gravados — o admin então usa um código de recuperação ou a recuperação de emergência
// (ADMIN_RESET_SECRET) com "desligar dupla verificação".
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

export type AlgoritmoTotp = 'sha1' | 'sha256' | 'sha512';

const ALFABETO_BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Codificar(bytes: Uint8Array): string {
  let bits = 0, valor = 0, saida = '';
  for (const b of bytes) {
    valor = (valor << 8) | b;
    bits += 8;
    while (bits >= 5) {
      saida += ALFABETO_BASE32[(valor >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) saida += ALFABETO_BASE32[(valor << (5 - bits)) & 31];
  return saida;
}

/** Aceita minúsculas, espaços e "=" de preenchimento. Caractere fora do alfabeto → erro. */
export function base32Decodificar(texto: string): Buffer {
  const limpo = texto.toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0, valor = 0;
  const saida: number[] = [];
  for (const c of limpo) {
    const i = ALFABETO_BASE32.indexOf(c);
    if (i < 0) throw new Error('base32 inválido');
    valor = (valor << 5) | i;
    bits += 5;
    if (bits >= 8) {
      saida.push((valor >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(saida);
}

/** Segredo novo: 20 bytes aleatórios (160 bits, o tamanho do RFC 4226) em base32 (32 caracteres). */
export function gerarSegredoTotp(): string {
  return base32Codificar(randomBytes(20));
}

/** HOTP (RFC 4226) com truncamento dinâmico. */
export function hotp(segredo: Uint8Array, contador: number, digitos = 6, algoritmo: AlgoritmoTotp = 'sha1'): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(contador));
  const h = createHmac(algoritmo, segredo).update(msg).digest();
  const off = h[h.length - 1] & 0x0f;
  const bin = ((h[off] & 0x7f) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3];
  return String(bin % 10 ** digitos).padStart(digitos, '0');
}

export const PASSO_SEGUNDOS = 30;

/** Passo de tempo (RFC 6238) para um instante em ms. */
export function passoDe(agoraMs: number, passoSeg = PASSO_SEGUNDOS): number {
  return Math.floor(agoraMs / 1000 / passoSeg);
}

export function codigoTotp(
  segredo: Uint8Array, agoraMs: number,
  opts: { digitos?: number; algoritmo?: AlgoritmoTotp; passoSeg?: number } = {},
): string {
  return hotp(segredo, passoDe(agoraMs, opts.passoSeg), opts.digitos ?? 6, opts.algoritmo ?? 'sha1');
}

function iguais(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export type ResultadoVerificacaoTotp =
  | { ok: true; passo: number }
  | { ok: false; motivo: 'invalido' | 'reutilizado' };

/**
 * Confere um código de 6 dígitos contra o segredo (base32).
 * - Janela: aceita o passo atual e `janela` passos para cada lado (padrão ±1 = ±30 s de relógio torto).
 * - Anti-reuso: `ultimoPasso` é o último passo já aceito; passo igual ou anterior é recusado ('reutilizado').
 *   Quem chama deve gravar o passo aceito de forma atômica (ver consumirPasso em totpFluxo.ts).
 */
export function verificarTotp(
  segredoBase32: string, codigo: string,
  opts: { agora?: number; janela?: number; ultimoPasso?: number | null } = {},
): ResultadoVerificacaoTotp {
  const limpo = codigo.replace(/\s/g, '');
  if (!/^\d{6}$/.test(limpo)) return { ok: false, motivo: 'invalido' };
  const segredo = base32Decodificar(segredoBase32);
  const atual = passoDe(opts.agora ?? Date.now());
  const janela = opts.janela ?? 1;
  let achado: number | null = null;
  // Percorre a janela inteira, sem parar no primeiro acerto (tempo não revela em qual passo bateu).
  for (let p = atual - janela; p <= atual + janela; p++) {
    if (p < 0) continue;
    if (iguais(hotp(segredo, p), limpo)) achado = p;
  }
  if (achado === null) return { ok: false, motivo: 'invalido' };
  if (opts.ultimoPasso != null && achado <= opts.ultimoPasso) return { ok: false, motivo: 'reutilizado' };
  return { ok: true, passo: achado };
}

/** otpauth://totp/Emissor:conta?secret=...&issuer=Emissor — o que os apps leem no QR. */
export function otpauthUri(segredoBase32: string, conta: string, emissor = 'Sal Vita CRM'): string {
  const rotulo = `${encodeURIComponent(emissor)}:${encodeURIComponent(conta)}`;
  const q = new URLSearchParams({ secret: segredoBase32, issuer: emissor, algorithm: 'SHA1', digits: '6', period: String(PASSO_SEGUNDOS) });
  return `otpauth://totp/${rotulo}?${q.toString()}`;
}

// ── Cifra do segredo ─────────────────────────────────────────────────────────

function chaveDerivada(info: string): Buffer {
  const ikm = process.env.TOTP_ENC_KEY || process.env.JWT_SECRET;
  if (!ikm) throw new Error('JWT_SECRET (ou TOTP_ENC_KEY) é necessária para a dupla verificação');
  return Buffer.from(hkdfSync('sha256', ikm, Buffer.alloc(0), info, 32));
}

const b64 = (b: Buffer) => b.toString('base64url');

/** `v1.<iv>.<tag>.<texto cifrado>`; o id do usuário entra como dado autenticado (AAD). */
export function cifrarSegredo(segredoBase32: string, userId: number): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', chaveDerivada('sal-vita/totp/segredo/v1'), iv);
  c.setAAD(Buffer.from(`totp:${userId}`));
  const ct = Buffer.concat([c.update(segredoBase32, 'utf8'), c.final()]);
  return `v1.${b64(iv)}.${b64(c.getAuthTag())}.${b64(ct)}`;
}

/** Lança se o texto foi adulterado, é de outro usuário ou a chave mudou. */
export function decifrarSegredo(cifrado: string, userId: number): string {
  const [v, iv, tag, ct] = cifrado.split('.');
  if (v !== 'v1' || !iv || !tag || !ct) throw new Error('segredo TOTP em formato desconhecido');
  const d = createDecipheriv('aes-256-gcm', chaveDerivada('sal-vita/totp/segredo/v1'), Buffer.from(iv, 'base64url'));
  d.setAAD(Buffer.from(`totp:${userId}`));
  d.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([d.update(Buffer.from(ct, 'base64url')), d.final()]).toString('utf8');
}

// ── Códigos de recuperação ───────────────────────────────────────────────────

// 32 símbolos sem I, O, 0 e 1 (não se confundem no papel). 10 símbolos = 50 bits por código.
const ALFABETO_RECUPERACAO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const QTD_CODIGOS_RECUPERACAO = 8;

export function gerarCodigosRecuperacao(qtd = QTD_CODIGOS_RECUPERACAO): string[] {
  return Array.from({ length: qtd }, () => {
    const s = Array.from({ length: 10 }, () => ALFABETO_RECUPERACAO[randomInt(ALFABETO_RECUPERACAO.length)]).join('');
    return `${s.slice(0, 5)}-${s.slice(5)}`;
  });
}

/** Maiúsculas, sem hífen/espaço: "abcde fghjk" e "ABCDE-FGHJK" são o mesmo código. */
export function normalizarCodigoRecuperacao(texto: string): string {
  return texto.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** HMAC com chave derivada: o banco guarda só isto, nunca o código. */
export function hashCodigoRecuperacao(codigo: string): string {
  return createHmac('sha256', chaveDerivada('sal-vita/totp/recuperacao/v1')).update(normalizarCodigoRecuperacao(codigo)).digest('hex');
}

export type TipoCodigo = 'totp' | 'recuperacao' | 'invalido';

/** 6 dígitos = código do app; 10 letras/números = código de recuperação. */
export function tipoDoCodigo(texto: string): TipoCodigo {
  const n = normalizarCodigoRecuperacao(texto);
  if (/^\d{6}$/.test(n)) return 'totp';
  if (/^[A-Z2-9]{10}$/.test(n)) return 'recuperacao';
  return 'invalido';
}
