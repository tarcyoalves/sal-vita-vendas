// @vitest-environment jsdom
//
// 0.7.91: lista negra na aba Clientes (bloquear, selo, desbloquear, filtro "Bloqueados"). Nomes fictícios.

import 'fake-indexeddb/auto';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { abrirBanco, listarNaoEnviar, listarNaoEnviarTodos, marcarNaoEnviar, type Banco } from '../src/shared/banco';
import { bloqueiosParaFiltro, fimDoDia } from '../src/shared/bloqueio';
import { chaveContato } from '../src/shared/nomes';
import { avaliarContato, FILTROS_PADRAO } from '../src/shared/filtros';
import { Clientes } from '../src/sidepanel/Clientes';
import type { EquipeDoPainel } from '../src/sidepanel/equipe';
import { useCrm } from '../src/sidepanel/crm';
import { instalarChromeFalso } from './ajuda/chrome-falso';
import { contato, porId } from './ajuda/fabrica';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let raiz: Root;
let el: HTMLElement;
let db: Banco;
let n = 0;
const conv = (nome: string) => ({ chave: nome.toLowerCase(), nome, ultimaDeMim: false, naoLida: false, naoLidas: 0, grupo: false, arquivada: false, rotuloData: null, dataMsg: '2026-12-01', hora: null, previa: 'oi', ass: `${nome}|0`, desdeEm: 0, vistaEm: 0 });
const pausa = () => act(async () => void (await new Promise((r) => setTimeout(r, 25))));
const botao = (t: string, dentro: ParentNode = el) => [...dentro.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim() === t) as HTMLButtonElement;
const cartao = (nome: string) => [...el.querySelectorAll('li.cliente-item')].find((l) => (l.textContent ?? '').includes(nome)) as HTMLElement;
const clicar = async (b: HTMLElement) => {
  await act(async () => b.click());
  await pausa();
};

async function montar(equipe: EquipeDoPainel | null = null) {
  instalarChromeFalso({
    'vz.conversas': { ana: conv('Ana Cliente'), bruno: conv('Bruno Cliente') },
    'vz.contatos': porId(contato('Ana Cliente'), contato('Bruno Cliente')),
  });
  db = await abrirBanco(`lista-negra-${(n += 1)}`);
  el = document.createElement('div');
  document.body.append(el);
  raiz = createRoot(el);
  function Tela() {
    return createElement(Clientes, { crm: useCrm(), db, equipe });
  }
  await act(async () => raiz.render(createElement(Tela)));
  await pausa();
}
beforeEach(() => {
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(async () => {
  await act(async () => raiz.unmount());
  el.remove();
  vi.restoreAllMocks();
});

describe('aba Clientes: lista negra', () => {
  it('bloquear definitivo: a escolha abre com "Nunca mais (lista negra)" primeiro, confirma, grava e mostra o selo; o botão vira Desbloquear', async () => {
    await montar();
    await clicar(cartao('Ana Cliente').querySelector('[data-bloquear]') as HTMLElement);
    const sel = el.querySelector('[data-escolher-bloqueio] select') as HTMLSelectElement;
    expect([...sel.options][0]!.textContent).toBe('Nunca mais (lista negra)');
    expect(sel.value).toBe('definitivo');
    expect([...sel.options].map((o) => o.textContent)).toContain('Por 30 dias');
    await clicar(botao('Bloquear', el.querySelector('[data-escolher-bloqueio]')!));
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('Ana Cliente não vai receber nenhuma campanha, follow-up nem reativação, de nenhum atendente'));
    const l = await listarNaoEnviarTodos(db);
    expect(l).toHaveLength(1);
    expect(l[0]!.chave).toBe(chaveContato('Ana Cliente'));
    expect(l[0]!.ate).toBeUndefined();
    expect(cartao('Ana Cliente').textContent).toContain('Bloqueado: nunca enviar');
    expect(botao('Desbloquear', cartao('Ana Cliente'))).toBeTruthy();
    expect(cartao('Bruno Cliente').textContent).not.toContain('Bloqueado');
  });

  it('cancelar a confirmação não grava', async () => {
    await montar();
    vi.mocked(window.confirm).mockReturnValue(false);
    await clicar(cartao('Ana Cliente').querySelector('[data-bloquear]') as HTMLElement);
    await clicar(botao('Bloquear', el.querySelector('[data-escolher-bloqueio]')!));
    expect(await listarNaoEnviarTodos(db)).toHaveLength(0);
  });

  it('desbloquear chama o desfazer da equipe (aqui e no CRM), o selo some e a mensagem do CRM aparece', async () => {
    const desmarcar = vi.fn(async (chave: string) => {
      const { desmarcarNaoEnviar } = await import('../src/shared/banco');
      await desmarcarNaoEnviar(db, chave);
      return { ok: true as const, mensagem: 'Ana Cliente saiu da lista "Não enviar mais" (também no CRM).' };
    });
    await montar({ desmarcar } as unknown as EquipeDoPainel);
    await clicar(cartao('Ana Cliente').querySelector('[data-bloquear]') as HTMLElement);
    await clicar(botao('Bloquear', el.querySelector('[data-escolher-bloqueio]')!));
    expect(cartao('Ana Cliente').textContent).toContain('Bloqueado: nunca enviar');
    await clicar(botao('Desbloquear', cartao('Ana Cliente')));
    expect(desmarcar).toHaveBeenCalledWith(chaveContato('Ana Cliente'));
    expect(cartao('Ana Cliente').textContent).not.toContain('Bloqueado');
    expect(el.textContent).toContain('também no CRM');
  });

  it('filtro "Bloqueados (N)" lista TODOS os registros, inclusive quem não é cliente da aba, com prazo, motivo e origem; pausa mostra "Pausado até"', async () => {
    await montar();
    await marcarNaoEnviar(db, { chave: 'fulano de fora', nome: 'Fulano de Fora', desde: '2026-11-20T12:00:00.000Z', motivo: 'pediu para sair (lido pela IA)', origem: 'ia', crm: true }, { semAvisar: true });
    await marcarNaoEnviar(db, { chave: chaveContato('Bruno Cliente'), nome: 'Bruno Cliente', desde: '2026-12-02T12:00:00.000Z', motivo: 'bloqueado na aba Clientes', origem: 'manual', ate: fimDoDia('2099-03-15'), prazoDias: 90, obs: 'volta em março' }, { semAvisar: true });
    await marcarNaoEnviar(db, { chave: 'vencido', nome: 'Pausa Vencida', desde: '2026-01-01T12:00:00.000Z', motivo: 'x', ate: fimDoDia('2026-02-01') }, { semAvisar: true });
    await act(async () => raiz.unmount());
    raiz = createRoot(el);
    await act(async () => raiz.render(createElement(function T() { return createElement(Clientes, { crm: useCrm(), db }); })));
    await pausa();
    expect(cartao('Bruno Cliente').textContent).toContain('Pausado até 15/03');
    const chip = el.querySelector('[data-filtro-bloqueados]') as HTMLElement;
    expect(chip.textContent).toBe('Bloqueados (2)');
    await clicar(chip);
    const lista = el.querySelector('[data-lista-negra]')!;
    expect(lista.querySelectorAll('li')).toHaveLength(2);
    expect(lista.textContent).toContain('Fulano de Fora');
    expect(lista.textContent).toContain('pediu para sair (lido pela IA)');
    expect(lista.textContent).toContain('definitivo');
    expect(lista.textContent).toContain('até 15/03/2099');
    expect(lista.textContent).toContain('volta em março');
    expect(lista.textContent).not.toContain('Pausa Vencida');
    expect([...lista.querySelectorAll('li')].every((li) => botao('Desbloquear', li))).toBe(true);
  });

  it('a campanha não inclui quem está na lista negra (regra existente do envio)', async () => {
    await montar();
    await marcarNaoEnviar(db, { chave: chaveContato('Ana Cliente'), nome: 'Ana Cliente', desde: '2026-12-01T12:00:00.000Z', motivo: 'bloqueado na aba Clientes', origem: 'manual' }, { semAvisar: true });
    const agora = new Date('2026-10-19T15:00:00Z');
    const c = (nome: string) => ({ chave: chaveContato(nome), nome, rotuloData: '10/09/2026', ultimaConversa: '2026-09-10', revisarData: null, soNumero: false, pareceGrupo: false, temConversa: true, duplicado: false, varridoEm: agora.toISOString() });
    const ctx = { agora: new Date(), ...bloqueiosParaFiltro(await listarNaoEnviar(db), new Date()), ultimoEnvioPorChave: new Map<string, string>() };
    const ana = avaliarContato(c('Ana Cliente'), { ...FILTROS_PADRAO }, ctx);
    const bruno = avaliarContato(c('Bruno Cliente'), { ...FILTROS_PADRAO }, ctx);
    expect(ana.situacao).toBe('excluido');
    expect(ana.motivo).toMatch(/Não enviar mais/);
    expect(bruno.situacao).not.toBe('excluido');
  });
});
