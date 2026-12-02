import { beforeAll, describe, expect, it } from 'vitest';
import {
  base32Codificar, base32Decodificar, cifrarSegredo, codigoTotp, decifrarSegredo, gerarCodigosRecuperacao, gerarSegredoTotp,
  hashCodigoRecuperacao, hotp, normalizarCodigoRecuperacao, otpauthUri, passoDe, tipoDoCodigo, verificarTotp,
} from '../server/lib/totp';
import { precisaAtivarTotp, validarSegundoFator, TOTP_MAX_FALHAS, type ArmazenamentoTotp, type ContadorTotp } from '../server/lib/totpFluxo';
import { bloqueioDeAcesso, canProceed, MSG_ATIVE_TOTP, MSG_TROQUE_SENHA } from '../server/lib/authGate';

beforeAll(() => { process.env.JWT_SECRET = 'teste-jwt-secret-apenas-para-vitest-0123456789'; delete process.env.TOTP_ENC_KEY; });

// Segredos do Apêndice B do RFC 6238 (ASCII), um por algoritmo.
const SEG = {
  sha1: Buffer.from('12345678901234567890'),
  sha256: Buffer.from('12345678901234567890123456789012'),
  sha512: Buffer.from('1234567890123456789012345678901234567890123456789012345678901234'),
};
const VETORES: Array<[number, string, string, string]> = [
  // tempo (s), SHA1, SHA256, SHA512 — 8 dígitos
  [59, '94287082', '46119246', '90693936'],
  [1111111109, '07081804', '68084774', '25091201'],
  [1111111111, '14050471', '67062674', '99943326'],
  [1234567890, '89005924', '91819424', '93441116'],
  [2000000000, '69279037', '90698825', '38618901'],
  [20000000000, '65353130', '77737706', '47863826'],
];

describe('TOTP — vetores do RFC 6238', () => {
  for (const [t, sha1, sha256, sha512] of VETORES) {
    it(`t=${t}`, () => {
      expect(codigoTotp(SEG.sha1, t * 1000, { digitos: 8, algoritmo: 'sha1' })).toBe(sha1);
      expect(codigoTotp(SEG.sha256, t * 1000, { digitos: 8, algoritmo: 'sha256' })).toBe(sha256);
      expect(codigoTotp(SEG.sha512, t * 1000, { digitos: 8, algoritmo: 'sha512' })).toBe(sha512);
    });
  }
  it('HOTP: vetores do RFC 4226 (contadores 0 a 3)', () => {
    expect([0, 1, 2, 3].map(c => hotp(SEG.sha1, c))).toEqual(['755224', '287082', '359152', '969429']);
  });
  it('passo de 30 s', () => {
    expect(passoDe(59_000)).toBe(1);
    expect(passoDe(60_000)).toBe(2);
  });
});

describe('base32', () => {
  it('vetores do RFC 4648 (sem preenchimento)', () => {
    const casos: Array<[string, string]> = [['', ''], ['f', 'MY'], ['fo', 'MZXQ'], ['foo', 'MZXW6'], ['foob', 'MZXW6YQ'], ['fooba', 'MZXW6YTB'], ['foobar', 'MZXW6YTBOI']];
    for (const [txt, b32] of casos) {
      expect(base32Codificar(Buffer.from(txt))).toBe(b32);
      expect(base32Decodificar(b32).toString()).toBe(txt);
    }
  });
  it('aceita minúsculas, espaço e "="; rejeita lixo', () => {
    expect(base32Decodificar('mzxw 6ytb oi======').toString()).toBe('foobar');
    expect(() => base32Decodificar('MZ1W')).toThrow();
  });
  it('segredo novo: 32 caracteres base32 (160 bits), diferente a cada vez', () => {
    const a = gerarSegredoTotp(), b = gerarSegredoTotp();
    expect(a).toMatch(/^[A-Z2-7]{32}$/);
    expect(a).not.toBe(b);
    expect(base32Decodificar(a)).toHaveLength(20);
  });
});

describe('verificarTotp — janela e reuso', () => {
  const segredo = base32Codificar(SEG.sha1);
  const T0 = 1_700_000_010_000; // instante fixo
  const passo = passoDe(T0);
  const cod = (p: number) => hotp(SEG.sha1, p);

  it('aceita o passo atual e devolve o passo', () => {
    expect(verificarTotp(segredo, cod(passo), { agora: T0 })).toEqual({ ok: true, passo });
  });
  it('janela ±1: aceita o passo anterior e o seguinte; recusa 2 passos de distância', () => {
    expect(verificarTotp(segredo, cod(passo - 1), { agora: T0 })).toEqual({ ok: true, passo: passo - 1 });
    expect(verificarTotp(segredo, cod(passo + 1), { agora: T0 })).toEqual({ ok: true, passo: passo + 1 });
    expect(verificarTotp(segredo, cod(passo - 2), { agora: T0 })).toEqual({ ok: false, motivo: 'invalido' });
    expect(verificarTotp(segredo, cod(passo + 2), { agora: T0 })).toEqual({ ok: false, motivo: 'invalido' });
  });
  it('janela configurável', () => {
    expect(verificarTotp(segredo, cod(passo - 2), { agora: T0, janela: 2 }).ok).toBe(true);
    expect(verificarTotp(segredo, cod(passo - 1), { agora: T0, janela: 0 }).ok).toBe(false);
  });
  it('reuso: passo igual ou anterior ao último aceito é recusado; passo maior passa', () => {
    expect(verificarTotp(segredo, cod(passo), { agora: T0, ultimoPasso: passo })).toEqual({ ok: false, motivo: 'reutilizado' });
    expect(verificarTotp(segredo, cod(passo - 1), { agora: T0, ultimoPasso: passo })).toEqual({ ok: false, motivo: 'reutilizado' });
    expect(verificarTotp(segredo, cod(passo + 1), { agora: T0, ultimoPasso: passo })).toEqual({ ok: true, passo: passo + 1 });
  });
  it('formato: só 6 dígitos (espaços são ignorados)', () => {
    const c = cod(passo);
    expect(verificarTotp(segredo, `${c.slice(0, 3)} ${c.slice(3)}`, { agora: T0 }).ok).toBe(true);
    for (const ruim of ['', '12345', '1234567', 'abcdef', '12 34 5x']) expect(verificarTotp(segredo, ruim, { agora: T0 }).ok).toBe(false);
  });
  it('código de outro segredo é recusado', () => {
    expect(verificarTotp(gerarSegredoTotp(), cod(passo), { agora: T0 }).ok).toBe(false);
  });
});

describe('otpauth://', () => {
  it('monta a URI que os aplicativos leem', () => {
    const u = new URL(otpauthUri('JBSWY3DPEHPK3PXP', 'admin@sal.com.br'));
    expect(u.protocol).toBe('otpauth:');
    expect(u.host).toBe('totp');
    expect(decodeURIComponent(u.pathname)).toBe('/Sal Vita CRM:admin@sal.com.br');
    expect(u.searchParams.get('secret')).toBe('JBSWY3DPEHPK3PXP');
    expect(u.searchParams.get('issuer')).toBe('Sal Vita CRM');
    expect(u.searchParams.get('digits')).toBe('6');
    expect(u.searchParams.get('period')).toBe('30');
  });
});

describe('cifra do segredo', () => {
  it('ida e volta; texto cifrado não contém o segredo e muda a cada vez', () => {
    const s = gerarSegredoTotp();
    const a = cifrarSegredo(s, 7), b = cifrarSegredo(s, 7);
    expect(a).toMatch(/^v1\./);
    expect(a).not.toContain(s);
    expect(a).not.toBe(b);
    expect(decifrarSegredo(a, 7)).toBe(s);
  });
  it('o texto cifrado de um usuário não abre em outro (AAD) nem adulterado', () => {
    const a = cifrarSegredo(gerarSegredoTotp(), 7);
    expect(() => decifrarSegredo(a, 8)).toThrow();
    const partes = a.split('.');
    partes[3] = partes[3].slice(0, -2) + (partes[3].endsWith('AA') ? 'BB' : 'AA');
    expect(() => decifrarSegredo(partes.join('.'), 7)).toThrow();
    expect(() => decifrarSegredo('lixo', 7)).toThrow();
  });
  it('TOTP_ENC_KEY, quando existe, troca a chave; sem ela funciona derivando de JWT_SECRET', () => {
    const s = gerarSegredoTotp();
    const sem = cifrarSegredo(s, 1);
    process.env.TOTP_ENC_KEY = 'outra-chave-so-para-teste-0123456789abcdef';
    try {
      expect(() => decifrarSegredo(sem, 1)).toThrow();
      const com = cifrarSegredo(s, 1);
      expect(decifrarSegredo(com, 1)).toBe(s);
    } finally { delete process.env.TOTP_ENC_KEY; }
    expect(decifrarSegredo(sem, 1)).toBe(s);
  });
});

describe('códigos de recuperação', () => {
  it('8 códigos distintos no formato XXXXX-XXXXX, sem I, O, 0, 1', () => {
    const c = gerarCodigosRecuperacao();
    expect(c).toHaveLength(8);
    expect(new Set(c).size).toBe(8);
    for (const x of c) expect(x).toMatch(/^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/);
  });
  it('hash estável e independente de caixa/hífen/espaço; não contém o código', () => {
    const h = hashCodigoRecuperacao('ABCDE-FGHJK');
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(hashCodigoRecuperacao('abcde fghjk')).toBe(h);
    expect(hashCodigoRecuperacao('ABCDEFGHJK')).toBe(h);
    expect(hashCodigoRecuperacao('ABCDE-FGHJL')).not.toBe(h);
    expect(normalizarCodigoRecuperacao(' ab-cd ')).toBe('ABCD');
  });
  it('tipoDoCodigo separa app e recuperação', () => {
    expect(tipoDoCodigo('123 456')).toBe('totp');
    expect(tipoDoCodigo('abcde-fghjk')).toBe('recuperacao');
    expect(tipoDoCodigo('12345')).toBe('invalido');
    expect(tipoDoCodigo('')).toBe('invalido');
  });
});

// ── Fluxo com armazenamento e contador em memória ─────────────────────────────

function ambiente() {
  const segredo = gerarSegredoTotp();
  const codigos = gerarCodigosRecuperacao();
  const estado = { lastStep: null as number | null, hashes: codigos.map(hashCodigoRecuperacao), falhas: 0 };
  const usuario = () => ({ id: 5, totpSecretEnc: cifrarSegredo(segredo, 5), totpLastStep: estado.lastStep });
  const armazenamento: ArmazenamentoTotp = {
    async consumirPasso(_id, passo) { if (estado.lastStep !== null && estado.lastStep >= passo) return false; estado.lastStep = passo; return true; },
    async consumirRecuperacao(_id, hash) { const i = estado.hashes.indexOf(hash); if (i < 0) return false; estado.hashes.splice(i, 1); return true; },
  };
  const contador: ContadorTotp = {
    async bloqueado() { return estado.falhas >= TOTP_MAX_FALHAS; },
    async falhar() { estado.falhas++; },
    async limpar() { estado.falhas = 0; },
  };
  return { segredo, codigos, estado, usuario, armazenamento, contador };
}
const T = 1_700_000_010_000;
const bytes = (s: string) => base32Decodificar(s);

describe('validarSegundoFator', () => {
  it('código do app correto: ok, grava o passo e zera as falhas', async () => {
    const a = ambiente();
    a.estado.falhas = 3;
    const r = await validarSegundoFator({ usuario: a.usuario(), codigo: codigoTotp(bytes(a.segredo), T), armazenamento: a.armazenamento, contador: a.contador, agora: T });
    expect(r).toEqual({ ok: true, via: 'totp' });
    expect(a.estado.lastStep).toBe(passoDe(T));
    expect(a.estado.falhas).toBe(0);
  });
  it('o mesmo código não vale duas vezes (reuso)', async () => {
    const a = ambiente();
    const codigo = codigoTotp(bytes(a.segredo), T);
    const args = () => ({ usuario: a.usuario(), codigo, armazenamento: a.armazenamento, contador: a.contador, agora: T });
    expect((await validarSegundoFator(args())).ok).toBe(true);
    expect(await validarSegundoFator(args())).toEqual({ ok: false, motivo: 'invalido' });
    expect(a.estado.falhas).toBe(1);
  });
  it('corrida: dois pedidos com o mesmo código; só o primeiro grava o passo', async () => {
    const a = ambiente();
    const codigo = codigoTotp(bytes(a.segredo), T);
    const u = a.usuario(); // os dois leram lastStep = null
    const [r1, r2] = await Promise.all([1, 2].map(() => validarSegundoFator({ usuario: u, codigo, armazenamento: a.armazenamento, contador: a.contador, agora: T })));
    expect([r1.ok, r2.ok].filter(Boolean)).toHaveLength(1);
  });
  it('janela: código do passo anterior ainda vale; de dois passos atrás não', async () => {
    const a = ambiente();
    const antes = hotp(bytes(a.segredo), passoDe(T) - 1);
    expect((await validarSegundoFator({ usuario: a.usuario(), codigo: antes, armazenamento: a.armazenamento, contador: a.contador, agora: T })).ok).toBe(true);
    const b = ambiente();
    const longe = hotp(bytes(b.segredo), passoDe(T) - 2);
    expect((await validarSegundoFator({ usuario: b.usuario(), codigo: longe, armazenamento: b.armazenamento, contador: b.contador, agora: T })).ok).toBe(false);
  });
  it('5 erros bloqueiam; com o contador bloqueado nem o código certo passa', async () => {
    const a = ambiente();
    for (let i = 0; i < TOTP_MAX_FALHAS; i++) {
      expect(await validarSegundoFator({ usuario: a.usuario(), codigo: '000000', armazenamento: a.armazenamento, contador: a.contador, agora: T })).toEqual({ ok: false, motivo: 'invalido' });
    }
    expect(a.estado.falhas).toBe(5);
    const certo = codigoTotp(bytes(a.segredo), T);
    expect(await validarSegundoFator({ usuario: a.usuario(), codigo: certo, armazenamento: a.armazenamento, contador: a.contador, agora: T })).toEqual({ ok: false, motivo: 'bloqueado' });
    expect(a.estado.lastStep).toBeNull();
  });
  it('código de recuperação: vale uma vez só e é consumido', async () => {
    const a = ambiente();
    const [c1, c2] = a.codigos;
    const f = (codigo: string) => validarSegundoFator({ usuario: a.usuario(), codigo, armazenamento: a.armazenamento, contador: a.contador, agora: T });
    expect(await f(c1)).toEqual({ ok: true, via: 'recuperacao' });
    expect(a.estado.hashes).toHaveLength(7);
    expect(await f(c1)).toEqual({ ok: false, motivo: 'invalido' });
    expect(await f(c2.toLowerCase().replace('-', ' '))).toEqual({ ok: true, via: 'recuperacao' });
    expect(a.estado.hashes).toHaveLength(6);
  });
  it('código de recuperação errado conta como falha e também bloqueia', async () => {
    const a = ambiente();
    for (let i = 0; i < TOTP_MAX_FALHAS; i++) await validarSegundoFator({ usuario: a.usuario(), codigo: 'AAAAA-BBBBB', armazenamento: a.armazenamento, contador: a.contador, agora: T });
    expect(await validarSegundoFator({ usuario: a.usuario(), codigo: a.codigos[0], armazenamento: a.armazenamento, contador: a.contador, agora: T })).toEqual({ ok: false, motivo: 'bloqueado' });
  });
  it('lixo, vazio e segredo ilegível são recusados (e contam)', async () => {
    const a = ambiente();
    expect((await validarSegundoFator({ usuario: a.usuario(), codigo: 'xx', armazenamento: a.armazenamento, contador: a.contador })).ok).toBe(false);
    expect((await validarSegundoFator({ usuario: { ...a.usuario(), totpSecretEnc: 'v1.a.b.c' }, codigo: '123456', armazenamento: a.armazenamento, contador: a.contador })).ok).toBe(false);
    expect((await validarSegundoFator({ usuario: { ...a.usuario(), totpSecretEnc: null }, codigo: '123456', armazenamento: a.armazenamento, contador: a.contador })).ok).toBe(false);
    expect(a.estado.falhas).toBe(3);
  });
  it('contador indisponível: o erro sobe (login falha fechado)', async () => {
    const a = ambiente();
    const quebrado: ContadorTotp = { bloqueado: async () => { throw new Error('banco fora'); }, falhar: async () => {}, limpar: async () => {} };
    await expect(validarSegundoFator({ usuario: a.usuario(), codigo: '123456', armazenamento: a.armazenamento, contador: quebrado })).rejects.toThrow('banco fora');
  });
});

describe('obrigatoriedade (admin sem TOTP)', () => {
  it('só admin, só com a exigência ligada e só sem TOTP ativo', () => {
    expect(precisaAtivarTotp('admin', null, true)).toBe(true);
    expect(precisaAtivarTotp('admin', null, false)).toBe(false); // padrão: desligada
    expect(precisaAtivarTotp('admin', new Date(), true)).toBe(false);
    expect(precisaAtivarTotp('manager', null, true)).toBe(false);
    expect(precisaAtivarTotp('user', null, true)).toBe(false);
  });
  it('o gate libera só a tela de segurança, a conta e o logout; o resto é barrado', () => {
    const u = { mustSetupTotp: true };
    for (const ok of ['auth.me', 'auth.logout', 'auth.totpStatus', 'auth.totpSetupStart', 'auth.totpSetupConfirm', 'auth.changePassword', 'auth.forceChangePassword']) {
      expect(canProceed(u, ok), ok).toBe(true);
    }
    for (const bloqueado of ['tasks.list', 'faturamento.list', 'auth.totpSetRequired', 'auth.totpDisable', 'auth.adminResetPassword']) {
      expect(bloqueioDeAcesso(u, bloqueado), bloqueado).toBe(MSG_ATIVE_TOTP);
    }
  });
  it('sem a flag nada muda; trocar a senha continua vindo primeiro', () => {
    expect(canProceed({ mustSetupTotp: false }, 'tasks.list')).toBe(true);
    expect(canProceed({}, 'tasks.list')).toBe(true);
    expect(bloqueioDeAcesso({ mustChangePassword: true, mustSetupTotp: true }, 'tasks.list')).toBe(MSG_TROQUE_SENHA);
    expect(bloqueioDeAcesso({ mustChangePassword: true }, 'auth.totpSetupStart')).toBe(MSG_TROQUE_SENHA);
  });
});
