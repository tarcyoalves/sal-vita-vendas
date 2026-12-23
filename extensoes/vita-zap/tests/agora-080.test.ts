// @vitest-environment jsdom
//
// 0.8.0: nome curto, fila "Agora" (topo da aba Hoje), navegação por áreas e textos de ajuda recolhidos. Dados fictícios.

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Lembrete } from '../src/shared/crm-tipos';
import { montarClientes } from '../src/shared/crm-clientes';
import { montarFilaDoDia } from '../src/shared/fila-do-dia';
import { localDoNome, nomeCurto, partesDoNome } from '../src/shared/nome-exibido';
import type { ItemTriagem } from '../src/shared/triagem';
import { ABAS, AREAS, areaDaAba, type Aba } from '../src/sidepanel/abas';
import { Agora } from '../src/sidepanel/Agora';
import type { CrmPainel } from '../src/sidepanel/crm';
import { Grupo } from '../src/sidepanel/Grupo';
import { Navegacao } from '../src/sidepanel/Navegacao';
import { Nome } from '../src/sidepanel/Nome';
import { instalarChromeFalso } from './ajuda/chrome-falso';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const AGORA = new Date('2026-12-23T12:00:00-03:00');
const H = 3_600_000;
const lemb = (id: string, nome: string, horas: number, extra: Partial<Lembrete> = {}): Lembrete => ({ id, contatoId: id, nome, venceEm: AGORA.getTime() + horas * H, rascunho: '', status: 'pendente', criadoEm: 1, ...extra }) as Lembrete;
const item = (nome: string, grupo: ItemTriagem['grupo'], dias: number | null): ItemTriagem => ({ chave: nome.toLowerCase(), nome, grupo, diasSemConversa: dias, motivo: `há ${dias} dias` }) as ItemTriagem;

let raiz: Root;
let el: HTMLElement;
const botao = (t: string) => [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === t) as HTMLButtonElement;
const clicar = (b: HTMLElement) => act(async () => b.click());
beforeEach(() => {
  instalarChromeFalso();
  el = document.createElement('div');
  document.body.append(el);
  raiz = createRoot(el);
});
afterEach(async () => {
  await act(async () => raiz.unmount());
  el.remove();
});

describe('nome para ler rápido', () => {
  it.each([
    ['CLIENTE Loja Fictícia - 00.000.000/0001-00 - (84) 90000-0000 - a@exemplo.invalid - MOSSORÓ - RN', 'Loja Fictícia', 'MOSSORÓ - RN'],
    ['CLIENTE Mercado Um - Natal RN', 'Mercado Um', 'Natal RN'],
    ['Fulano', 'Fulano', ''],
    ['Clientela Boa', 'Clientela Boa', ''],
    ['CLIENTE', 'CLIENTE', ''],
    ['', '', ''],
  ])('%s', (nome, principal, local) => {
    const p = partesDoNome(nome);
    expect(p.prefixo + p.principal + p.resto).toBe(nome); // nunca perde nada
    expect(p.principal).toBe(principal);
    expect(localDoNome(nome)).toBe(local);
  });
  it('nome curto não leva documento, telefone nem e-mail', () => {
    expect(nomeCurto('CLIENTE Loja Fictícia - 00.000.000/0001-00 - (84) 90000-0000 - a@exemplo.invalid - MOSSORÓ - RN')).toBe('Loja Fictícia, MOSSORÓ - RN');
  });
  it('na tela o texto e o title continuam sendo o nome inteiro', async () => {
    await act(async () => raiz.render(createElement(Nome, { nome: 'CLIENTE Mercado Um - Natal RN' })));
    const b = el.querySelector('.nome') as HTMLElement;
    expect([b.textContent, b.title]).toEqual(['CLIENTE Mercado Um - Natal RN', 'CLIENTE Mercado Um - Natal RN']);
  });
});

describe('fila do dia', () => {
  it('lembrete vencido, depois esperando, depois parada; o mais antigo primeiro; cada cliente uma vez', () => {
    const fila = montarFilaDoDia(
      [lemb('1', 'Ana', -1), lemb('2', 'Bia', -48), lemb('3', 'Futuro', 5), lemb('4', 'Feito', -9, { status: 'concluido' })],
      [item('Caio', 'parada', 9), item('Ana', 'esperando', 2), item('Duda', 'esperando', 1), item('Eva', 'esperando', 6), item('Gil', 'agendado', 3), item('Hugo', 'naoEnviar', 3)],
      AGORA,
    );
    expect(fila.map((i) => `${i.motivo}:${i.nome}`)).toEqual(['lembrete:Bia', 'lembrete:Ana', 'esperando:Eva', 'esperando:Duda', 'parada:Caio']);
  });
  it('nada pendente = fila vazia', () => expect(montarFilaDoDia([], [], AGORA)).toEqual([]));
});

describe('data da última conversa', () => {
  it('sem a conversa à vista, usa a data guardada no contato (a mesma que o Funil mostra)', () => {
    const contato = { id: 'a', nome: 'CLIENTE Um', aliases: ['cliente um'], etiquetas: [], notas: [], fase: 'negociando', criadoEm: 1, atualizadoEm: 1, ultimoContatoEm: AGORA.getTime() - 9 * 24 * H };
    const dados = { contatos: { a: contato }, conversas: {}, etiquetas: [], lembretes: [], config: {} } as unknown as Parameters<typeof montarClientes>[0];
    expect(montarClientes(dados, AGORA)[0]?.ultimaInteracaoTexto).toBe('há 9 dias');
  });
});

describe('bloco Agora', () => {
  function crmFalso(lembretes: Lembrete[]) {
    const repo = { atualizarLembrete: vi.fn(async () => undefined), adiarLembrete: vi.fn(async () => undefined), restaurarLembrete: vi.fn(async () => undefined), listarLembretes: async () => [] };
    const crm = { dados: { lembretes }, agora: AGORA, repo, recarregar: async () => undefined, fazer: async (f: (r: typeof repo) => Promise<unknown>) => (await f(repo), true) };
    return { repo, crm: crm as unknown as CrmPainel };
  }
  const montar = (crm: CrmPainel, ocupado: string | null = null) => act(async () => raiz.render(createElement(Agora, { crm, itens: [], ocupado })));
  const nome = () => el.querySelector('.agora-nome')?.textContent;

  it('mostra um cliente por vez; Pular vai ao próximo e no fim dá para rever', async () => {
    await montar(crmFalso([lemb('1', 'CLIENTE Um - Natal RN', -5), lemb('2', 'CLIENTE Dois', -1)]).crm);
    expect(nome()).toBe('Um');
    expect(el.querySelector('[data-agora-restam]')?.textContent).toBe('mais 1 na fila');
    await clicar(botao('Pular'));
    expect(nome()).toBe('Dois');
    await clicar(botao('Pular'));
    expect(nome()).toBe('Fila em dia');
    await clicar(botao('Rever a fila'));
    expect(nome()).toBe('Um');
  });

  it('Concluir grava e oferece Desfazer', async () => {
    const { crm, repo } = crmFalso([lemb('1', 'Um', -5)]);
    await montar(crm);
    await clicar(botao('Concluir'));
    expect(repo.atualizarLembrete).toHaveBeenCalledWith('1', { status: 'concluido' });
    expect(el.querySelector('.agora-recado')?.textContent).toContain('Concluído: Um');
    await clicar(botao('Desfazer'));
    expect(repo.restaurarLembrete).toHaveBeenCalled();
    expect(nome()).toBe('Um');
  });

  it('lembrete do CRM: a tela diz que ele continua aberto lá', async () => {
    await montar(crmFalso([lemb('crm:7:1', 'Um', -5)]).crm);
    await clicar(botao('Concluir'));
    expect(el.querySelector('.agora-recado')?.textContent).toContain('no CRM continua aberto');
  });

  it('com o WhatsApp em uso, não deixa trocar de conversa', async () => {
    await montar(crmFalso([lemb('1', 'Um', -5)]).crm, 'varredura em andamento');
    expect(botao('Abrir conversa').disabled).toBe(true);
  });
});

describe('navegação por áreas', () => {
  it('as 14 abas estão, cada uma, em exatamente uma área', () => {
    const todas = AREAS.flatMap((a) => [...a.abas]);
    expect([...todas].sort()).toEqual(ABAS.map((a) => a.id).sort());
    expect(new Set(todas).size).toBe(14);
    for (const a of ABAS) expect(AREAS.find((x) => x.id === areaDaAba(a.id))?.abas).toContain(a.id);
  });

  it('voltar a uma área abre a última aba usada nela; o selo mostra os vencidos', async () => {
    const idas: Aba[] = [];
    const montar = (aba: Aba) => act(async () => raiz.render(createElement(Navegacao, { aba, aoIr: (a: Aba) => void idas.push(a), vencidos: 3, alertaAcompanhar: false, rotuloAcompanhar: 'Acompanhar' })));
    await montar('previa');
    await montar('hoje');
    await clicar(el.querySelector('[data-area="campanha"]') as HTMLElement);
    expect(idas).toEqual(['previa']);
    expect(el.querySelector('.area-selo')?.textContent).toBe('3');
  });
});

describe('aba Dados em grupos', () => {
  it('fechado por padrão, com o conteúdo na página; abre sozinho quando pedem', async () => {
    const montar = (abrir: boolean) => act(async () => raiz.render(createElement(Grupo, { id: 'g', titulo: 'Backup', abrir, children: createElement('button', null, 'Dentro') })));
    await montar(false);
    expect((el.querySelector('#g') as HTMLDetailsElement).open).toBe(false);
    expect(botao('Dentro')).toBeTruthy();
    await montar(true);
    expect((el.querySelector('#g') as HTMLDetailsElement).open).toBe(true);
  });
});
