// 0.7.77: o backup em ARQUIVO no PC deixa de ser diário por padrão: passa a ser SEMANAL (um arquivo, toda sexta-feira), com a opção
// de voltar ao diário (7 arquivos). Regras puras + orquestrador. Dados fictícios.

import { describe, expect, it } from 'vitest';
import {
  ARQUIVO_SEMANAL,
  ESTADO_BACKUP_PADRAO,
  arquivoDoBackup,
  avaliarBackup,
  devidoBackup,
  fazerBackup,
  nomeDoArquivoDeBackup,
  normalizarEstadoBackupAuto,
  type DepsBackup,
  type EstadoBackupAuto,
} from '../src/shared/backup-automatico';
import type { BackupArquivo } from '../src/shared/exportar';

/** Desde a 0.7.87 o backup em arquivo nasce desligado; estes testes exercitam o caso em que a pessoa o ligou de propósito. */
const ESTADO_LIGADO = { ...ESTADO_BACKUP_PADRAO, ligado: true, escolhido: true };

const fort = (iso: string): Date => new Date(`${iso}-03:00`);
// 2026-12-04 é sexta-feira.
const TER = fort('2026-12-01T10:00:00');
const QUI = fort('2026-12-03T10:00:00');
const SEX = fort('2026-12-04T10:00:00');
const SAB = fort('2026-12-05T10:00:00');
const estado = (p: Partial<EstadoBackupAuto> = {}): EstadoBackupAuto => ({ ...ESTADO_LIGADO, ...p });

const completo = (): BackupArquivo => ({
  formato: 'vita-zap-backup', versao: 2, geradoEm: SEX.toISOString(), versaoExtensao: '0.7.77',
  lojas: { contatos: [{ chave: 'a', nome: 'Ana', rotuloData: null, ultimaConversa: null, revisarData: null, soNumero: false, pareceGrupo: false, temConversa: true, duplicado: false, varridoEm: SEX.toISOString() }], campanhas: [], envios: [], naoEnviar: [], config: null, followups: [], followupConfig: null, reativacaoConfig: null, pedidos: null, reativacoes: [], julgamentos: [], acoesIa: [], resultadosTexto: [], conversasMinhas: [], funilSync: { sincronizadoEm: null, listouEm: null, pendentes: [] } },
});

function falsas(inicial: Partial<EstadoBackupAuto> = {}) {
  let e = estado(inicial);
  const baixados: string[] = [];
  const deps: DepsBackup = {
    lerEstado: async () => e,
    salvarEstado: async (n) => void (e = n),
    gerar: async () => completo(),
    baixar: async (nome) => void baixados.push(nome),
  };
  return { deps, baixados, estado: () => e };
}

describe('padrão: semanal', () => {
  it('o estado novo (e o antigo, de quem já usava o diário da 0.7.69) é semanal; "diária" é a opção e é preservada', () => {
    expect(ESTADO_BACKUP_PADRAO.frequencia).toBe('semanal');
    expect(normalizarEstadoBackupAuto(null).frequencia).toBe('semanal');
    expect(normalizarEstadoBackupAuto({ ligado: true, ultimoEm: SEX.toISOString() } as never).frequencia).toBe('semanal'); // gravado antes da 0.7.77
    expect(normalizarEstadoBackupAuto({ frequencia: 'diaria' }).frequencia).toBe('diaria');
    expect(normalizarEstadoBackupAuto({ frequencia: 'quinzenal' as never }).frequencia).toBe('semanal');
  });

  it('um arquivo só no semanal; os 7 do dia da semana continuam no diário', () => {
    expect(ARQUIVO_SEMANAL).toBe('VitaZap-backups/vita-zap-backup-semanal.json');
    expect(arquivoDoBackup({ frequencia: 'semanal' }, TER)).toBe(ARQUIVO_SEMANAL);
    expect(arquivoDoBackup({ frequencia: 'semanal' }, SEX)).toBe(ARQUIVO_SEMANAL);
    expect(arquivoDoBackup({ frequencia: 'diaria' }, TER)).toBe(nomeDoArquivoDeBackup(TER));
    expect(arquivoDoBackup({ frequencia: 'diaria' }, TER)).toBe('VitaZap-backups/vita-zap-backup-ter.json');
  });
});

describe('quando o semanal está devendo', () => {
  it('nunca fez: faz na primeira abertura, em qualquer dia', () => {
    expect(devidoBackup(estado(), TER)).toBe(true);
    expect(devidoBackup(estado(), SAB)).toBe(true);
  });

  it('terça, quinta: NÃO faz. Sexta: faz. Já fez hoje (sexta): não repete', () => {
    const ultimo = estado({ ultimoEm: fort('2026-11-27T10:00:00').toISOString() }); // sexta passada
    expect(devidoBackup(ultimo, TER)).toBe(false);
    expect(devidoBackup(ultimo, QUI)).toBe(false);
    expect(devidoBackup(ultimo, SEX)).toBe(true);
    expect(devidoBackup(estado({ ultimoEm: fort('2026-12-04T08:00:00').toISOString() }), SEX)).toBe(false);
  });

  it('sexta perdida (PC desligado): recupera na primeira abertura depois, quando a última foi há 7 dias ou mais', () => {
    const ultimo = estado({ ultimoEm: fort('2026-11-27T10:00:00').toISOString() });
    expect(devidoBackup(ultimo, SAB)).toBe(true); // 8 dias
    expect(devidoBackup(ultimo, fort('2026-12-04T09:00:00'))).toBe(true);
    expect(devidoBackup(estado({ ultimoEm: fort('2026-11-28T10:00:00').toISOString() }), QUI)).toBe(false); // 5 dias, quinta
  });

  it('desligado nunca faz; depois de erro espera 30 min', () => {
    expect(devidoBackup(estado({ ligado: false }), SEX)).toBe(false);
    expect(devidoBackup(estado({ ultimoErroEm: new Date(SEX.getTime() - 10 * 60_000).toISOString() }), SEX)).toBe(false);
  });

  it('o diário continua fazendo todo dia, uma vez', () => {
    const d = estado({ frequencia: 'diaria', ultimoEm: fort('2026-12-02T10:00:00').toISOString() });
    expect(devidoBackup(d, QUI)).toBe(true);
    expect(devidoBackup({ ...d, ultimoEm: fort('2026-12-03T08:00:00').toISOString() }, QUI)).toBe(false);
  });
});

describe('texto da aba Dados no semanal', () => {
  it('uma semana atrás ainda é normal; só depois de uma sexta perdida (mais de 8 dias) vira aviso', () => {
    const em = (dias: number) => estado({ ultimoEm: new Date(SEX.getTime() - dias * 86_400_000).toISOString(), ultimoArquivo: ARQUIVO_SEMANAL });
    expect(avaliarBackup(em(7), SEX).nivel).toBe('ok');
    expect(avaliarBackup(em(8), SEX).nivel).toBe('ok');
    const velho = avaliarBackup(em(9), SEX);
    expect(velho.nivel).toBe('aviso');
    expect(velho.texto).toContain('faz 9 dias sem backup em arquivo');
    expect(avaliarBackup(em(3), SEX).texto).toContain(`(arquivo ${ARQUIVO_SEMANAL})`);
  });
});

describe('orquestrador no semanal', () => {
  it('terça: pula ("aguardando"); sexta: grava o arquivo semanal; no sábado do mesmo dia não repete; sexta seguinte sobrescreve o MESMO arquivo', async () => {
    const t = falsas({ ultimoEm: fort('2026-11-27T10:00:00').toISOString() });
    expect(await fazerBackup(t.deps, TER)).toEqual({ status: 'pulado', motivo: 'aguardando' });
    expect(await fazerBackup(t.deps, SEX)).toEqual({ status: 'feito', arquivo: ARQUIVO_SEMANAL });
    expect(await fazerBackup(t.deps, new Date(SEX.getTime() + 3_600_000))).toEqual({ status: 'pulado', motivo: 'ja_feito_hoje' });
    expect((await fazerBackup(t.deps, new Date(SEX.getTime() + 7 * 86_400_000))).status).toBe('feito');
    expect(t.baixados).toEqual([ARQUIVO_SEMANAL, ARQUIVO_SEMANAL]);
  });

  it('"Baixar backup agora" (forçar) funciona em qualquer dia e grava o arquivo semanal', async () => {
    const t = falsas({ ultimoEm: fort('2026-12-01T09:00:00').toISOString() });
    expect(await fazerBackup(t.deps, TER, { forcar: true })).toEqual({ status: 'feito', arquivo: ARQUIVO_SEMANAL });
  });

  it('voltar ao diário: faz todo dia, no arquivo do dia da semana', async () => {
    const t = falsas({ frequencia: 'diaria', ultimoEm: fort('2026-12-01T09:00:00').toISOString() });
    expect(await fazerBackup(t.deps, QUI)).toEqual({ status: 'feito', arquivo: 'VitaZap-backups/vita-zap-backup-qui.json' });
  });
});
