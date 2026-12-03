import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { randomBytes } from 'node:crypto';

// Backup da extensão Vita Zap no CRM (03/12/2026). Armazém em memória; dados fictícios.
const h = vi.hoisted(() => {
  process.env.JWT_SECRET = 'teste-jwt-secret-apenas-para-vitest-0123456789';
  return { arm: null as unknown };
});
vi.mock('../server/db', () => ({ db: {}, sql: vi.fn() }));
vi.mock('../server/lib/zapBackupStore', () => ({ get armazemBackupSql() { return h.arm; } }));

import {
  ENVIOS_POR_DIA, MAX_COMPRIMIDO_BYTES, PARTE_DOWNLOAD_BYTES, TETO_GLOBAL_BYTES, baixarParte, enviarInput, montarResumo,
  planejarRetencao, receberParte, sha256Hex, validarMontagem,
  type ArmazemBackup, type EnviarInput, type MetaBackup,
} from '../server/lib/zapBackup';
import { zapBackupRouter } from '../server/routers/zapBackup';

interface Linha extends MetaBackup { bytes: Buffer }
function novoArmazem() {
  const s = {
    backups: [] as Linha[], partes: [] as Array<{ uploadId: string; parte: number; userId: number; b64: string }>,
    limite: new Map<string, number>(), proximoId: 1, faxinas: 0,
    usuarios: [] as Array<{ userId: number; nome: string; email: string }>,
  };
  const meta = (l: Linha): MetaBackup => { const { bytes: _b, ...m } = l; return m; };
  const arm: ArmazemBackup = {
    async limparPartesOrfas() { s.faxinas++; },
    async registrarEnvio(u, dia, max) { const k = `${u}|${dia}`; const n = s.limite.get(k) ?? 0; if (n >= max) return false; s.limite.set(k, n + 1); return true; },
    async acharPorSha(u, sha) { return s.backups.find((b) => b.userId === u && b.sha256 === sha)?.id ?? null; },
    async tocar(id, agora) { const b = s.backups.find((x) => x.id === id); if (b) b.criadoEm = agora; },
    async guardarParte(p) { s.partes = s.partes.filter((x) => !(x.uploadId === p.uploadId && x.parte === p.parte)); s.partes.push({ uploadId: p.uploadId, parte: p.parte, userId: p.userId, b64: p.base64 }); },
    async partesRecebidas(up, u) { return s.partes.filter((p) => p.uploadId === up && p.userId === u).map((p) => p.parte); },
    async lerPartes(up, u) { return s.partes.filter((p) => p.uploadId === up && p.userId === u).map((p) => ({ parte: p.parte, base64: p.b64 })); },
    async apagarPartes(up, u) { s.partes = s.partes.filter((p) => !(p.uploadId === up && p.userId === u)); },
    async inserirBackup(m, agora) { const id = s.proximoId++; const { base64, ...resto } = m; s.backups.push({ ...resto, id, criadoEm: agora, bytes: Buffer.from(base64, 'base64') }); return id; },
    async listarMetas() { return s.backups.map(meta); },
    async lerMeta(id) { const b = s.backups.find((x) => x.id === id); return b ? meta(b) : null; },
    async apagarBackups(ids) { s.backups = s.backups.filter((b) => !ids.includes(b.id)); },
    async lerFatia(id, off, n) { const b = s.backups.find((x) => x.id === id); return b ? { base64: b.bytes.subarray(off, off + n).toString('base64') } : null; },
    async usuariosParaResumo() { return s.usuarios; },
  };
  return { s, arm };
}

let ctx: ReturnType<typeof novoArmazem>;
let contador = 0;
const T0 = new Date('2026-12-03T14:45:00Z'); // 11:45 em Fortaleza

/** Backup fictício: JSON aleatório (pouco compressível, de propósito) comprimido em gzip. */
function fazerBackup(kb = 2) {
  contador++;
  const json = JSON.stringify({ formato: 2, contador, ruido: randomBytes(kb * 1024).toString('base64') });
  const gz = gzipSync(Buffer.from(json));
  return { gz, original: Buffer.byteLength(json), sha: sha256Hex(gz) };
}
function partir(gz: Buffer, n: number) {
  const tam = Math.ceil(gz.length / n);
  return Array.from({ length: n }, (_, i) => gz.subarray(i * tam, (i + 1) * tam).toString('base64'));
}
function entradas(b: ReturnType<typeof fazerBackup>, n = 1, extra: Partial<EnviarInput> = {}, uploadId = `up-${contador}-abcdefghijkl`): EnviarInput[] {
  return partir(b.gz, n).map((dados, i) => ({
    uploadId, parte: i + 1, totalPartes: n, dados, sha256: b.sha, tamanhoBytes: b.gz.length, tamanhoOriginal: b.original,
    versaoExtensao: '0.7.77', origem: 'automatico' as const, ...extra,
  }));
}
async function enviarTudo(userId: number, b: ReturnType<typeof fazerBackup>, n = 1, agora = T0, extra: Partial<EnviarInput> = {}) {
  let r;
  for (const e of entradas(b, n, extra)) r = await receberParte(ctx.arm, userId, enviarInput.parse(e), agora);
  return r!;
}
const dias = (d: number) => new Date(T0.getTime() + d * 3600_000);

beforeEach(() => { ctx = novoArmazem(); h.arm = ctx.arm; contador = 0; });

describe('envio em partes', () => {
  it('monta as partes na última e grava a cópia com os metadados', async () => {
    const b = fazerBackup(8);
    const es = entradas(b, 3);
    const r1 = await receberParte(ctx.arm, 7, es[0], T0);
    const r2 = await receberParte(ctx.arm, 7, es[1], T0);
    expect(r1).toMatchObject({ concluido: false, recebidas: 1, totalPartes: 3 });
    expect(r2).toMatchObject({ concluido: false, recebidas: 2 });
    expect(ctx.s.backups).toHaveLength(0);
    const r3 = await receberParte(ctx.arm, 7, es[2], T0);
    expect(r3).toMatchObject({ concluido: true, duplicado: false, tamanhoBytes: b.gz.length });
    expect(ctx.s.backups).toHaveLength(1);
    expect(ctx.s.backups[0]).toMatchObject({ userId: 7, sha256: b.sha, tamanhoOriginal: b.original, formato: 'gzip-json-v2', versaoExtensao: '0.7.77', origem: 'automatico' });
    expect(ctx.s.backups[0].bytes.equals(b.gz)).toBe(true);
    expect(ctx.s.partes).toHaveLength(0); // partes temporárias apagadas
  });

  it('aceita as partes fora de ordem depois da parte 1 e reenvio da mesma parte', async () => {
    const b = fazerBackup(8);
    const es = entradas(b, 3);
    await receberParte(ctx.arm, 7, es[0], T0);
    await receberParte(ctx.arm, 7, es[0], T0); // repetição da parte 1 (rede)
    await receberParte(ctx.arm, 7, es[2], T0);
    const r = await receberParte(ctx.arm, 7, es[1], T0);
    expect(r.concluido).toBe(true);
    expect(ctx.s.backups[0].bytes.equals(b.gz)).toBe(true);
    expect([...ctx.s.limite.values()]).toEqual([1]); // repetir a parte 1 não gasta o limite do dia
  });

  it('recusa parte que não é a 1 sem a 1 antes, e a faxina de órfãs roda no início do envio', async () => {
    const es = entradas(fazerBackup(), 2);
    await expect(receberParte(ctx.arm, 7, es[1], T0)).rejects.toThrow(/fora de ordem/);
    expect(ctx.s.faxinas).toBe(0);
    await receberParte(ctx.arm, 7, es[0], T0);
    expect(ctx.s.faxinas).toBe(1);
  });

  it('SHA-256 errado é recusado, nada é gravado e as partes não ficam de lixo', async () => {
    const b = fazerBackup();
    await expect(enviarTudo(7, b, 2, T0, { sha256: 'a'.repeat(64) })).rejects.toThrow(/SHA-256/);
    expect(ctx.s.backups).toHaveLength(0);
    expect(ctx.s.partes).toHaveLength(0);
  });

  it('recusa conteúdo que não é gzip, tamanho declarado diferente e tamanho original errado', async () => {
    const lixo = Buffer.from('isto nao e gzip, apenas texto qualquer de teste');
    const e = { sha256: sha256Hex(lixo), tamanhoBytes: lixo.length, tamanhoOriginal: 10 };
    expect(() => validarMontagem(lixo, e)).toThrow(/gzip/);
    const b = fazerBackup();
    expect(() => validarMontagem(b.gz, { sha256: b.sha, tamanhoBytes: b.gz.length + 1, tamanhoOriginal: b.original })).toThrow(/declarado/);
    expect(() => validarMontagem(b.gz, { sha256: b.sha, tamanhoBytes: b.gz.length, tamanhoOriginal: b.original + 5 })).toThrow(/tamanho original/);
    expect(() => validarMontagem(b.gz, { sha256: b.sha, tamanhoBytes: b.gz.length, tamanhoOriginal: b.original })).not.toThrow();
  });

  it('tamanho máximo: declarado acima de 8 MB é recusado já na parte 1, com mensagem clara', async () => {
    const b = fazerBackup();
    const e = enviarInput.parse({ ...entradas(b, 1)[0], tamanhoBytes: MAX_COMPRIMIDO_BYTES + 1 });
    await expect(receberParte(ctx.arm, 7, e, T0)).rejects.toThrow(/grande demais.*8 MB/);
    expect(ctx.s.partes).toHaveLength(0);
    expect(ctx.s.limite.size).toBe(0);
  });

  it('tamanho máximo: montagem com mais de 8 MB é recusada', () => {
    const grande = Buffer.alloc(MAX_COMPRIMIDO_BYTES + 1, 1);
    expect(() => validarMontagem(grande, { sha256: sha256Hex(grande), tamanhoBytes: grande.length, tamanhoOriginal: 1 })).toThrow(/grande demais/);
  });

  it('validação zod estrita: base64 inválido, parte > total, campo extra, parte acima de 3 MB', () => {
    const base = entradas(fazerBackup(), 1)[0];
    expect(enviarInput.safeParse(base).success).toBe(true);
    expect(enviarInput.safeParse({ ...base, dados: 'não é base64!' }).success).toBe(false);
    expect(enviarInput.safeParse({ ...base, parte: 2 }).success).toBe(false);
    expect(enviarInput.safeParse({ ...base, extra: 1 }).success).toBe(false);
    expect(enviarInput.safeParse({ ...base, sha256: 'ABC' }).success).toBe(false);
    expect(enviarInput.safeParse({ ...base, dados: 'A'.repeat(3 * 1024 * 1024 + 4) }).success).toBe(false);
    expect(enviarInput.safeParse({ ...base, dados: 'A'.repeat(3 * 1024 * 1024) }).success).toBe(true);
  });

  it('conteúdo idêntico ao já guardado só renova a data: não duplica nem gasta limite', async () => {
    const b = fazerBackup();
    await enviarTudo(7, b, 1, T0);
    const r = await enviarTudo(7, b, 1, dias(6));
    expect(r).toMatchObject({ concluido: true, duplicado: true });
    expect(ctx.s.backups).toHaveLength(1);
    expect(ctx.s.backups[0].criadoEm).toEqual(dias(6));
    expect([...ctx.s.limite.values()]).toEqual([1]);
  });
});

describe('retenção', () => {
  it('mantém só os 4 últimos de cada usuário e não mexe nos de outro', async () => {
    await enviarTudo(9, fazerBackup(), 1, T0);
    for (let i = 0; i < 6; i++) await enviarTudo(7, fazerBackup(), 1, dias(i * 6 - 30)); // 6 envios em dias distintos
    const meus = ctx.s.backups.filter((b) => b.userId === 7).sort((a, b) => a.criadoEm.getTime() - b.criadoEm.getTime());
    expect(meus).toHaveLength(4);
    expect(ctx.s.backups.filter((b) => b.userId === 9)).toHaveLength(1);
    // os que ficaram são os mais recentes
    expect(meus[0].id).toBeGreaterThan(2);
  });

  it('teto global: apaga as mais antigas de quem tem mais cópias, nunca a mais recente de ninguém', () => {
    const MB = 1024 * 1024;
    const m = (id: number, userId: number, dia: number, mb: number) => ({ id, userId, criadoEm: new Date(Date.UTC(2026, 11, dia)), tamanhoBytes: mb * MB });
    const metas = [
      m(1, 1, 1, 12), m(2, 1, 2, 12), m(3, 1, 3, 12), m(4, 1, 4, 12), // usuário 1: 48 MB
      m(5, 2, 3, 12), m(6, 2, 4, 12), // usuário 2: 24 MB
      m(7, 3, 4, 8), // usuário 3: só 1 cópia
    ]; // 80 MB
    const apagar = planejarRetencao(metas);
    const restante = metas.filter((x) => !apagar.includes(x.id));
    expect(restante.reduce((s, x) => s + x.tamanhoBytes, 0)).toBeLessThanOrEqual(TETO_GLOBAL_BYTES);
    // a mais recente de cada usuário sobrevive
    for (const id of [4, 6, 7]) expect(apagar).not.toContain(id);
    // começa por quem tem mais cópias (usuário 1) e pela mais antiga dele
    expect(apagar[0]).toBe(1);
  });

  it('teto impossível de cumprir: só restam as mais recentes e nada além disso é apagado', () => {
    const MB = 1024 * 1024;
    const metas = [1, 2, 3].map((u) => ({ id: u, userId: u, criadoEm: new Date('2026-12-01T00:00:00Z'), tamanhoBytes: 30 * MB }));
    expect(planejarRetencao(metas)).toEqual([]);
  });

  it('o envio aplica o teto e a cópia nova do próprio usuário nunca é apagada', async () => {
    const b1 = fazerBackup(); await enviarTudo(1, b1, 1, dias(-48));
    const b2 = fazerBackup(); await enviarTudo(1, b2, 1, dias(-24));
    // simula espaço quase cheio: aumenta o tamanho registrado de uma cópia antiga
    ctx.s.backups[0].tamanhoBytes = 51 * 1024 * 1024;
    const b3 = fazerBackup(); const r = await enviarTudo(1, b3, 1, T0);
    expect(r.concluido && r.apagados).toBeGreaterThanOrEqual(1);
    expect(ctx.s.backups.some((b) => b.sha256 === b3.sha)).toBe(true);
  });
});

describe('limite de frequência', () => {
  it(`no máximo ${ENVIOS_POR_DIA} envios por dia por usuário; outro usuário e o dia seguinte não são afetados`, async () => {
    for (let i = 0; i < ENVIOS_POR_DIA; i++) await enviarTudo(7, fazerBackup(), 1, dias(i));
    await expect(enviarTudo(7, fazerBackup(), 1, dias(7))).rejects.toThrow(/Limite de 6 backups por dia/);
    await expect(enviarTudo(8, fazerBackup(), 1, dias(7))).resolves.toMatchObject({ concluido: true });
    await expect(enviarTudo(7, fazerBackup(), 1, dias(30))).resolves.toMatchObject({ concluido: true }); // outro dia
    expect(ctx.s.backups.filter((b) => b.userId === 7).length).toBeLessThanOrEqual(4); // retenção segue valendo
  });
});

describe('download e permissões', () => {
  it('baixar devolve as partes (≤ 2 MiB brutos) que remontam o gzip original', async () => {
    const b = fazerBackup(PARTE_DOWNLOAD_BYTES / 1024 * 1.5); // ~3 MiB de ruído → 2 partes
    await enviarTudo(7, b, 3);
    const id = ctx.s.backups[0].id;
    const p1 = await baixarParte(ctx.arm, { id: 7, role: 'user' }, { id, parte: 1 });
    expect(p1.totalPartes).toBeGreaterThanOrEqual(2);
    const bufs = [Buffer.from(p1.dados, 'base64')];
    for (let p = 2; p <= p1.totalPartes; p++) bufs.push(Buffer.from((await baixarParte(ctx.arm, { id: 7, role: 'user' }, { id, parte: p })).dados, 'base64'));
    expect(Buffer.concat(bufs).equals(b.gz)).toBe(true);
    await expect(baixarParte(ctx.arm, { id: 7, role: 'user' }, { id, parte: 99 })).rejects.toThrow(/inexistente/);
  });

  it('atendente baixa só o próprio; admin e gerente baixam qualquer um', async () => {
    await enviarTudo(7, fazerBackup(), 1);
    const id = ctx.s.backups[0].id;
    await expect(baixarParte(ctx.arm, { id: 8, role: 'user' }, { id, parte: 1 })).rejects.toThrow(/não encontrado/);
    await expect(baixarParte(ctx.arm, { id: 7, role: 'user' }, { id, parte: 1 })).resolves.toMatchObject({ id });
    await expect(baixarParte(ctx.arm, { id: 1, role: 'admin' }, { id, parte: 1 })).resolves.toMatchObject({ id });
    await expect(baixarParte(ctx.arm, { id: 2, role: 'manager' }, { id, parte: 1 })).resolves.toMatchObject({ id });
  });

  const chamador = (role: string, id: number) => zapBackupRouter.createCaller({
    user: { id, email: 'a@b.c', name: 'Ana', role, mustChangePassword: false, mustSetupTotp: false }, req: { headers: {} }, res: {},
  } as never);

  it('router: sem login nada funciona; listarMeus só devolve os meus e sem conteúdo', async () => {
    const anonimo = zapBackupRouter.createCaller({ user: null, req: { headers: {} }, res: {} } as never);
    await expect(anonimo.listarMeus()).rejects.toThrow();
    await enviarTudo(7, fazerBackup(), 1);
    await enviarTudo(8, fazerBackup(), 1);
    const meus = await chamador('user', 7).listarMeus();
    expect(meus).toHaveLength(1);
    expect(meus[0].userId).toBe(7);
    expect(Object.keys(meus[0])).not.toContain('bytes');
    expect(Object.keys(meus[0])).not.toContain('dados');
  });

  it('router: resumoEquipe só para admin/gerente; atendente leva FORBIDDEN', async () => {
    await expect(chamador('user', 7).resumoEquipe()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(chamador('admin', 1).resumoEquipe()).resolves.toHaveProperty('itens');
    await expect(chamador('manager', 2).resumoEquipe()).resolves.toHaveProperty('itens');
  });

  it('router: enviar usa o usuário da sessão (não aceita userId no corpo)', async () => {
    const b = fazerBackup();
    const [e] = entradas(b, 1);
    await expect(chamador('user', 7).enviar({ ...e, userId: 99 } as never)).rejects.toThrow();
    const r = await chamador('user', 7).enviar(e);
    expect(r.concluido).toBe(true);
    expect(ctx.s.backups[0].userId).toBe(7);
  });
});

describe('resumo da equipe', () => {
  it('alerta quem nunca enviou ou está há mais de 2 dias sem backup; soma o espaço usado', async () => {
    const agora = new Date('2026-12-10T12:00:00Z');
    const mk = (id: number, userId: number, quando: string, tam: number): MetaBackup =>
      ({ id, userId, criadoEm: new Date(quando), tamanhoBytes: tam, tamanhoOriginal: tam * 5, versaoExtensao: '0.7.77', formato: 'gzip-json-v2', sha256: 'x'.repeat(64), origem: 'automatico' });
    const r = montarResumo(
      [{ userId: 1, nome: 'Ana', email: 'a@x' }, { userId: 2, nome: 'Beto', email: 'b@x' }, { userId: 3, nome: 'Carla', email: 'c@x' }],
      [mk(1, 1, '2026-12-10T09:00:00Z', 1000), mk(2, 1, '2026-12-09T09:00:00Z', 900), mk(3, 2, '2026-12-07T09:00:00Z', 500)],
      agora,
    );
    const por = Object.fromEntries(r.itens.map((i) => [i.nome, i]));
    expect(por.Ana).toMatchObject({ situacao: 'ok', copias: 2, tamanhoBytes: 1000, ultimoId: 1 });
    expect(por.Beto).toMatchObject({ situacao: 'atrasado', copias: 1 });
    expect(por.Carla).toMatchObject({ situacao: 'nunca', copias: 0, ultimoEm: null });
    expect(r.usadoBytes).toBe(2400);
    expect(r.tetoBytes).toBe(TETO_GLOBAL_BYTES);
    expect(r.itens[0].nome).toBe('Carla'); // pendências primeiro
  });
});

describe('migração e arquivos', () => {
  const migrate = readFileSync('server/db/migrate.ts', 'utf8');

  it('o seed de tags roda DEPOIS de tasks.tags existir (bug de ordem corrigido)', () => {
    const seed = migrate.indexOf('INSERT INTO tags (name)\n    SELECT DISTINCT unnest(tags) FROM tasks');
    const alter = migrate.indexOf('ALTER TABLE tasks     ADD COLUMN IF NOT EXISTS tags ');
    expect(seed).toBeGreaterThan(-1);
    expect(alter).toBeGreaterThan(-1);
    expect(seed).toBeGreaterThan(alter);
    expect(migrate.match(/SELECT DISTINCT unnest\(tags\) FROM tasks/g)).toHaveLength(1);
  });

  it('as 3 tabelas novas são criadas na migração longa e na rede de segurança, com índice por usuário/data', () => {
    for (const t of ['zap_backups', 'zap_backup_partes', 'zap_backup_limite']) {
      expect(migrate).toContain(`CREATE TABLE IF NOT EXISTS ${t}`);
      expect(migrate).toContain(`to_regclass('public.${t}')`);
    }
    expect(migrate).toMatch(/CREATE INDEX IF NOT EXISTS zap_backups_user_criado_idx ON zap_backups\(user_id, criado_em DESC\)/);
    expect(migrate).toMatch(/\n {2}await ensureZapBackup\(\);/);
    expect(migrate).toMatch(/if \(!zapBackupOk\) await ensureZapBackup\(\)/);
    expect(migrate).toMatch(/const SCHEMA_VERSION = '\d{4}-\d{2}-\d{2}[a-z]?'/); // a versão sobe a cada migração: não fixar o valor
  });

  it('o router está registrado e o CRM não ganhou polling nem cron para o backup', () => {
    expect(readFileSync('server/routers/index.ts', 'utf8')).toContain('zapBackup: zapBackupRouter');
    expect(readFileSync('vercel.json', 'utf8')).not.toMatch(/zap-?backup/i);
    expect(readFileSync('client/src/components/ZapBackupsPanel.tsx', 'utf8')).not.toMatch(/refetchInterval|setInterval/);
  });

  it('o código do backup nunca escreve conteúdo em log', () => {
    for (const f of ['server/lib/zapBackup.ts', 'server/lib/zapBackupStore.ts', 'server/routers/zapBackup.ts']) {
      expect(readFileSync(f, 'utf8')).not.toMatch(/console\.(log|error|warn|info)/);
    }
  });

  it('medida de exemplo: JSON repetitivo de 1,5 MB comprime bem abaixo do teto', () => {
    const itens = Array.from({ length: 6000 }, (_, i) => ({ id: i, nome: `Cliente ${i}`, fase: 'novo', nota: 'Texto de exemplo de observacao do atendimento' }));
    const json = Buffer.from(JSON.stringify({ formato: 2, itens }));
    const gz = gzipSync(json);
    expect(gz.length).toBeLessThan(json.length / 4);
    expect(gz.length).toBeLessThan(MAX_COMPRIMIDO_BYTES);
  });
});
