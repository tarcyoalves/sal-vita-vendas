// @vitest-environment jsdom
//
// 0.7.86: atividade do atendente. Contadores puros, idempotência, só mensagens NOVAS no fim da conversa aberta (nunca as antigas nem as de rolar para cima),
// grupo não conta, e a mesma mensagem vista pela conversa e pela campanha não conta duas vezes. Dados fictícios.

import { beforeEach, describe, expect, it } from 'vitest';
import { ObservadorDeSaidas } from '../src/content/crm/atividade-conversa';
import { adotarUsuario, aplicarEvento, diasParaEnvio, estadoVazio, haNovidadeParaEnviar, linhaDeHoje, mesclarAtividade, normalizarEstadoAtividade, novasSaidas, type MensagemVista } from '../src/shared/atividade';

const HOJE = '2026-12-08';
const T = Date.parse('2026-12-08T15:00:00Z');
const msg = (ev: Partial<Parameters<typeof aplicarEvento>[1]> & { chave: string }) => ({ tipo: 'mensagem' as const, cliente: false, fonte: 'conversa' as const, em: T, ...ev });

describe('contadores do dia', () => {
  it('conta mensagens, conversas DISTINTAS, clientes e as ações por clique', () => {
    let e = estadoVazio();
    e = aplicarEvento(e, msg({ chave: 'a', quantidade: 3, cliente: true }), HOJE);
    e = aplicarEvento(e, msg({ chave: 'a', em: T + 1000 }), HOJE);
    e = aplicarEvento(e, msg({ chave: 'b', em: T + 2000 }), HOJE);
    e = aplicarEvento(e, { tipo: 'agendamento' }, HOJE);
    e = aplicarEvento(e, { tipo: 'lead' }, HOJE);
    e = aplicarEvento(e, { tipo: 'fase' }, HOJE);
    expect(e.dias[HOJE]).toMatchObject({ mensagensEnviadas: 5, contatosFeitos: 2, contatosClientes: 1, agendamentos: 1, leadsCriados: 1, fasesMovidas: 1 });
    expect(linhaDeHoje(e, HOJE)).toBe('Hoje: 2 contatos feitos, 1 agendado');
    expect(linhaDeHoje(estadoVazio(), HOJE)).toBe('Hoje: 0 contatos feitos, 0 agendados');
  });

  it('a mesma mensagem vista pela conversa aberta e pela campanha conta uma vez; duas mensagens da mesma fonte contam as duas', () => {
    let e = aplicarEvento(estadoVazio(), msg({ chave: 'a', fonte: 'conversa' }), HOJE);
    e = aplicarEvento(e, msg({ chave: 'a', fonte: 'campanha', em: T + 20_000 }), HOJE);
    expect(e.dias[HOJE]!.mensagensEnviadas).toBe(1);
    e = aplicarEvento(e, msg({ chave: 'a', fonte: 'conversa', em: T + 30_000 }), HOJE);
    expect(e.dias[HOJE]!.mensagensEnviadas).toBe(2);
    e = aplicarEvento(e, msg({ chave: 'a', fonte: 'campanha', em: T + 10 * 60_000 }), HOJE); // outro minuto: é outra mensagem
    expect(e.dias[HOJE]!.mensagensEnviadas).toBe(3);
    expect(e.dias[HOJE]!.contatosFeitos).toBe(1);
  });

  it('guarda 31 dias, manda os últimos 7 só com atividade, e a assinatura faz o reenvio ser idempotente', () => {
    let e = estadoVazio();
    for (let d = 1; d <= 8; d += 1) e = aplicarEvento(e, { tipo: 'agendamento' }, `2026-11-${String(d).padStart(2, '0')}`);
    e = aplicarEvento(e, { tipo: 'fase' }, '2026-12-02');
    e = aplicarEvento(e, { tipo: 'fase' }, HOJE);
    expect(Object.keys(e.dias)).not.toContain('2026-11-01'); // fora dos 31 dias
    const dias = diasParaEnvio(e, HOJE);
    expect(dias.map((d) => d.data)).toEqual(['2026-12-02', HOJE]);
    const n1 = haNovidadeParaEnviar(e, HOJE)!;
    expect(n1.dias).toHaveLength(2);
    const confirmado = { ...e, confirmado: { assinatura: n1.assinatura, em: T } };
    expect(haNovidadeParaEnviar(confirmado, HOJE)).toBeNull(); // nada novo: nenhum reenvio
    expect(haNovidadeParaEnviar(aplicarEvento(confirmado, { tipo: 'fase' }, HOJE), HOJE)).not.toBeNull();
    expect(haNovidadeParaEnviar(estadoVazio(), HOJE)).toBeNull();
  });

  it('outro usuário no computador recomeça do zero; o primeiro login adota o que já havia', () => {
    const e = aplicarEvento(estadoVazio(), { tipo: 'fase' }, HOJE);
    const a = adotarUsuario(e, 7);
    expect(a.usuarioId).toBe(7);
    expect(a.dias[HOJE]).toBeDefined();
    expect(adotarUsuario(a, 7)).toBe(a);
    expect(adotarUsuario(a, 8).dias).toEqual({});
  });

  it('lê estado antigo ou estranho sem erro e mescla backup pelo maior valor', () => {
    expect(normalizarEstadoAtividade(null)).toMatchObject({ dias: {}, usuarioId: null });
    expect(normalizarEstadoAtividade({ dias: { '2026-12-08': { agendamentos: -4, mensagensEnviadas: 'x' }, ruim: {} } }).dias[HOJE]).toMatchObject({ agendamentos: 0, mensagensEnviadas: 0 });
    const a = aplicarEvento(aplicarEvento(estadoVazio(), msg({ chave: 'a' }), HOJE), { tipo: 'fase' }, HOJE);
    const b = aplicarEvento(aplicarEvento(estadoVazio(), msg({ chave: 'b' }), HOJE), { tipo: 'fase' }, HOJE);
    const m = mesclarAtividade(a, b, 'mesclar');
    expect(m.dias[HOJE]).toMatchObject({ contatosFeitos: 2, fasesMovidas: 1, mensagensEnviadas: 1 });
    expect(mesclarAtividade(a, b, 'substituir').dias[HOJE]!.contatos).toEqual(['b']);
  });
});

describe('novasSaidas: só o que surge no fim depois que a conversa abriu', () => {
  const m = (id: string, minha: boolean, quandoMs: number | null = null): MensagemVista => ({ id, minha, quandoMs });
  const antigas = [m('1', true), m('2', false), m('3', true)];

  it('ao abrir, nada do que já estava na tela conta', () => {
    expect(novasSaidas(null, 'c', antigas, T).novas).toEqual([]);
  });

  it('mensagem minha nova no fim conta uma vez; ver de novo não repete; a do cliente não conta', () => {
    const r1 = novasSaidas(null, 'c', antigas, T).rastro;
    const com = [...antigas, m('4', false), m('5', true)];
    const r2 = novasSaidas(r1, 'c', com, T + 1000);
    expect(r2.novas.map((x) => x.id)).toEqual(['5']);
    expect(novasSaidas(r2.rastro, 'c', com, T + 2000).novas).toEqual([]);
  });

  it('mensagens que carregam ao rolar para cima (antes da primeira) não contam', () => {
    const r1 = novasSaidas(null, 'c', antigas, T).rastro;
    const rolou = [m('a', true), m('b', true), ...antigas];
    expect(novasSaidas(r1, 'c', rolou, T + 1000).novas).toEqual([]);
  });

  it('histórico que carrega devagar numa conversa aberta vazia não conta (a hora é anterior à abertura)', () => {
    const r1 = novasSaidas(null, 'c', [], T).rastro;
    const velhas = [m('x', true, T - 3 * 3_600_000), m('y', true, T - 2 * 3_600_000)];
    expect(novasSaidas(r1, 'c', velhas, T + 1000).novas).toEqual([]);
    expect(novasSaidas(r1, 'c', [...velhas, m('z', true, T + 5000)], T + 6000).novas.map((x) => x.id)).toEqual(['z']);
    // sem hora e sem nada visto antes: não arrisca
    expect(novasSaidas(r1, 'c', [m('w', true)], T + 1000).novas).toEqual([]);
  });

  it('conversa diferente recomeça; se a última conhecida sumiu da tela, recomeça sem contar', () => {
    const r1 = novasSaidas(null, 'c', antigas, T).rastro;
    expect(novasSaidas(r1, 'outra', [m('9', true)], T + 1).novas).toEqual([]);
    expect(novasSaidas(r1, 'c', [m('7', true), m('8', true)], T + 1).novas).toEqual([]);
  });
});

describe('no DOM: o observador da conversa aberta', () => {
  function montar(jid: string, ids: Array<[string, boolean]>): void {
    document.body.innerHTML = `<div id="main"><header data-testid="conversation-header"></header><div id="msgs"></div></div>`;
    const alvo = document.getElementById('msgs')!;
    for (const [id, minha] of ids) alvo.append(linha(jid, id, minha));
  }
  function linha(jid: string, id: string, minha: boolean): HTMLElement {
    const el = document.createElement('div');
    el.setAttribute('data-id', `${minha ? 'true' : 'false'}_${jid}_${id}`);
    el.className = minha ? 'message-out' : 'message-in';
    el.innerHTML = '<span class="selectable-text">x</span>';
    return el;
  }
  const alvo = (): HTMLElement => document.getElementById('msgs')!;

  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('conversa individual: as de antes não contam; a nova mensagem minha no fim conta; rolar para cima não conta', () => {
    const jid = '5584999990000@c.us';
    montar(jid, [['A1', true], ['A2', false], ['A3', true]]);
    const o = new ObservadorDeSaidas();
    expect(o.observar('c1', 'Ana Souza', T)).toBe(0);
    expect(o.observar('c1', 'Ana Souza', T + 100)).toBe(0);
    alvo().append(linha(jid, 'B1', true));
    expect(o.observar('c1', 'Ana Souza', T + 200)).toBe(1);
    expect(o.observar('c1', 'Ana Souza', T + 300)).toBe(0); // já contada
    alvo().prepend(linha(jid, 'Z1', true), linha(jid, 'Z0', true));
    expect(o.observar('c1', 'Ana Souza', T + 400)).toBe(0); // histórico antigo ao rolar
    alvo().append(linha(jid, 'B2', false), linha(jid, 'B3', true), linha(jid, 'B4', true));
    expect(o.observar('c1', 'Ana Souza', T + 500)).toBe(2);
  });

  it('grupo não conta', () => {
    const jid = '120363000000000000@g.us';
    montar(jid, [['A1', false], ['A2', true]]);
    const o = new ObservadorDeSaidas();
    expect(o.observar('g', 'Equipe Vendas', T)).toBe(0);
    alvo().append(linha(jid, 'B1', true));
    expect(o.observar('g', 'Equipe Vendas', T + 100)).toBe(0);
  });
});
