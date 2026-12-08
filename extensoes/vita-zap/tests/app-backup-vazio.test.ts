// @vitest-environment jsdom
//
// 0.7.69 no painel inteiro (App): cartão de extensão vazia no topo e backup automático na primeira abertura do dia.
// Banco e chrome falsos; o download é o adaptador falso (o Chrome real não é testado aqui). Dados fictícios.

import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { abrirBanco, lerEstadoBackupAuto, salvarCampanha, salvarEstadoBackupAuto } from '../src/shared/banco';
import { ESTADO_BACKUP_PADRAO } from '../src/shared/backup-automatico';
import type { Campanha } from '../src/shared/campanha';
import { FILTROS_PADRAO } from '../src/shared/filtros';
import { App } from '../src/sidepanel/App';
import { instalarChromeFalso } from './ajuda/chrome-falso';

const baixar = vi.hoisted(() => vi.fn(async (_nome: string, _json: string): Promise<void> => undefined));
vi.mock('../src/sidepanel/downloads', () => ({ baixarArquivoJson: baixar }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let raiz: Root;
let el: HTMLElement;
const pausa = (ms = 60) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const botao = (texto: string) => [...el.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim() === texto) as HTMLButtonElement;

const campanha: Campanha = {
  id: 'c1',
  nome: 'Campanha fictícia',
  criadaEm: new Date().toISOString(),
  aprovadaEm: new Date().toISOString(),
  termoBusca: 'x',
  filtros: FILTROS_PADRAO,
  modelos: [],
  status: 'concluida',
  motivoPausa: null,
  itens: [{ chave: 'ana', nome: 'Ana', primeiroNome: 'Ana', modelo: 'Oi', status: 'enviado', motivo: null, atualizadoEm: new Date().toISOString() }],
  problemasSeguidos: 0,
  ultimoEnvioEm: null,
  intervaloAtualSeg: null,
};

beforeEach(() => {
  instalarChromeFalso();
  baixar.mockClear();
  // banco novo a cada teste (o painel deixa a conexão aberta; apagar o banco travaria)
  (globalThis as unknown as { indexedDB: IDBFactory }).indexedDB = new IDBFactory();
  el = document.createElement('div');
  document.body.append(el);
  raiz = createRoot(el);
});
afterEach(async () => {
  await act(async () => raiz.unmount());
  el.remove();
});

describe('App: extensão vazia e backup automático', () => {
  it('sem campanha nem contato: o cartão aparece no topo, leva à restauração e some em "Estou começando agora"', async () => {
    await act(async () => raiz.render(createElement(App)));
    await pausa(150);
    expect(el.textContent).toContain('Parece que este Vita Zap está vazio');
    await act(async () => botao('Restaurar um backup').click());
    await pausa();
    expect(el.textContent).toContain('Para restaurar: escolha o arquivo em "Importar backup (JSON)"');
    expect(el.textContent).not.toContain('Parece que este Vita Zap está vazio'); // já está na aba da restauração
  });

  it('0.7.87: com a opção de arquivo no padrão (desligada), a abertura do painel NÃO grava arquivo nenhum no computador', async () => {
    const db = await abrirBanco();
    await salvarCampanha(db, campanha);
    db.close();
    await act(async () => raiz.render(createElement(App)));
    await pausa(6500);
    expect(baixar).not.toHaveBeenCalled();
  }, 20_000);

  it('"Estou começando agora" dispensa o cartão', async () => {
    await act(async () => raiz.render(createElement(App)));
    await pausa(150);
    await act(async () => botao('Estou começando agora').click());
    expect(el.textContent).not.toContain('Parece que este Vita Zap está vazio');
  });

  it('com dados guardados: sem cartão, e o backup do dia sai sozinho na abertura do painel (uma vez)', async () => {
    const db = await abrirBanco();
    await salvarCampanha(db, campanha);
    await salvarEstadoBackupAuto(db, { ...ESTADO_BACKUP_PADRAO, ligado: true, escolhido: true }); // 0.7.87: o arquivo nasce desligado; aqui a pessoa o ligou
    db.close();
    await act(async () => raiz.render(createElement(App)));
    await pausa(150);
    expect(el.textContent).not.toContain('Parece que este Vita Zap está vazio');
    await vi.waitFor(() => expect(baixar).toHaveBeenCalledTimes(1), { timeout: 9000, interval: 200 });
    expect(baixar.mock.calls[0][0]).toBe('VitaZap-backups/vita-zap-backup-semanal.json'); // 0.7.77: primeiro arquivo (nunca fez) = semanal
    const db2 = await abrirBanco();
    await vi.waitFor(async () => expect((await lerEstadoBackupAuto(db2)).ultimoEm).not.toBeNull(), { timeout: 3000 });
  }, 20_000);

  it('falha do download na abertura: o painel segue funcionando e o erro fica anotado', async () => {
    baixar.mockRejectedValueOnce(new Error('sem permissão'));
    const db = await abrirBanco();
    await salvarCampanha(db, campanha);
    await salvarEstadoBackupAuto(db, { ...ESTADO_BACKUP_PADRAO, ligado: true, escolhido: true });
    db.close();
    await act(async () => raiz.render(createElement(App)));
    await vi.waitFor(() => expect(baixar).toHaveBeenCalledTimes(1), { timeout: 9000, interval: 200 });
    await pausa(200);
    expect(el.querySelector('.abas')).not.toBeNull();
    const db2 = await abrirBanco();
    expect((await lerEstadoBackupAuto(db2)).ultimoErro).toBe('sem permissão');
  }, 20_000);
});
