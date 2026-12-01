// @vitest-environment jsdom
//
// 0.7.68: lista "Não enviar mais" na aba Dados: coluna de prazo e observação, filtro, edição, confirmação ao afrouxar. Nomes fictícios.

import 'fake-indexeddb/auto';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { abrirBanco, listarNaoEnviarTodos, marcarNaoEnviar, type Banco } from '../src/shared/banco';
import { fimDoDia } from '../src/shared/bloqueio';
import type { NaoEnviar } from '../src/shared/exportar';
import type { DadosLocais } from '../src/sidepanel/App';
import type { CrmPainel } from '../src/sidepanel/crm';
import { Dados } from '../src/sidepanel/Dados';
import { instalarChromeFalso } from './ajuda/chrome-falso';

vi.mock('../src/sidepanel/ContaCrm', () => ({ ContaCrm: () => null }));
vi.mock('../src/sidepanel/CrmBackup', () => ({ CrmBackup: () => null }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let db: Banco;
let raiz: Root;
let el: HTMLElement;
let n = 0;
const base = (nome: string, extra: Partial<NaoEnviar> = {}): NaoEnviar => ({ chave: nome.toLowerCase(), nome, desde: '2026-12-01T12:00:00.000Z', motivo: 'não enviar mais', origem: 'manual', ...extra });

async function montar(lista: NaoEnviar[]) {
  instalarChromeFalso();
  db = await abrirBanco(`dados-prazo-${(n += 1)}`);
  for (const r of lista) await marcarNaoEnviar(db, r, { semAvisar: true });
  const dados: DadosLocais = { contatos: [], campanhas: [], envios: [], naoEnviar: lista };
  el = document.createElement('div');
  document.body.append(el);
  raiz = createRoot(el);
  const crm = { dados: null, repo: {} } as unknown as CrmPainel;
  await act(async () => {
    raiz.render(createElement(Dados, { db, dados, aoMudar: async () => undefined, crm }));
  });
}
afterEach(async () => {
  await act(async () => raiz.unmount());
  el.remove();
  vi.restoreAllMocks();
});

const linha = (nome: string) => [...el.querySelectorAll('li')].find((l) => (l.textContent ?? '').includes(nome)) as HTMLElement | undefined;
const botao = (texto: string, raizEl: ParentNode = el) => [...raizEl.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes(texto)) as HTMLButtonElement;
const clicar = (b: HTMLElement) => act(async () => b.click());
function escolher(sel: HTMLSelectElement, valor: string) {
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set?.call(sel, valor);
  sel.dispatchEvent(new Event('change', { bubbles: true }));
}
const seletor = (_: string) => el.querySelector('select[aria-label="Filtro de prazo"]') as HTMLSelectElement;

const LISTA = [
  base('Ana'),
  base('Bia', { ate: fimDoDia('2099-01-10'), prazoDias: 60, obs: 'volta em janeiro' }),
  base('Caio', { ate: fimDoDia('2026-11-01'), prazoDias: 30 }),
];

describe('aba Dados: lista "Não enviar mais" com prazo', () => {
  beforeEach(() => undefined);

  it('mostra prazo e observação de cada um e avisa que a pausa vale só neste computador', async () => {
    await montar(LISTA);
    expect(linha('Ana')?.textContent).toContain('Prazo: definitivo');
    expect(linha('Bia')?.textContent).toContain('Prazo: até 10/01/2099 (pausa de 60 dias)');
    expect(linha('Bia')?.textContent).toContain('Obs.: volta em janeiro');
    expect(linha('Bia')?.textContent).toContain('Pausa só neste computador');
    expect(linha('Caio')?.textContent).toContain('Prazo: venceu em 01/11/2026');
    expect(el.textContent).toContain('Pausa com prazo vale só neste computador; o definitivo vale para a equipe.');
  });

  it('filtro: definitivos / com prazo / vencidos', async () => {
    await montar(LISTA);
    const nomes = () => ['Ana', 'Bia', 'Caio'].filter((x) => linha(x));
    await act(async () => escolher(seletor('Mostrar'), 'definitivos'));
    expect(nomes()).toEqual(['Ana']);
    await act(async () => escolher(seletor('Mostrar'), 'com_prazo'));
    expect(nomes()).toEqual(['Bia']);
    await act(async () => escolher(seletor('Mostrar'), 'vencidos'));
    expect(nomes()).toEqual(['Caio']);
    await act(async () => escolher(seletor('Mostrar'), 'todos'));
    expect(nomes()).toEqual(['Ana', 'Bia', 'Caio']);
  });

  it('editar definitivo → prazo EXIGE confirmação: recusar não muda nada; confirmar vira pausa só deste computador', async () => {
    await montar(LISTA);
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    await clicar(botao('Editar prazo', linha('Ana')!));
    const dialogo = () => el.querySelector('[data-escolher-bloqueio]') as HTMLElement;
    await act(async () => escolher(dialogo().querySelector('select') as HTMLSelectElement, '30'));
    await clicar(botao('Salvar', dialogo()));
    expect(confirmar).toHaveBeenCalledTimes(1);
    expect(confirmar.mock.calls[0][0]).toContain('AFROUXA');
    expect((await listarNaoEnviarTodos(db)).find((x) => x.nome === 'Ana')?.ate).toBeUndefined(); // recusou: continua definitivo
    await clicar(botao('Salvar', dialogo()));
    expect(confirmar).toHaveBeenCalledTimes(2);
    const ana = (await listarNaoEnviarTodos(db)).find((x) => x.nome === 'Ana')!;
    expect(ana.prazoDias).toBe(30);
    expect(ana.crm).toBeUndefined();
  });

  it('editar pausa → definitivo e só a observação NÃO pedem confirmação', async () => {
    await montar(LISTA);
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(true);
    await clicar(botao('Editar prazo', linha('Bia')!));
    const dialogo = () => el.querySelector('[data-escolher-bloqueio]') as HTMLElement;
    await act(async () => escolher(dialogo().querySelector('select') as HTMLSelectElement, 'definitivo'));
    await clicar(botao('Salvar', dialogo()));
    const bia = (await listarNaoEnviarTodos(db)).find((x) => x.nome === 'Bia')!;
    expect(bia.ate).toBeUndefined();
    expect(bia.obs).toBe('volta em janeiro');
    expect(confirmar).not.toHaveBeenCalled();
  });
});
