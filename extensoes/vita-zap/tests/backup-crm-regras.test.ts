// 0.7.77: backup no CRM, regras puras. Agenda 11:45/17:45 (Fortaleza), recuperação (> 6 h e janela passada), textos da aba Dados,
// compressão + SHA-256 + partes (ida e volta). Dados fictícios; nada de rede nem chrome.

import { gzipSync, gunzipSync } from 'node:zlib';
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  JANELAS_BACKUP,
  avaliarBackupCrm,
  devidoNaJanela,
  devidoNaRecuperacao,
  ESTADO_BACKUP_CRM_PADRAO,
  formatarTamanho,
  instanteDaJanela,
  normalizarEstadoBackupCrm,
  proximaJanela,
  quandoCurto,
  rotuloDaProxima,
  ultimaJanelaPassada,
  type EstadoBackupCrm,
} from '../src/shared/backup-crm';
import { abrirBackup, comprimirGzip, deBase64, descomprimirGzip, paraBase64, prepararBackup, PARTE_BYTES, sha256Hex } from '../src/shared/backup-crm-binario';
import { partesNoFuso } from '../src/shared/datas';
import type { BackupArquivo } from '../src/shared/exportar';

// Todos os horários abaixo são de Fortaleza (UTC-3).
const fort = (iso: string): Date => new Date(`${iso}-03:00`);
const estado = (p: Partial<EstadoBackupCrm> = {}): EstadoBackupCrm => ({ ...ESTADO_BACKUP_CRM_PADRAO, ...p });
const hhmm = (ms: number): string => {
  const p = partesNoFuso(new Date(ms));
  return `${String(p.hora).padStart(2, '0')}:${String(p.minuto).padStart(2, '0')}`;
};

describe('agenda: duas janelas por dia, 11:45 e 17:45 em Fortaleza', () => {
  it('as janelas são exatamente 11:45 e 17:45', () => {
    expect(JANELAS_BACKUP.map((j) => `${j.hora}:${j.minuto}`)).toEqual(['11:45', '17:45']);
    expect(hhmm(instanteDaJanela('2026-12-03', JANELAS_BACKUP[0]!))).toBe('11:45');
    expect(hhmm(instanteDaJanela('2026-12-03', JANELAS_BACKUP[1]!))).toBe('17:45');
  });

  it('a próxima janela: antes de 11:45 é a da manhã, entre as duas é a da tarde, depois de 17:45 é a de amanhã', () => {
    const a = proximaJanela(fort('2026-12-03T08:00:00'));
    expect([a.id, a.quando, hhmm(a.em)]).toEqual(['manha', 'hoje', '11:45']);
    const b = proximaJanela(fort('2026-12-03T12:00:00'));
    expect([b.id, b.quando, hhmm(b.em)]).toEqual(['tarde', 'hoje', '17:45']);
    const c = proximaJanela(fort('2026-12-03T18:00:00'));
    expect([c.id, c.quando, hhmm(c.em)]).toEqual(['manha', 'amanha', '11:45']);
    // exatamente na hora, a próxima já é a seguinte
    expect(proximaJanela(fort('2026-12-03T11:45:00')).id).toBe('tarde');
  });

  it('virada de dia e de mês no fuso certo (22h em Fortaleza já é o dia seguinte em UTC)', () => {
    const p = proximaJanela(fort('2026-12-31T22:00:00'));
    expect(p.quando).toBe('amanha');
    expect(new Date(p.em).toISOString()).toBe('2027-01-01T14:45:00.000Z');
    expect(rotuloDaProxima(fort('2026-12-03T12:00:00'))).toBe('hoje às 17:45');
    expect(rotuloDaProxima(fort('2026-12-03T20:00:00'))).toBe('amanhã às 11:45');
  });

  it('a última janela que já passou (ontem à tarde de madrugada, hoje de manhã depois das 11:45)', () => {
    expect(hhmm(ultimaJanelaPassada(fort('2026-12-03T06:00:00')))).toBe('17:45');
    expect(new Date(ultimaJanelaPassada(fort('2026-12-03T06:00:00'))).toISOString()).toBe('2026-12-02T20:45:00.000Z');
    expect(hhmm(ultimaJanelaPassada(fort('2026-12-03T11:46:00')))).toBe('11:45');
    expect(hhmm(ultimaJanelaPassada(fort('2026-12-03T23:00:00')))).toBe('17:45');
  });
});

describe('quando fazer', () => {
  it('alarme da janela: faz, a menos que um backup tenha saído há menos de 90 min (botão "agora" apertado antes)', () => {
    expect(devidoNaJanela(estado(), fort('2026-12-03T11:45:00'))).toBe(true);
    // 11:45 e 17:45 são 6 h apartadas: o da tarde NÃO pode ser pulado pelo da manhã
    expect(devidoNaJanela(estado({ ultimoEm: fort('2026-12-03T11:45:30').toISOString() }), fort('2026-12-03T17:45:00'))).toBe(true);
    expect(devidoNaJanela(estado({ ultimoEm: fort('2026-12-03T17:30:00').toISOString() }), fort('2026-12-03T17:45:00'))).toBe(false);
  });

  it('recuperação: PC desligado às 11:45, ligado às 13:00, último backup ontem à tarde → faz', () => {
    const e = estado({ ultimoEm: fort('2026-12-02T17:46:00').toISOString() });
    expect(devidoNaRecuperacao(e, fort('2026-12-03T13:00:00'))).toBe(true);
  });

  it('recuperação: janela já passou mas o último backup tem 6 h ou menos → não faz', () => {
    expect(devidoNaRecuperacao(estado({ ultimoEm: fort('2026-12-03T08:00:00').toISOString() }), fort('2026-12-03T12:00:00'))).toBe(false); // 4 h
    expect(devidoNaRecuperacao(estado({ ultimoEm: fort('2026-12-03T06:00:00').toISOString() }), fort('2026-12-03T12:00:00'))).toBe(false); // exatamente 6 h
    expect(devidoNaRecuperacao(estado({ ultimoEm: fort('2026-12-03T05:59:00').toISOString() }), fort('2026-12-03T12:00:00'))).toBe(true); // 6 h 1 min
  });

  it('recuperação: o último backup é DEPOIS da última janela (nada perdido) → não faz, mesmo com mais de 6 h', () => {
    // última janela 11:45; backup às 11:50; agora 23:00 (11 h depois), mas a janela das 17:45 já passou e não teve backup: FAZ
    expect(devidoNaRecuperacao(estado({ ultimoEm: fort('2026-12-03T11:50:00').toISOString() }), fort('2026-12-03T23:00:00'))).toBe(true);
    // às 17:00 a última janela é 11:45 e o backup é de 11:50: em dia
    expect(devidoNaRecuperacao(estado({ ultimoEm: fort('2026-12-03T11:50:00').toISOString() }), fort('2026-12-03T17:00:00'))).toBe(false);
  });

  it('recuperação: nunca fez backup → faz; depois de uma falha recente (30 min) ou com nova tentativa já marcada, não insiste', () => {
    expect(devidoNaRecuperacao(estado(), fort('2026-12-03T09:00:00'))).toBe(true);
    const falhou = estado({ ultimoErroEm: fort('2026-12-03T12:50:00').toISOString(), ultimoErro: 'sem rede' });
    expect(devidoNaRecuperacao(falhou, fort('2026-12-03T13:10:00'))).toBe(false);
    expect(devidoNaRecuperacao(falhou, fort('2026-12-03T13:30:00'))).toBe(true);
    expect(devidoNaRecuperacao(estado({ retryEm: fort('2026-12-03T13:10:00').toISOString() }), fort('2026-12-03T13:00:00'))).toBe(false);
  });
});

describe('texto da aba Dados', () => {
  it('"Backup no CRM: último às HH:MM de DD/MM (tamanho). Próximo: hoje às 17:45."', () => {
    const a = avaliarBackupCrm(estado({ ultimoEm: fort('2026-12-03T11:46:00').toISOString(), ultimoTamanho: 312 * 1024 }), fort('2026-12-03T12:00:00'));
    expect(a).toEqual({ nivel: 'ok', texto: 'Backup no CRM: último às 11:46 de 03/12 (312 KB). Próximo: hoje às 17:45.', pendente: null, erro: null });
    expect(avaliarBackupCrm(estado({ ultimoEm: fort('2026-12-03T17:46:00').toISOString(), ultimoTamanho: 2.5 * 1024 * 1024 }), fort('2026-12-03T20:00:00')).texto).toBe('Backup no CRM: último às 17:46 de 03/12 (2,5 MB). Próximo: amanhã às 11:45.');
  });

  it('nunca fez: aviso âmbar; mais de 2 dias: aviso âmbar', () => {
    expect(avaliarBackupCrm(estado(), fort('2026-12-03T08:00:00'))).toMatchObject({ nivel: 'aviso', texto: 'Backup no CRM: ainda não foi feito. Próximo: hoje às 11:45.' });
    expect(avaliarBackupCrm(estado({ ultimoEm: fort('2026-11-30T17:45:00').toISOString() }), fort('2026-12-03T08:00:00')).nivel).toBe('aviso');
    expect(avaliarBackupCrm(estado({ ultimoEm: fort('2026-12-01T17:45:00').toISOString() }), fort('2026-12-03T08:00:00')).nivel).toBe('ok');
  });

  it('sem login: mostra "pendente"; falha: mostra o erro e a nova tentativa', () => {
    const p = avaliarBackupCrm(estado({ pendenteDesde: fort('2026-12-03T11:45:00').toISOString() }), fort('2026-12-03T12:00:00'));
    expect(p.pendente).toContain('Sem login no CRM desde 03/12');
    expect(p.pendente).toContain('pendente');
    const e = avaliarBackupCrm(estado({ ultimoErro: 'Sem conexão com o CRM.', retryEm: fort('2026-12-03T11:55:00').toISOString() }), fort('2026-12-03T11:46:00'));
    expect(e.erro).toBe('A última tentativa de backup no CRM falhou: Sem conexão com o CRM. Nova tentativa às 11:55.');
  });

  it('formatos auxiliares e estado saneado', () => {
    expect(formatarTamanho(100)).toBe('1 KB');
    expect(formatarTamanho(900 * 1024)).toBe('900 KB');
    expect(quandoCurto(fort('2026-12-03T17:46:00').getTime())).toBe('03/12 às 17:46');
    expect(normalizarEstadoBackupCrm(null)).toEqual(ESTADO_BACKUP_CRM_PADRAO);
    expect(normalizarEstadoBackupCrm({ ultimoEm: 5 as never, ultimoId: -1 as never, ultimoTamanho: 12.4 })).toMatchObject({ ultimoEm: null, ultimoId: null, ultimoTamanho: 12 });
  });
});

const backupExemplo = (linhas: number, ruido = false): BackupArquivo => ({
  formato: 'vita-zap-backup',
  versao: 2,
  geradoEm: '2026-12-03T14:45:00.000Z',
  versaoExtensao: '0.7.77',
  lojas: {
    contatos: Array.from({ length: linhas }, (_, i) => ({ chave: `c${i}`, nome: `Cliente ${i}${ruido ? randomBytes(40).toString('base64') : ''}`, rotuloData: null, ultimaConversa: null, revisarData: null, soNumero: false, pareceGrupo: false, temConversa: true, duplicado: false, varridoEm: '2026-12-03T10:00:00.000Z' })),
    campanhas: [],
    envios: [],
    naoEnviar: [],
    config: null,
    followups: [],
    followupConfig: null,
    reativacaoConfig: null,
    pedidos: null,
    reativacoes: [],
    julgamentos: [],
    acoesIa: [],
    resultadosTexto: [],
    conversasMinhas: [],
    funilSync: { sincronizadoEm: null, listouEm: null, pendentes: [] },
  },
});

describe('compressão, SHA-256 e partes', () => {
  it('gzip e base64 fazem a viagem de ida e volta; o gzip é o formato que o servidor confere (1f 8b e tamanho original no rodapé)', async () => {
    const original = new TextEncoder().encode('{"formato":"vita-zap-backup","x":"' + 'ab'.repeat(5000) + '"}');
    const gz = await comprimirGzip(original);
    expect([gz[0], gz[1]]).toEqual([0x1f, 0x8b]);
    expect(new DataView(gz.buffer, gz.byteOffset, gz.byteLength).getUint32(gz.length - 4, true)).toBe(original.length);
    expect(gz.length).toBeLessThan(original.length / 10);
    expect(Buffer.from(gunzipSync(gz)).equals(Buffer.from(original))).toBe(true); // o gzip do navegador abre no zlib do Node
    expect(Buffer.from(await descomprimirGzip(new Uint8Array(gzipSync(original)))).equals(Buffer.from(original))).toBe(true); // e o contrário
    expect(Buffer.from(deBase64(paraBase64(gz))).equals(Buffer.from(gz))).toBe(true);
  });

  it('SHA-256 igual ao do Node', async () => {
    const dados = new Uint8Array(randomBytes(1000));
    expect(await sha256Hex(dados)).toBe((await import('node:crypto')).createHash('sha256').update(dados).digest('hex'));
  });

  it('backup pequeno: uma parte só; sha e tamanhos batem com o gzip montado', async () => {
    const b = backupExemplo(50);
    const p = await prepararBackup(b);
    expect(p.partes).toHaveLength(1);
    const gz = Buffer.from(p.partes[0]!, 'base64');
    expect(gz.length).toBe(p.tamanhoBytes);
    expect(await sha256Hex(new Uint8Array(gz))).toBe(p.sha256);
    expect(p.tamanhoOriginal).toBe(Buffer.byteLength(JSON.stringify(b)));
    expect(gz.readUInt32LE(gz.length - 4)).toBe(p.tamanhoOriginal);
  });

  it('backup grande e pouco compressível vira várias partes de até 3 MB em base64, e remonta idêntico', async () => {
    const b = backupExemplo(60_000, true); // ruído: o gzip quase não ajuda
    const p = await prepararBackup(b);
    expect(p.partes.length).toBeGreaterThanOrEqual(2);
    for (const parte of p.partes) {
      expect(parte.length).toBeLessThanOrEqual(3 * 1024 * 1024);
      expect(parte.length % 4).toBe(0);
    }
    expect(Buffer.from(p.partes[0]!, 'base64').length).toBe(PARTE_BYTES);
    const texto = await abrirBackup(p.partes, p.sha256);
    expect(texto).toBe(JSON.stringify(b));
  }, 30_000);

  it('abrirBackup recusa cópia corrompida (SHA diferente) antes de descomprimir', async () => {
    const p = await prepararBackup(backupExemplo(20));
    const estragado = [Buffer.from(p.partes[0]!, 'base64')];
    estragado[0]![20] ^= 0xff;
    await expect(abrirBackup([estragado[0]!.toString('base64')], p.sha256)).rejects.toThrow(/SHA-256/);
    await expect(abrirBackup(p.partes, 'a'.repeat(64))).rejects.toThrow(/não confere/);
  });
});
