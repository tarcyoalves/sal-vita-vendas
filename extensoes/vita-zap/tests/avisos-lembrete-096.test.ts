// @vitest-environment jsdom
//
// 0.7.96: avisos de lembrete vencido empilhados (antes cada um era um toast no mesmo lugar e os textos se sobrepunham).
// Máximo 3 visíveis + "e mais N lembretes"; fechar e "Abrir conversa" em cada um; sem repetição; fechado não volta até o próximo disparo.

import { nomeCurto } from '../src/shared/nome-exibido';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { iniciarCrm, type ControladorCrm } from '../src/content/crm';
import { criarPilhaLembretes, type AvisoLembrete, type PilhaLembretes } from '../src/content/crm/avisos-lembrete';
import { mostrarAviso } from '../src/content/crm/popover';
import { ESTILO } from '../src/content/crm/estilo';
import { limparAvisos } from '../src/content/crm/ui';
import { instalarChromeFalso } from './ajuda/chrome-falso';
import { montarWhatsApp } from './ajuda/whatsapp-falso';

const overlay = (): ShadowRoot => document.getElementById('vita-zap-overlay')!.shadowRoot!;
const cartoes = (): HTMLElement[] => [...(overlay().querySelectorAll('.aviso-lembrete') as NodeListOf<HTMLElement>)];
const maisBotao = (): HTMLButtonElement | null => overlay().querySelector('.mais-lembretes');
const aviso = (n: number, disparadoEm = 1000): AvisoLembrete => ({ id: `l${n}`, nome: `Cliente ${n} - 44.249.714/0001-0${n} - (77)99855-014${n} - VITÓRIA DA CONQUISTA - BA`, telefone: `557799855014${n}`, disparadoEm });

let pilha: PilhaLembretes;
let abertas: AvisoLembrete[];
let listas: number;

beforeEach(() => {
  limparAvisos();
  document.body.innerHTML = '';
  abertas = [];
  listas = 0;
  pilha = criarPilhaLembretes({ abrirConversa: (l) => abertas.push(l), abrirLista: () => (listas += 1) });
});
afterEach(() => {
  pilha.remover();
  document.getElementById('vita-zap-overlay')?.remove();
});

describe('pilha de avisos de lembrete', () => {
  it('5 vencidos ao mesmo tempo: 3 empilhados no mesmo recipiente (nunca sobrepostos) + "e mais 2 lembretes"', () => {
    for (let i = 1; i <= 5; i++) pilha.mostrar(aviso(i));
    const lista = cartoes();
    expect(lista).toHaveLength(3);
    // todos no MESMO recipiente em coluna; nenhum cartão tem posição própria (era isso que os empilhava no mesmo ponto)
    const pais = new Set(lista.map((c) => c.parentElement));
    expect(pais.size).toBe(1);
    expect([...pais][0]!.className).toBe('pilha-lembretes');
    const css = ESTILO.split('\n').filter((l) => /^\.aviso-lembrete\s*\{/.test(l)).join('');
    expect(css).not.toMatch(/position:\s*(fixed|absolute)/);
    expect(ESTILO).toMatch(/\.pilha-lembretes\s*\{[^}]*flex-direction:\s*column/);
    expect(maisBotao()?.textContent).toBe('e mais 2 lembretes');
    // cada cartão mantém toda a informação que o aviso já mostrava
    expect(lista[0].textContent).toContain(`${nomeCurto(aviso(1).nome)}: hora de retomar a conversa.`);
    expect(lista[0].title).toBe(aviso(1).nome); // 0.8.0: curto na tela, nome inteiro ao passar o mouse
    expect(lista[0].textContent).toContain('hora de retomar a conversa.');
    expect(lista[0].querySelector('svg')).not.toBeNull(); // relógio em SVG, sem emoji
    expect(lista[0].textContent).not.toContain('⏰');
    for (const c of lista) {
      expect([...c.querySelectorAll('button')].map((b) => b.textContent?.trim() || b.getAttribute('aria-label'))).toEqual(['Abrir conversa', 'Fechar este lembrete']);
    }
  });

  it('fechar um: o próximo da fila ocupa o lugar e o contador diminui', () => {
    for (let i = 1; i <= 5; i++) pilha.mostrar(aviso(i));
    (cartoes()[0].querySelector('.al-fechar') as HTMLButtonElement).click();
    expect(cartoes().map((c) => c.getAttribute('data-lembrete'))).toEqual(['l2', 'l3', 'l4']);
    expect(maisBotao()?.textContent).toBe('e mais 1 lembrete');
    (cartoes()[0].querySelector('.al-fechar') as HTMLButtonElement).click();
    expect(cartoes().map((c) => c.getAttribute('data-lembrete'))).toEqual(['l3', 'l4', 'l5']);
    expect(maisBotao()).toBeNull();
  });

  it('não duplica: o mesmo lembrete chegando de novo atualiza o cartão que já existe', () => {
    pilha.mostrar(aviso(1));
    pilha.mostrar(aviso(1));
    pilha.mostrar({ ...aviso(1), nome: 'Nome novo' });
    expect(cartoes()).toHaveLength(1);
    expect(cartoes()[0].textContent).toContain('Nome novo');
    expect(pilha.total()).toBe(1);
  });

  it('fechado não reaparece a cada ciclo; só volta em um disparo novo', () => {
    pilha.mostrar(aviso(1, 1000));
    (cartoes()[0].querySelector('.al-fechar') as HTMLButtonElement).click();
    expect(cartoes()).toHaveLength(0);
    pilha.mostrar(aviso(1, 1000)); // o ciclo seguinte entrega o mesmo disparo
    pilha.mostrar(aviso(1, 1000));
    expect(cartoes()).toHaveLength(0);
    pilha.mostrar(aviso(1, 2000)); // próximo disparo do mesmo lembrete
    expect(cartoes()).toHaveLength(1);
  });

  it('"Abrir conversa" abre a conversa do lembrete e fecha o cartão; "e mais N" abre a lista', () => {
    for (let i = 1; i <= 4; i++) pilha.mostrar(aviso(i));
    (cartoes()[1].querySelector('.al-abrir') as HTMLButtonElement).click();
    expect(abertas.map((l) => l.id)).toEqual(['l2']);
    expect(cartoes().map((c) => c.getAttribute('data-lembrete'))).toEqual(['l1', 'l3', 'l4']);
    maisBotao()?.click(); // nenhum "e mais" agora (3 restantes)
    expect(listas).toBe(0);
    pilha.mostrar(aviso(5));
    pilha.mostrar(aviso(6));
    maisBotao()!.click();
    expect(listas).toBe(1);
  });

  it('avisos comuns (toast) também empilham em um recipiente só, no máximo 3', () => {
    for (let i = 1; i <= 5; i++) mostrarAviso(`Aviso ${i}`);
    const toasts = [...overlay().querySelectorAll('.toast')];
    expect(toasts.map((t) => t.textContent)).toEqual(['Aviso 3', 'Aviso 4', 'Aviso 5']);
    expect(new Set(toasts.map((t) => t.parentElement)).size).toBe(1);
    expect(ESTILO).not.toMatch(/\.toast\s*\{[^}]*position:\s*fixed/);
  });
});

describe('pela mensagem do service worker (conversa real do content script)', () => {
  let ctrl: ControladorCrm | null = null;
  afterEach(() => {
    ctrl?.parar();
    ctrl = null;
  });

  it('5 mensagens de lembrete disparado: 3 cartões + "e mais 2"; repetir a mensagem não duplica; "e mais" pede a aba Lembretes do painel', async () => {
    const chrome = instalarChromeFalso({ 'vz.config': { barraSuperior: false } });
    let ouvinte: ((m: unknown) => void) | null = null;
    (globalThis as unknown as { chrome: { runtime: { onMessage: { addListener: (f: (m: unknown) => void) => void } } } }).chrome.runtime.onMessage.addListener = (f) => {
      ouvinte = f;
    };
    montarWhatsApp([{ nome: 'Ana Souza', data: '11:40', previa: 'Oi' }], 'Ana Souza');
    ctrl = await iniciarCrm({ agora: () => new Date('2026-10-21T15:00:00Z'), periodicoMs: 0 });
    expect(ouvinte).not.toBeNull();
    const entregar = (n: number) => ouvinte!({ tipo: 'vitaZap:lembreteDisparado', lembrete: aviso(n) });
    for (let i = 1; i <= 5; i++) entregar(i);
    entregar(2);
    entregar(5);
    expect(cartoes()).toHaveLength(3);
    expect(maisBotao()?.textContent).toBe('e mais 2 lembretes');
    maisBotao()!.click();
    await vi.waitFor(() => expect((chrome.dados.get('vz.config') as { pedidoPainel?: { aba: string } }).pedidoPainel?.aba).toBe('lembretes'));
  });
});
