// 0.7.87 (extra, atualização): o adaptador de alarmes do backup no CRM (src/background/backup-crm.ts) no lugar do service worker: alarmes 11:45 e 17:45,
// backup SEM painel aberto (IndexedDB → gzip → CRM), recuperação ao abrir o Chrome, nova tentativa de 10 min e pedidos do painel.
// chrome falso + IndexedDB falso + CRM falso. Dados fictícios.

import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { backupAposAtualizar, ligarBackupCrm } from '../src/background/backup-crm';
import { abrirBanco, lerEstadoBackupCrm, salvarCampanha } from '../src/shared/banco';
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

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { aoCarteiraEnviada, enviarCarteira, repoDaCarteira } from '../src/shared/carteira-sync';
import { criarRepositorioCRM } from '../src/shared/repositorio-crm';

describe('backup depois de atualizar a extensão', () => {
  it('com login e dados: faz o backup (automático); chamar de novo sem mudança não envia outro', async () => {
    await popularBanco();
    await entrar();
    expect((await backupAposAtualizar()).status).toBe('feito');
    expect(crm.backup.copias).toHaveLength(1);
    expect(crm.backup.copias[0]!.origem).toBe('automatico');
    expect(await backupAposAtualizar()).toEqual({ status: 'pulado', motivo: 'sem-mudanca' });
    expect(crm.backup.copias).toHaveLength(1);
    expect((await estadoSalvo())).toMatchObject({ enviosHoje: 1, enviosDia: '2026-12-03' });
  });

  it('sem login: nenhuma chamada ao CRM (fica "pendente", e sai quando houver login)', async () => {
    await popularBanco();
    expect((await backupAposAtualizar()).status).toBe('pulado');
    expect(requisicoesDeBackup()).toHaveLength(0);
  });

  it('o service worker só chama isso quando o motivo da instalação é "update" (instalação nova e atualização do Chrome não)', () => {
    const sw = readFileSync(join(__dirname, '..', 'src/background/service-worker.ts'), 'utf8');
    expect(sw).toMatch(/onInstalled\.addListener\(\(detalhes\) =>/);
    expect(sw).toMatch(/detalhes\.reason === 'update' \? backupAposAtualizar\(\)/);
    expect((sw.match(/backupAposAtualizar\(\)/g) ?? []).length).toBe(1);
  });
});

describe('pedido "extra" do painel por mensagem', () => {
  const esperar = async (f: ReturnType<typeof vi.fn>) => vi.waitFor(() => expect(f).toHaveBeenCalled(), { timeout: 3000 });

  it('sem backup anterior e com dados: envia; logo depois (menos de 3 h) responde "recente" e não envia', async () => {
    await popularBanco();
    await entrar();
    const r1 = vi.fn();
    ouvinteMensagens!({ vz: 'backup-crm', acao: 'extra' }, { id: 'teste' }, r1);
    await esperar(r1);
    expect(r1.mock.calls[0]![0]).toMatchObject({ ok: true, resultado: { status: 'feito' } });
    const r2 = vi.fn();
    ouvinteMensagens!({ vz: 'backup-crm', acao: 'extra' }, { id: 'teste' }, r2);
    await esperar(r2);
    expect(r2.mock.calls[0]![0]).toMatchObject({ ok: true, resultado: { status: 'pulado', motivo: 'recente' } });
    expect(crm.backup.copias).toHaveLength(1);
  });
});

describe('gancho da Carteira no painel', () => {
  it('só o painel liga o gancho (hook useBackupExtraAposCarteira) e ele usa pedirBackupCrm("extra"): nenhum timer novo', () => {
    const painel = readFileSync(join(__dirname, '..', 'src/sidepanel/backup-crm.ts'), 'utf8');
    expect(painel).toMatch(/aoCarteiraEnviada\(\(\) => void pedirBackupCrm\('extra'\)\)/);
    const app = readFileSync(join(__dirname, '..', 'src/sidepanel/App.tsx'), 'utf8');
    expect(app).toMatch(/useBackupExtraAposCarteira\(db != null\)/);
    const sync = readFileSync(join(__dirname, '..', 'src/shared/carteira-sync.ts'), 'utf8');
    expect(sync).toMatch(/if \(r\.ok\) for \(const f of \[\.\.\.ganchosPosEnvio\]\)/);
  });

  it('enviarCarteira avisa os ganchos quando a Carteira sobe bem; o gancho que falha não atrapalha; remover o gancho para os avisos; sem login não avisa', async () => {
    const ok = vi.fn();
    const ruim = vi.fn(() => {
      throw new Error('quebrou');
    });
    const tira1 = aoCarteiraEnviada(ok);
    const tira2 = aoCarteiraEnviada(ruim);
    const local = new RepositorioLocal();
    const repo = criarRepositorioCRM(local, servico);
    const dep = () => ({ repo: repoDaCarteira(repo) as NonNullable<ReturnType<typeof repoDaCarteira>>, agora: () => Date.now() });
    expect((await enviarCarteira(dep(), 'teste')).ok).toBe(false); // sem login
    expect(ok).not.toHaveBeenCalled();
    await entrar();
    expect((await enviarCarteira(dep(), 'teste')).ok).toBe(true);
    expect(ok).toHaveBeenCalledTimes(1);
    expect(ruim).toHaveBeenCalledTimes(1);
    tira1();
    tira2();
    expect((await enviarCarteira(dep(), 'teste')).ok).toBe(true);
    expect(ok).toHaveBeenCalledTimes(1);
  });
});
