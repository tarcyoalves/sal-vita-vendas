// @vitest-environment jsdom
//
// WhatsApp Web de 12/2026, reconstruído do retrato anônimo do dono (07/12/2026): o cabeçalho tem um <button data-testid="conversation-info-header-button">
// transparente POR CIMA do nome; clicar no nome (span) não abre nada, só o botão abre a gaveta "chat-info-drawer". O número fica em
// "contact-info-secondary-title" > span(selectable-text) > span, no formato "+55 34 9999-9999". Os data-id das mensagens não têm mais o telefone.
// Dados fictícios.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TEMPOS_DADOS, lerDadosDoContato } from '../src/content/crm/dados-do-contato';
import { instalarChromeFalso } from './ajuda/chrome-falso';

function montar(numero: string | null): { abriu: () => boolean } {
  document.body.innerHTML = `
    <div id="app"><div id="side"></div>
      <div id="main">
        <header data-testid="conversation-header">
          <div data-testid="conversation-info-header">
            <div data-testid="conversation-header-avatar"><div></div></div>
            <button data-testid="conversation-info-header-button" type="button" aria-label="Dados do contato" title="Dados do contato"></button>
            <div data-testid="conversation-info-header-content"><div><div data-testid="conversation-info-header-chat-title-name"><div><div>
              <span data-testid="conversation-info-header-chat-title" dir="auto">Marcio Cliente Teste Mg</span>
            </div></div></div></div></div>
          </div>
        </header>
        <div data-testid="conv-msg-x" data-id="3EB0AB12CD34EF56"></div>
      </div>
    </div>`;
  let aberto = false;
  const botao = document.querySelector('[data-testid="conversation-info-header-button"]') as HTMLElement;
  botao.addEventListener('click', () => {
    if (aberto) return;
    aberto = true;
    const g = document.createElement('div');
    g.setAttribute('data-testid', 'chat-info-drawer');
    g.innerHTML = `
      <header><div><div><div><span><div><button aria-label="Fechar" type="button"></button></div></span></div></div></div>
        <div data-testid="contact-info-header"><h2><span><span><span>Dados do contato</span></span></span></h2></div></header>
      <div><div><section><div><div>
        <span data-testid="contact-info-subtitle selectable-text" dir="auto">Marcio Cliente Teste Mg</span>
        ${numero ? `<div data-testid="contact-info-secondary-title"><span data-testid="selectable-text" dir="auto"><span>${numero}</span></span></div>` : ''}
      </div></div></section></div></div>`;
    g.querySelector('button[aria-label="Fechar"]')!.addEventListener('click', () => {
      g.remove();
      aberto = false;
    });
    document.getElementById('app')!.append(g);
  });
  // O nome NÃO abre nada (o botão transparente fica por cima no WhatsApp real).
  return { abriu: () => aberto };
}

beforeEach(() => {
  instalarChromeFalso();
  // jsdom do vitest: o `window` global não é o Window do jsdom; os eventos de mouse/ponteiro ignoram o `view` (no Chrome real é o window da página).
  const MouseEventReal = MouseEvent;
  vi.stubGlobal('MouseEvent', class extends MouseEventReal { constructor(t: string, i?: MouseEventInit) { super(t, { ...i, view: null }); } });
  vi.stubGlobal('PointerEvent', undefined);
  Object.assign(TEMPOS_DADOS, { abrir: 300, ler: 300 });
});

afterEach(() => vi.unstubAllGlobals());

describe('WhatsApp de 12/2026 (retrato real): botão por cima do nome', () => {
  it('clica no botão do cabeçalho, lê "+55 34 9999-9999" da gaveta e fecha', async () => {
    const wa = montar('+55 34 9999-1234');
    const r = await lerDadosDoContato();
    expect(r.motivo).toBe('ok');
    expect(r.telefone).toMatch(/^55349{0,1}9991234$/);
    expect(wa.abriu()).toBe(false);
  });

  it('gaveta sem número: diz "sem número", não "painel não abriu"', async () => {
    montar(null);
    const r = await lerDadosDoContato();
    expect(r).toEqual({ telefone: null, motivo: 'sem-numero' });
  });
});
