import { describe, expect, it } from 'vitest';
import {
  JANELA_CONTATO_MS, agruparCarteira, diasSemComprar, fmtTel, podeRegistrarContato, tarefaDoContato,
} from '../client/src/components/radar/carteiraLogic';
import { aplicarConversoes } from '../client/src/components/radar/buscadorLogic';
import type { RadarCarteiraItem, RadarLead } from '../shared/radar';

const AGORA = new Date('2026-11-28T12:00:00Z');
const diasAtras = (n: number) => new Date(AGORA.getTime() - n * 86_400_000).toISOString();

function item(chave: string, ultimaCompraEm: string | null, tarefas: RadarCarteiraItem['tarefas'] = []): RadarCarteiraItem {
  return { chave, ultimaCompraEm, tarefas } as unknown as RadarCarteiraItem;
}

describe('fmtTel', () => {
  it('formata fixo de 10 dígitos', () => expect(fmtTel('8400000000')).toBe('(84) 0000-0000'));
  it('formata celular de 11 dígitos', () => expect(fmtTel('84900000000')).toBe('(84) 90000-0000'));
  it('ignora o DDI 55 em 12 e 13 dígitos', () => {
    expect(fmtTel('558400000000')).toBe('(84) 0000-0000');
    expect(fmtTel('5584900000000')).toBe('(84) 90000-0000');
  });
  it('devolve o texto como veio quando não é telefone', () => expect(fmtTel('123')).toBe('123'));
});

describe('diasSemComprar', () => {
  it('conta dias inteiros', () => expect(diasSemComprar(item('a', diasAtras(45)), AGORA)).toBe(45));
  it('null quando nunca comprou ou data inválida', () => {
    expect(diasSemComprar(item('a', null), AGORA)).toBeNull();
    expect(diasSemComprar(item('a', 'lixo'), AGORA)).toBeNull();
  });
  it('data futura vale 0', () => expect(diasSemComprar(item('a', diasAtras(-3)), AGORA)).toBe(0));
});

describe('agruparCarteira', () => {
  const itens = [item('novo', diasAtras(10)), item('nunca', null), item('velho', diasAtras(120)), item('medio', diasAtras(65)), item('trinta', diasAtras(30))];

  it('filtro 60+ mantém só quem comprou há 60 dias ou mais; quem nunca comprou fica à parte', () => {
    const g = agruparCarteira(itens, 60, 'distancia', AGORA);
    expect(g.compradores.map((i) => i.chave)).toEqual(['velho', 'medio']);
    expect(g.nuncaCompraram.map((i) => i.chave)).toEqual(['nunca']);
  });
  it('limite é inclusivo (30 dias entra no 30+)', () => {
    expect(agruparCarteira(itens, 30, 'distancia', AGORA).compradores.map((i) => i.chave)).toEqual(['velho', 'medio', 'trinta']);
  });
  it('90+ filtra mais', () => expect(agruparCarteira(itens, 90, 'distancia', AGORA).compradores.map((i) => i.chave)).toEqual(['velho']));
  it('ordena por quem comprou há mais tempo, nunca-compraram no fim (grupo próprio)', () => {
    const g = agruparCarteira(itens, 'todos', 'compra_antiga', AGORA);
    expect(g.compradores.map((i) => i.chave)).toEqual(['velho', 'medio', 'trinta', 'novo']);
    expect(g.nuncaCompraram.map((i) => i.chave)).toEqual(['nunca']);
  });
  it('empate mantém a ordem original (distância)', () => {
    const g = agruparCarteira([item('b', diasAtras(50)), item('a', diasAtras(50))], 'todos', 'compra_antiga', AGORA);
    expect(g.compradores.map((i) => i.chave)).toEqual(['b', 'a']);
  });
  it('não altera a lista de entrada', () => {
    const copia = [...itens];
    agruparCarteira(itens, 'todos', 'compra_antiga', AGORA);
    expect(itens).toEqual(copia);
  });
});

describe('contato pela carteira', () => {
  it('sem tarefa vinculada não há onde registrar', () => expect(tarefaDoContato(item('a', null))).toBeNull());
  it('usa a primeira tarefa vinculada', () => expect(tarefaDoContato(item('a', null, [{ id: 7, convertida: false }, { id: 9, convertida: true }]))).toBe(7));

  it('clique repetido dentro de 10 min não conta de novo; depois da janela conta', () => {
    const ultimo = new Map<number, number>();
    const t0 = 1_000_000;
    expect(podeRegistrarContato(ultimo, 7, t0)).toBe(true);
    ultimo.set(7, t0);
    expect(podeRegistrarContato(ultimo, 7, t0 + 60_000)).toBe(false);
    expect(podeRegistrarContato(ultimo, 7, t0 + JANELA_CONTATO_MS - 1)).toBe(false);
    expect(podeRegistrarContato(ultimo, 7, t0 + JANELA_CONTATO_MS)).toBe(true);
  });
  it('a janela é por tarefa', () => {
    const ultimo = new Map([[7, 1_000_000]]);
    expect(podeRegistrarContato(ultimo, 8, 1_000_001)).toBe(true);
  });
});

describe('aplicarConversoes (B10)', () => {
  const lead = (cnpj: string, crm: RadarLead['crm']) => ({ cnpj, crm }) as unknown as RadarLead;
  it('marca como já no CRM o lead convertido, em qualquer página', () => {
    const out = aplicarConversoes([lead('1', { kind: 'novo' }), lead('2', { kind: 'novo' })], { '2': 55 }, 'Ana');
    expect(out[0].crm).toEqual({ kind: 'novo' });
    expect(out[1].crm).toEqual({ kind: 'no_crm', taskId: 55, assignedTo: 'Ana', converted: false });
  });
  it('não sobrescreve quem já estava no CRM e devolve a mesma lista sem conversões', () => {
    const existente = lead('1', { kind: 'no_crm', taskId: 3, assignedTo: 'Bia', converted: true });
    expect(aplicarConversoes([existente], { '1': 9 }, 'Ana')[0]).toBe(existente);
    const lista = [existente];
    expect(aplicarConversoes(lista, {}, 'Ana')).toBe(lista);
  });
});
