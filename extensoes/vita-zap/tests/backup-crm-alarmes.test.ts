// 0.7.77: o adaptador de alarmes do backup no CRM (src/background/backup-crm.ts) no lugar do service worker: alarmes 11:45 e 17:45,
// backup SEM painel aberto (IndexedDB → gzip → CRM), recuperação ao abrir o Chrome, nova tentativa de 10 min e pedidos do painel.
// chrome falso + IndexedDB falso + CRM falso. Dados fictícios.

import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aoAlarmeBackupCrm, garantirAlarmesBackupCrm, iniciarBackupCrm, ligarBackupCrm, PREFIXO_ALARME_BACKUP, rodarBackupCrm } from '../src/background/backup-crm';
import { abrirBanco, lerEstadoBackupCrm, salvarCampanha, salvarEstadoBackupCrm } from '../src/shared/banco';
import { ESTADO_BACKUP_CRM_PADRAO } from '../src/shared/backup-crm';
import type { Campanha } from '../src/shared/campanha';
import { FILTROS_PADRAO } from '../src/shared/filtros';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import { ServicoCrm } from '../src/shared/servico-crm';
import { instalarChromeFalso, type ChromeFalso } from './ajuda/chrome-falso';
import { BASE, criarCrmFalso, EMAIL, SENHA, type CrmFalso } from './ajuda/crm-falso';

const fort = (iso: string): Date => new Date(`${iso}-03:00`);
const T0 = fort('2026-12-03T11:45:00');
const campanha: Campanha = {
  id: 'c1', nome: 'Campanha fictícia', criadaEm: T0.toISOString(), aprovadaEm: T0.toISOString(), termoBusca: 'x', filtros: FILTROS_PADRAO, modelos: [], status: 'concluida', motivoPausa: null,
  itens: [{ chave: 'ana', nome: 'Ana', primeiroNome: 'Ana', modelo: 'Oi', status: 'enviado', motivo: null, atualizadoEm: T0.toISOString() }],
  problemasSeguidos: 0, ultimoEnvioEm: null, intervaloAtualSeg: null,
};

let c: ChromeFalso;
let crm: CrmFalso;
let servico: ServicoCrm;
let ouvinteMensagens: ((msg: unknown, remetente: { id?: string }, responder: (r: unknown) => void) => boolean) | null;

async function popularBanco(): Promise<void> {
  const db = await abrirBanco();
  await salvarCampanha(db, campanha);
  db.close();
}
async function estadoSalvo() {
  const db = await abrirBanco();
  try {
    return await lerEstadoBackupCrm(db);
  } finally {
    db.close();
  }
}
const requisicoesDeBackup = () => crm.requisicoes.filter((r) => r.url.pathname.includes('zapBackup'));

beforeEach(async () => {
  (globalThis as unknown as { indexedDB: IDBFactory }).indexedDB = new IDBFactory();
  vi.useFakeTimers({ now: T0, toFake: ['Date'] });
  c = instalarChromeFalso();
  const rt = (c.chrome as { runtime: Record<string, unknown> }).runtime;
  rt.getManifest = () => ({ version: '0.7.77' });
  ouvinteMensagens = null;
  rt.onMessage = { addListener: (f: typeof ouvinteMensagens) => void (ouvinteMensagens = f), removeListener: () => undefined };
  crm = criarCrmFalso([], () => Date.now());
  vi.stubGlobal('fetch', crm.fetch);
  vi.spyOn(console, 'debug').mockImplementation(() => undefined);
  servico = new ServicoCrm(new RepositorioLocal(), crm.transporte);
  ligarBackupCrm({ servico, repo: { carregar: async () => ({ config: {} }) } as never });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function entrar() {
  await servico.definirUrl(BASE);
  expect((await servico.entrar(EMAIL, SENHA)).ok).toBe(true);
}

describe('alarmes diários', () => {
  it('cria os dois alarmes (11:45 e 17:45 de Fortaleza), repetindo a cada 24 h', async () => {
    await garantirAlarmesBackupCrm(fort('2026-12-03T08:00:00'));
    const manha = c.alarmes.get(`${PREFIXO_ALARME_BACKUP}manha`)!;
    const tarde = c.alarmes.get(`${PREFIXO_ALARME_BACKUP}tarde`)!;
    expect(new Date(manha.scheduledTime).toISOString()).toBe('2026-12-03T14:45:00.000Z');
    expect(new Date(tarde.scheduledTime).toISOString()).toBe('2026-12-03T20:45:00.000Z');
    expect([manha.periodInMinutes, tarde.periodInMinutes]).toEqual([1440, 1440]);
  });

  it('depois da janela, o alarme vai para amanhã; chamar de novo não recria (não adia o disparo)', async () => {
    await garantirAlarmesBackupCrm(fort('2026-12-03T12:00:00'));
    expect(new Date(c.alarmes.get(`${PREFIXO_ALARME_BACKUP}manha`)!.scheduledTime).toISOString()).toBe('2026-12-04T14:45:00.000Z');
    expect(new Date(c.alarmes.get(`${PREFIXO_ALARME_BACKUP}tarde`)!.scheduledTime).toISOString()).toBe('2026-12-03T20:45:00.000Z');
    const criar = vi.spyOn((c.chrome as { alarms: { create: (...a: unknown[]) => Promise<void> } }).alarms, 'create');
    await garantirAlarmesBackupCrm(fort('2026-12-03T12:05:00'));
    expect(criar).not.toHaveBeenCalled();
  });

  it('alarme existente com horário errado é recriado', async () => {
    c.alarmes.set(`${PREFIXO_ALARME_BACKUP}manha`, { name: `${PREFIXO_ALARME_BACKUP}manha`, scheduledTime: fort('2026-12-04T09:00:00').getTime(), periodInMinutes: 1440 });
    await garantirAlarmesBackupCrm(fort('2026-12-03T08:00:00'));
    expect(new Date(c.alarmes.get(`${PREFIXO_ALARME_BACKUP}manha`)!.scheduledTime).toISOString()).toBe('2026-12-03T14:45:00.000Z');
  });
});

describe('backup sem o painel aberto', () => {
  it('o alarme da manhã gera o backup do IndexedDB, comprime e envia ao CRM (nenhum painel, nenhuma aba)', async () => {
    await popularBanco();
    await entrar();
    expect(await aoAlarmeBackupCrm(`${PREFIXO_ALARME_BACKUP}manha`)).toBe(true);
    expect(crm.backup.copias).toHaveLength(1);
    const copia = crm.backup.copias[0]!;
    expect(copia).toMatchObject({ userId: 7, origem: 'automatico', versaoExtensao: '0.7.77' });
    expect(copia.bytes[0]).toBe(0x1f);
    const e = await estadoSalvo();
    expect(e).toMatchObject({ ultimoEm: T0.toISOString(), ultimoId: copia.id, pendenteDesde: null, ultimoErro: null });
  });

  it('alarmes que não são do backup não são tratados aqui', async () => {
    expect(await aoAlarmeBackupCrm('vzhistorico')).toBe(false);
    expect(await aoAlarmeBackupCrm('vzlembrete-123')).toBe(false);
    expect(requisicoesDeBackup()).toHaveLength(0);
  });

  it('banco vazio: nada é enviado e a cópia anterior do CRM fica intacta', async () => {
    await entrar();
    expect((await rodarBackupCrm('janela')).status).toBe('pulado');
    expect(requisicoesDeBackup()).toHaveLength(0);
  });

  it('sem login: nenhuma chamada ao CRM, "pendente" anotado para a aba Dados avisar', async () => {
    await popularBanco();
    await aoAlarmeBackupCrm(`${PREFIXO_ALARME_BACKUP}tarde`);
    expect(requisicoesDeBackup()).toHaveLength(0);
    expect((await estadoSalvo()).pendenteDesde).toBe(T0.toISOString());
  });
});

describe('recuperação (computador desligado na janela)', () => {
  it('Chrome abre às 13:00, último backup foi ontem à tarde: envia (reconhece a janela perdida)', async () => {
    await popularBanco();
    await entrar();
    const db = await abrirBanco();
    await salvarEstadoBackupCrm(db, { ...ESTADO_BACKUP_CRM_PADRAO, ultimoEm: fort('2026-12-02T17:46:00').toISOString() });
    db.close();
    vi.setSystemTime(fort('2026-12-03T13:00:00'));
    await iniciarBackupCrm();
    expect(crm.backup.copias).toHaveLength(1);
    expect(c.alarmes.has(`${PREFIXO_ALARME_BACKUP}manha`) && c.alarmes.has(`${PREFIXO_ALARME_BACKUP}tarde`)).toBe(true);
  });

  it('Chrome abre às 13:00 e o último backup é de hoje às 11:50 (nada perdido): não envia', async () => {
    await popularBanco();
    await entrar();
    const db = await abrirBanco();
    await salvarEstadoBackupCrm(db, { ...ESTADO_BACKUP_CRM_PADRAO, ultimoEm: fort('2026-12-03T11:50:00').toISOString() });
    db.close();
    vi.setSystemTime(fort('2026-12-03T13:00:00'));
    await iniciarBackupCrm();
    expect(requisicoesDeBackup()).toHaveLength(0);
  });

  it('service worker acordando várias vezes no mesmo dia não repete o envio', async () => {
    await popularBanco();
    await entrar();
    await iniciarBackupCrm();
    await iniciarBackupCrm();
    await iniciarBackupCrm();
    expect(crm.backup.copias).toHaveLength(1);
  });
});

describe('nova tentativa depois de uma falha de rede', () => {
  it('rede cai: cria UM alarme de nova tentativa 10 min à frente; ele roda a nova tentativa e some quando dá certo', async () => {
    await popularBanco();
    await entrar();
    crm.semRede = true;
    await aoAlarmeBackupCrm(`${PREFIXO_ALARME_BACKUP}manha`);
    const retry = c.alarmes.get(`${PREFIXO_ALARME_BACKUP}retry`)!;
    expect(retry.scheduledTime).toBe(T0.getTime() + 10 * 60_000);
    expect(retry.periodInMinutes).toBeUndefined(); // única, não repete
    expect((await estadoSalvo()).retryEm).not.toBeNull();

    crm.semRede = false;
    vi.setSystemTime(new Date(T0.getTime() + 10 * 60_000));
    expect(await aoAlarmeBackupCrm(`${PREFIXO_ALARME_BACKUP}retry`)).toBe(true);
    expect(crm.backup.copias).toHaveLength(1);
    expect(c.alarmes.has(`${PREFIXO_ALARME_BACKUP}retry`)).toBe(false);
    expect((await estadoSalvo()).retryEm).toBeNull();
  });

  it('a nova tentativa também falha: não agenda outra', async () => {
    await popularBanco();
    await entrar();
    crm.semRede = true;
    await aoAlarmeBackupCrm(`${PREFIXO_ALARME_BACKUP}manha`);
    vi.setSystemTime(new Date(T0.getTime() + 10 * 60_000));
    c.alarmes.delete(`${PREFIXO_ALARME_BACKUP}retry`);
    await aoAlarmeBackupCrm(`${PREFIXO_ALARME_BACKUP}retry`);
    expect(c.alarmes.has(`${PREFIXO_ALARME_BACKUP}retry`)).toBe(false);
    expect((await estadoSalvo()).retryEm).toBeNull();
  });
});

describe('pedidos do painel por mensagem', () => {
  const responder = () => {
    const resp = vi.fn();
    return resp;
  };
  const esperar = async (f: ReturnType<typeof vi.fn>) => vi.waitFor(() => expect(f).toHaveBeenCalled(), { timeout: 3000 });

  it('"fazer" roda o backup agora (manual) e devolve o resultado', async () => {
    await popularBanco();
    await entrar();
    const resp = responder();
    expect(ouvinteMensagens!({ vz: 'backup-crm', acao: 'fazer' }, { id: 'teste' }, resp)).toBe(true);
    await esperar(resp);
    expect(resp.mock.calls[0]![0]).toMatchObject({ ok: true, resultado: { status: 'feito' } });
    expect(crm.backup.copias[0]!.origem).toBe('manual');
  });

  it('"recuperar" só envia se for devido', async () => {
    await popularBanco();
    await entrar();
    const db = await abrirBanco();
    await salvarEstadoBackupCrm(db, { ...ESTADO_BACKUP_CRM_PADRAO, ultimoEm: fort('2026-12-03T11:00:00').toISOString() });
    db.close();
    vi.setSystemTime(fort('2026-12-03T12:00:00'));
    const resp = responder();
    ouvinteMensagens!({ vz: 'backup-crm', acao: 'recuperar' }, { id: 'teste' }, resp);
    await esperar(resp);
    expect(resp.mock.calls[0]![0]).toMatchObject({ ok: true, resultado: { status: 'pulado', motivo: 'em-dia' } });
    expect(requisicoesDeBackup()).toHaveLength(0);
  });

  it('mensagem de outra extensão ou fora do formato é ignorada', () => {
    const resp = responder();
    expect(ouvinteMensagens!({ vz: 'backup-crm', acao: 'fazer' }, { id: 'outra-extensao' }, resp)).toBe(false);
    expect(ouvinteMensagens!({ vz: 'backup-crm', acao: 'apagar' }, { id: 'teste' }, resp)).toBe(false);
    expect(ouvinteMensagens!({ tipo: 'qualquer' }, { id: 'teste' }, resp)).toBe(false);
    expect(resp).not.toHaveBeenCalled();
  });
});
