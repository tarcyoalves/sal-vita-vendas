// ⚠️ HTML SINTÉTICO, mais FIEL ao WhatsApp Web real que os outros falsos (0.7.81). O que ele imita do real (observado pelo dono):
// - a linha da lista tem um contêiner EXTERNO (role=listitem) e um elemento INTERNO que recebe o clique: evento só no externo não abre nada;
// - a busca FILTRA a lista nativa e mostra as seções "Conversas" e "Contatos" (e "Mensagens");
// - ícones de status vêm como <span data-icon="wds-ic-read"><svg><title>wds-ic-read</title></svg></span> (o nome do ícone é texto no HTML);
// - um GRUPO ("Game Américas") estava aberto antes de a extensão agir;
// - a lista própria da extensão cobre a lista nativa (o falso simula `document.elementFromPoint` com a cobertura e o visibility/pointer-events).
// Nada é enviado: tudo fica em `eventos`.

import { vi } from 'vitest';

export interface ContatoReal {
  nome: string;
  telefone: string;
  grupo?: boolean;
  /** Tem conversa (hora na linha) ou só contato da agenda (seção "Contatos"). */
  conversa?: boolean;
  previa?: string;
  /** Ícones extras da prévia (nome do ícone, com <svg><title>), ex.: 'ic-keyboard-voice-filled'. */
  icones?: string[];
  minha?: boolean;
}

export interface WhatsAppReal {
  eventos: string[];
  aberta(): string | null;
  busca(): string;
  linhasNativas(): HTMLElement[];
}

const ALTURA = 72;

export function montarWhatsAppReal(contatos: ContatoReal[], abertaInicial: string | null = null, op: { soLinhaInterna?: boolean } = {}): WhatsAppReal {
  const MouseEventReal = MouseEvent;
  vi.stubGlobal('MouseEvent', class extends MouseEventReal { constructor(t: string, i?: MouseEventInit) { super(t, { ...i, view: null }); } });
  document.body.className = '';
  document.body.innerHTML = `
  <div id="app"><div id="raiz">
    <div id="side">
      <header><span>Conversas</span></header>
      <div><input role="textbox" data-tab="3" aria-label="Pesquisar ou começar uma nova conversa" value="" /></div>
      <div id="pane-side"><div id="lista"></div></div>
    </div>
    <div id="main"></div>
  </div></div>`;
  const eventos: string[] = [];
  const lista = document.getElementById('lista')!;
  const main = document.getElementById('main')!;
  const input = document.querySelector('input')!;
  let aberta: string | null = null;
  const norm = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  const rect = (el: Element, y: number): void => {
    const r = { left: 0, top: y, right: 400, bottom: y + ALTURA, width: 400, height: ALTURA, x: 0, y, toJSON: () => ({}) };
    (el as HTMLElement).getBoundingClientRect = () => r as DOMRect;
    for (const f of el.querySelectorAll('*')) (f as HTMLElement).getBoundingClientRect = () => r as DOMRect;
  };
  const icone = (n: string): string => `<span data-icon="${n}"><svg viewBox="0 0 16 16"><title>${n}</title><path d="M0 0"/></svg></span>`;

  function abrir(c: ContatoReal): void {
    aberta = c.nome;
    eventos.push(`abriu:${c.nome}`);
    const jid = c.grupo ? `${c.telefone}-1600@g.us` : `${c.telefone}@c.us`;
    main.innerHTML = `<header>${c.grupo ? '<span data-icon="default-group"></span>' : ''}<span dir="auto" title="${c.nome}">${c.nome}</span></header>
      <div><div data-id="false_${jid}_AAA1"><span class="selectable-text">oi</span></div><div data-id="true_${jid}_AAA2"><span class="selectable-text">ola</span></div></div>
      <footer><div><div contenteditable="true" role="textbox" data-tab="10"></div></div><div><button aria-label="Mensagem de voz"><span data-icon="ptt"></span></button></div></footer>`;
  }

  const secao = (txt: string, y: number): HTMLElement => {
    const el = document.createElement('div');
    el.setAttribute('role', 'listitem');
    el.style.transform = `translateY(${y}px)`;
    el.innerHTML = `<div><div>${txt}</div></div>`;
    rect(el, y);
    return el;
  };
  const linha = (c: ContatoReal, y: number): HTMLElement => {
    const el = document.createElement('div');
    el.setAttribute('role', 'listitem');
    el.setAttribute('data-nome', c.nome);
    el.style.transform = `translateY(${y}px)`;
    const hora = c.conversa === false ? '' : '<div>11:40</div>';
    const status = c.minha ? icone('wds-ic-read') : '';
    const extras = (c.icones ?? []).map(icone).join('');
    const grupo = c.grupo ? '<span data-icon="default-group"></span>' : '';
    el.innerHTML = `<div class="interno" tabindex="-1">${grupo}<div><span dir="auto" title="${c.nome}">${c.nome}</span>${hora}</div><div>${status}${extras}${c.previa ? `<span title="${c.previa}"><span>${c.previa}</span></span>` : ''}</div></div>`;
    const interno = el.querySelector('.interno') as HTMLElement;
    // O WhatsApp real reage ao clique no elemento interno; no contêiner externo, não.
    (op.soLinhaInterna === false ? el : interno).addEventListener('click', () => abrir(c));
    rect(el, y);
    return el;
  };

  const desenhar = (q: string): void => {
    lista.replaceChildren();
    const t = norm(q.trim());
    const acha = (c: ContatoReal): boolean => t === '' || norm(c.nome).includes(t) || (t.replace(/\D/g, '').length >= 4 && c.telefone.includes(t.replace(/\D/g, '')));
    const achados = contatos.filter(acha);
    let y = 0;
    const conversas = achados.filter((c) => c.conversa !== false);
    const agenda = achados.filter((c) => c.conversa === false && t !== '');
    if (t !== '' && conversas.length > 0) lista.append(secao('Conversas', y)), (y += ALTURA);
    for (const c of conversas) { lista.append(linha(c, y)); y += ALTURA; }
    if (agenda.length > 0) { lista.append(secao('Contatos', y)); y += ALTURA; for (const c of agenda) { lista.append(linha(c, y)); y += ALTURA; } }
  };
  input.addEventListener('input', () => desenhar(input.value));
  desenhar('');
  const ini = contatos.find((c) => c.nome === abertaInicial);
  if (ini) abrir(ini);
  eventos.length = 0;

  // elementFromPoint do jsdom não existe: simula a lista própria COBRINDO a nativa (a menos que esteja invisível/sem clique) e, descoberta, devolve o elemento interno da linha.
  (document as unknown as { elementFromPoint: (x: number, y: number) => Element | null }).elementFromPoint = (_x, y) => {
    const host = document.getElementById('vita-zap-lista');
    if (host?.isConnected && host.style.visibility !== 'hidden' && host.style.pointerEvents !== 'none') return host;
    for (const el of lista.querySelectorAll<HTMLElement>('[role="listitem"]')) {
      const r = el.getBoundingClientRect();
      if (y >= r.top && y <= r.bottom) return (el.querySelector('.interno span') as Element | null) ?? el;
    }
    return null;
  };

  return { eventos, aberta: () => aberta, busca: () => input.value, linhasNativas: () => [...lista.querySelectorAll<HTMLElement>('[role="listitem"]')] };
}
