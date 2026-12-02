// @vitest-environment jsdom
//
// 0.7.76: o filtro de tags da Prévia usa o catálogo UNIFICADO (locais + CRM), e as etiquetas do CRM aparecem nos cartões do Funil
// (e nas linhas da Triagem, ver sinais-extras-076). Dados fictícios.

import 'fake-indexeddb/auto';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { abrirBanco } from '../src/shared/banco';
import type { ContatoVarrido } from '../src/shared/contatos';
import { dadosVazios } from '../src/shared/crm-store';
import { montarFunil } from '../src/shared/funil';
import { chaveContato } from '../src/shared/nomes';
import type { DadosLocais } from '../src/sidepanel/App';
import type { CrmPainel } from '../src/sidepanel/crm';
import { Previa } from '../src/sidepanel/Previa';
import { instalarChromeFalso } from './ajuda/chrome-falso';
import { contato, porId } from './ajuda/fabrica';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const c = (nome: string, p: Partial<ContatoVarrido> = {}): ContatoVarrido => ({ chave: chaveContato(nome), nome, rotuloData: '10/11/2026', ultimaConversa: '2026-11-10', revisarData: null, soNumero: false, pareceGrupo: false, temConversa: true, ultimaDeMim: true, duplicado: false, varridoEm: '2026-12-01T12:00:00.000Z', ...p });
let raiz: Root;
let el: HTMLElement;
afterEach(async () => {
  await act(async () => raiz?.unmount());
  el?.remove();
});

describe('Prévia: um catálogo só (locais + CRM)', () => {
  it('a local que espelha uma do CRM (renomeada lá) aparece UMA vez, com o nome do CRM; as do CRM sem contato também aparecem; o CRM em dia é sincronizado', async () => {
    instalarChromeFalso();
    const db = await abrirBanco(`previa-etq-${Date.now()}`);
    const d = dadosVazios();
    d.etiquetas = [{ id: 'l1', nome: 'Quente antigo', cor: '#111111', crmId: 3 }, { id: 'l2', nome: 'Atacado', cor: '#0288d1' }];
    d.contatos = porId(contato('Ana Cliente', { etiquetas: ['l1'] }));
    const sincronizar = vi.fn(async () => true);
    const crm = {
      dados: d,
      agora: new Date(),
      repo: { catalogoTags: async () => ({ ok: true as const, tags: [{ id: 3, name: 'Quente', color: '#ef4444' }, { id: 4, name: 'Reativar', color: '#ea580c' }] }) },
      fazer: async (op: (r: unknown) => Promise<unknown>) => op({ sincronizarEtiquetasCrm: sincronizar }),
      recarregar: async () => undefined,
    } as unknown as CrmPainel;
    const dados: DadosLocais = { contatos: [c('Ana Cliente')], campanhas: [], envios: [], naoEnviar: [] };
    el = document.createElement('div');
    document.body.append(el);
    raiz = createRoot(el);
    await act(async () => {
      raiz.render(createElement(Previa, { db, dados, crm, aoAprovar: async () => undefined }));
    });
    await act(async () => new Promise<void>((ok) => setTimeout(ok, 30)));
    const botoes = [...el.querySelectorAll('button')].map((b) => (b.textContent ?? '').trim());
    for (const nome of ['Quente', 'Reativar', 'Atacado']) expect(botoes.some((t) => t.startsWith(nome)), nome).toBe(true);
    expect(botoes.filter((t) => t.startsWith('Quente'))).toHaveLength(1);
    expect(botoes.some((t) => t.startsWith('Quente antigo'))).toBe(false);
    expect(sincronizar).toHaveBeenCalledTimes(1);
  });
});

describe('Funil: o cartão leva as etiquetas do contato (as do CRM entram como locais com crmId)', () => {
  it('até 2 etiquetas, com a cor, e o contador do resto', () => {
    const d = dadosVazios();
    d.etiquetas = [{ id: 'a', nome: 'Quente', cor: '#ef4444', crmId: 3 }, { id: 'b', nome: 'Atacado', cor: '#0288d1' }, { id: 'c', nome: 'Reativar', cor: '#ea580c', crmId: 4 }];
    d.contatos = porId(contato('Ana', { fase: 'negociando', etiquetas: ['a', 'b', 'c'] }));
    const cartao = montarFunil({ dados: d, naoEnviar: [] }, new Date('2026-12-02T15:00:00Z')).negociando[0];
    expect(cartao.etiquetas.map((e) => [e.nome, e.cor])).toEqual([['Quente', '#ef4444'], ['Atacado', '#0288d1']]);
    expect(cartao.maisEtiquetas).toBe(1);
  });
});
