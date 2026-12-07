// @vitest-environment jsdom
//
// 0.7.82 renderizado de verdade (React + IndexedDB falso + chrome falso): a varredura que não perde a memória, "Limpar lista" com aviso, a lista
// "Falei e sumiu do WhatsApp" (abrir pelo telefone, sem telefone, ordem) e os lembretes sugeridos (um clique para criar; nada sozinho). Dados fictícios.
// O WhatsApp é um espião: nenhuma conversa é aberta nem mensagem enviada por estes fluxos.

import 'fake-indexeddb/auto';
import { act, createElement, useCallback, useEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { abrirBanco, lerEstadoRetornos, listarContatos, salvarContatos, type Banco } from '../src/shared/banco';
import type { ContatoVarrido } from '../src/shared/contatos';
import { estadoDeExtras, ESTADO_EXTRAS_VAZIO, paraFiltrosExtras } from '../src/sidepanel/FiltrosAvancados';
import { temExtras } from '../src/shared/filtros-avancados';
import type { PedidoConteudo, RespostaConteudo } from '../src/shared/mensagens';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import { instanteDaData } from '../src/shared/triagem-acoes';
import { guardarSugestaoDeRetorno } from '../src/sidepanel/memoria-crm';
import { useCrm } from '../src/sidepanel/crm';
import { Hoje } from '../src/sidepanel/Hoje';
import { Varredura } from '../src/sidepanel/Varredura';
import { instalarChromeFalso } from './ajuda/chrome-falso';

const espiao = vi.hoisted(() => ({ pedir: vi.fn(), abrir: vi.fn() }));
vi.mock('../src/sidepanel/whatsapp', () => ({ pedir: (p: PedidoConteudo, f?: boolean) => espiao.pedir(p, f) }));
vi.mock('../src/shared/crm-acoes', async (original) => ({ ...(await original<typeof import('../src/shared/crm-acoes')>()), abrirConversaPorTelefone: (...a: unknown[]) => espiao.abrir(...a) }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let raiz: Root;
let el: HTMLElement;
let db: Banco;
let repo: RepositorioLocal;
let n = 0;
const pausa = (ms = 40) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const botao = (texto: string | RegExp, dentro: ParentNode = el): HTMLButtonElement => [...dentro.querySelectorAll('button')].find((b) => (typeof texto === 'string' ? b.textContent?.trim() === texto : texto.test(b.textContent ?? ''))) as HTMLButtonElement;
async function clicar(b: HTMLElement | undefined) {
  expect(b).toBeTruthy();
  await act(async () => (b as HTMLElement).click());
  await pausa();
}
const varrido = (nome: string, extra: Partial<ContatoVarrido> = {}): ContatoVarrido => ({
  chave: nome.toLowerCase(), nome, rotuloData: '10/10/2026', ultimaConversa: '2026-10-10', revisarData: null, soNumero: false, pareceGrupo: false, temConversa: true, ultimaDeMim: true, duplicado: false, varridoEm: new Date().toISOString(), ...extra,
});

beforeEach(async () => {
  try { localStorage.clear(); } catch { /* sem armazenamento */ }
  instalarChromeFalso();
  repo = new RepositorioLocal();
  espiao.pedir.mockReset();
  espiao.abrir.mockReset();
  db = await abrirBanco(`memoria-painel-${Date.now()}-${(n += 1)}`);
  el = document.createElement('div');
  document.body.append(el);
  raiz = createRoot(el);
});
afterEach(async () => {
  await act(async () => raiz.unmount());
  el.remove();
  vi.restoreAllMocks();
});

describe('a varredura não perde a memória (ponta a ponta no painel)', () => {
  const linha = (nome: string, rotuloData: string | null) => ({ nome, rotuloData, posicao: null, pareceGrupo: false, ultimaDeMim: true });
  function TelaVarredura() {
    const [contatos, setContatos] = useState<ContatoVarrido[]>([]);
    const recarregar = useCallback(async () => setContatos(await listarContatos(db)), []);
    useEffect(() => void recarregar(), [recarregar]);
    return createElement(Varredura, { db, dados: { contatos, campanhas: [], envios: [], naoEnviar: [] }, aoMudar: recarregar, aoContinuar: () => undefined });
  }
  async function varrerCom(linhas: ReturnType<typeof linha>[]) {
    espiao.pedir.mockImplementation(async (p: PedidoConteudo): Promise<RespostaConteudo> => (p.tipo === 'varrer' ? { ok: true, linhas, avisos: [] } : { ok: true, avisos: [] }));
    await clicar(botao('Varrer conversas'));
    await pausa(80);
  }

  it('varre com o contato tendo conversa; varre a lista inteira de novo SEM ele: a data fica, ele aparece como "saiu do WhatsApp Web", nada é aberto', async () => {
    await act(async () => raiz.render(createElement(TelaVarredura)));
    await pausa();
    await clicar(botao(/Varrer todas as conversas/));
    await varrerCom([linha('CLIENTE Ana Teste', '10/10/2026'), linha('CLIENTE Bia Teste', 'Ontem')]);
    expect(el.textContent).toMatch(/2.*salvos/);
    expect(el.querySelector('[data-resumo-saiu]')).toBeNull();

    await varrerCom([linha('CLIENTE Bia Teste', 'Hoje')]);
    const ana = (await listarContatos(db)).find((c) => c.chave === 'cliente ana teste');
    expect(ana).toMatchObject({ temConversa: true, ultimaConversa: '2026-10-10', ultimaDeMim: true });
    expect(ana?.saiuDoWhatsappEm).toBeTruthy();
    expect(el.querySelector('[data-resumo-saiu]')?.textContent).toMatch(/1.*saíram do WhatsApp Web \(a data fica guardada\)/);
    expect(espiao.pedir.mock.calls.map((c) => (c[0] as PedidoConteudo).tipo).filter((t) => t !== 'verificar' && t !== 'varrer')).toEqual([]);
  });

  it('busca "CLIENTE" que mostra o contato só em "Contatos": a data guardada fica (nunca vira "sem conversa")', async () => {
    await act(async () => raiz.render(createElement(TelaVarredura)));
    await pausa();
    await clicar(botao(/Varrer todas as conversas/));
    await varrerCom([linha('CLIENTE Ana Teste', '10/10/2026')]);
    await clicar(botao('Buscar apenas "CLIENTE"'));
    await varrerCom([linha('CLIENTE Ana Teste', null)]);
    expect((await listarContatos(db))[0]).toMatchObject({ temConversa: true, ultimaConversa: '2026-10-10' });
  });

  it('"Limpar lista" mantém quem já teve conversa e avisa o que acontece; "Apagar também a memória" pede confirmação que diz o que se perde', async () => {
    await salvarContatos(db, [varrido('CLIENTE Ana Teste'), varrido('CLIENTE Agenda Teste', { temConversa: false, ultimaConversa: null, rotuloData: null })]);
    await act(async () => raiz.render(createElement(TelaVarredura)));
    await pausa();
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(true);
    await clicar(el.querySelector<HTMLElement>('[data-limpar-lista]') as HTMLElement);
    expect(confirmar.mock.calls[0]?.[0]).toMatch(/FICAM guardados.*memória de com quem você já falou/);
    expect((await listarContatos(db)).map((c) => c.nome)).toEqual(['CLIENTE Ana Teste']);
    // quem recusa a segunda confirmação não perde nada
    confirmar.mockReturnValueOnce(false);
    await clicar(el.querySelector<HTMLElement>('[data-apagar-memoria]') as HTMLElement);
    expect(confirmar.mock.calls[1]?.[0]).toMatch(/Apagar TUDO.*perder a data.*não há como recuperar.*não pode ser desfeita/);
    expect(await listarContatos(db)).toHaveLength(1);
    await clicar(el.querySelector<HTMLElement>('[data-apagar-memoria]') as HTMLElement);
    expect(await listarContatos(db)).toHaveLength(0);
  });
});

describe('lista "Falei e sumiu do WhatsApp" na aba Hoje', () => {
  function TelaHoje() {
    const crm = useCrm(repo as never);
    return createElement(Hoje, { db, ativa: true, logadoNoCrm: true, ir: vi.fn(), crm });
  }
  const sumiu = (nome: string, ultima: string, extra: Partial<ContatoVarrido> = {}) => varrido(nome, { ultimaConversa: ultima, saiuDoWhatsappEm: '2026-12-01T15:00:00.000Z', ...extra });

  beforeEach(async () => {
    await repo.registrarContato({ nome: 'CLIENTE Ana Teste', telefone: '5584999990000' });
    await salvarContatos(db, [sumiu('CLIENTE Ana Teste', '2026-10-10'), sumiu('CLIENTE Bia Teste', '2026-09-15'), varrido('CLIENTE Caio Teste', { ultimaConversa: '2026-12-05' })]);
    await act(async () => raiz.render(createElement(TelaHoje)));
    await pausa(120);
  });

  it('mostra quantos saíram; ao abrir, nome, data do último contato, dias, e se tem telefone; quem está visível não entra', async () => {
    const cartao = el.querySelector<HTMLElement>('[data-sumiu-whatsapp]') as HTMLElement;
    expect(cartao.querySelector('.hoje-numero')?.textContent).toBe('2');
    expect(cartao.textContent).toMatch(/1 está sem telefone guardado/);
    await clicar(botao('Ver', cartao));
    const linhas = [...cartao.querySelectorAll<HTMLElement>('[data-sumiu-item]')];
    expect(linhas.map((l) => l.querySelector('b')?.textContent)).toEqual(['CLIENTE Bia Teste', 'CLIENTE Ana Teste']); // mais antigo primeiro
    const ana = linhas[1] as HTMLElement;
    expect(ana.querySelector('[data-sumiu-data]')?.textContent).toMatch(/Último contato: 10\/10\/2026 \(\d+ dias\)/);
    expect(ana.textContent).toContain('Telefone guardado');
    expect(el.textContent).not.toContain('Caio');
  });

  it('com telefone: o botão abre a conversa pelo telefone (o mesmo caminho do Acompanhar) e diz o que fez; sem telefone: explica e o botão fica desligado', async () => {
    espiao.abrir.mockResolvedValue({ via: 'busca' });
    await clicar(botao('Ver', el.querySelector<HTMLElement>('[data-sumiu-whatsapp]') as HTMLElement));
    const [bia, ana] = [...el.querySelectorAll<HTMLElement>('[data-sumiu-item]')] as [HTMLElement, HTMLElement];
    expect(bia.querySelector('[data-sumiu-sem-telefone]')?.textContent).toMatch(/Não dá para abrir esta conversa: o telefone ainda não foi guardado/);
    expect(botao(/Abrir conversa/, bia).disabled).toBe(true);
    await clicar(botao(/Abrir conversa/, ana));
    expect(espiao.abrir).toHaveBeenCalledTimes(1);
    expect(espiao.abrir).toHaveBeenCalledWith('5584999990000', 'CLIENTE Ana Teste');
    expect(el.querySelector('[data-sumiu-whatsapp] [role="status"]')?.textContent).toMatch(/aberta pela busca do WhatsApp Web.*Nada é enviado/);
    expect(espiao.pedir).not.toHaveBeenCalled(); // nenhuma leitura nem envio: só abrir
  });

  it('ordem: do mais recente e por nome', async () => {
    await clicar(botao('Ver', el.querySelector<HTMLElement>('[data-sumiu-whatsapp]') as HTMLElement));
    const sel = el.querySelector<HTMLSelectElement>('select[aria-label="Ordem da lista"]') as HTMLSelectElement;
    await act(async () => {
      sel.value = 'recente';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect([...el.querySelectorAll('[data-sumiu-item] b')].map((b) => b.textContent)).toEqual(['CLIENTE Ana Teste', 'CLIENTE Bia Teste']);
  });
});

describe('lembretes sugeridos (Triagem, aba Hoje)', () => {
  function TelaHoje() {
    const crm = useCrm(repo as never);
    return createElement(Hoje, { db, ativa: true, logadoNoCrm: true, ir: vi.fn(), crm });
  }
  // A data é calculada em relação a hoje: o cliente pediu "daqui 60 dias".
  async function sugerir(nome = 'CLIENTE Ana Teste') {
    await guardarSugestaoDeRetorno(db, nome, [{ de: 'cliente', texto: 'Estou sem estoque. Me procura daqui 60 dias', quando: null }], new Date());
  }

  it('aparece como sugestão; NADA é criado sozinho; um clique cria o lembrete às 9h da data e a sugestão some', async () => {
    await sugerir();
    await act(async () => raiz.render(createElement(TelaHoje)));
    await pausa(120);
    const cartao = el.querySelector<HTMLElement>('[data-retornos-sugeridos]') as HTMLElement;
    expect(cartao.textContent).toMatch(/CLIENTE Ana Teste/);
    expect(cartao.textContent).toMatch(/Me procura daqui 60 dias/);
    expect(cartao.textContent).toMatch(/Nada é criado nem enviado sozinho/);
    expect(await repo.listarLembretes()).toEqual([]);
    const data = (cartao.querySelector('input[type="date"]') as HTMLInputElement).value;
    await clicar(botao('Criar lembrete', cartao));
    const lembretes = await repo.listarLembretes();
    expect(lembretes).toHaveLength(1);
    expect(lembretes[0]).toMatchObject({ nome: 'CLIENTE Ana Teste', status: 'pendente', venceEm: instanteDaData(data) });
    expect(el.querySelector('[data-retornos-sugeridos]')).toBeNull();
    expect(el.querySelector('[data-retornos-aviso]')?.textContent).toMatch(/Lembrete criado para \d\d\/\d\d\/\d{4}: CLIENTE Ana Teste/);
    expect((await lerEstadoRetornos(db)).porChave['cliente ana teste']?.estado).toBe('criada');
    expect(espiao.pedir).not.toHaveBeenCalled();
  });

  it('o usuário pode trocar a data antes de confirmar; data no passado é recusada; Descartar não cria nada e não volta', async () => {
    await sugerir();
    await act(async () => raiz.render(createElement(TelaHoje)));
    await pausa(120);
    const entrada = el.querySelector('[data-retornos-sugeridos] input[type="date"]') as HTMLInputElement;
    const trocar = async (v: string) =>
      act(async () => {
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set as (v: string) => void;
        set.call(entrada, v);
        entrada.dispatchEvent(new Event('input', { bubbles: true }));
      });
    await trocar('2020-01-01');
    await clicar(botao('Criar lembrete'));
    expect(el.querySelector('[data-retornos-sugeridos] [role="alert"]')?.textContent).toMatch(/a partir de amanhã/);
    expect(await repo.listarLembretes()).toEqual([]);
    await clicar(botao('Descartar'));
    expect(await repo.listarLembretes()).toEqual([]);
    expect(el.querySelector('[data-retornos-sugeridos]')).toBeNull();
    await sugerir(); // a mesma data já descartada não volta
    expect(Object.values((await lerEstadoRetornos(db)).porChave).filter((s) => s.estado === 'aberta')).toHaveLength(0);
  });

  it('contato que já tem lembrete em aberto não recebe sugestão na tela', async () => {
    await repo.criarLembrete({ ref: { nome: 'CLIENTE Ana Teste' }, venceEm: Date.now() + 3 * 86_400_000 }, new Date());
    await sugerir();
    await act(async () => raiz.render(createElement(TelaHoje)));
    await pausa(120);
    expect(el.querySelector('[data-retornos-sugeridos]')).toBeNull();
  });
});

describe('filtro novo na Prévia: Mais filtros', () => {
  it('"Conversa que saiu do WhatsApp Web" vira filtro, combina com a faixa de dias e volta igual de uma rotina salva', () => {
    const e = { ...ESTADO_EXTRAS_VAZIO, saiu: 'so' as const, diasDe: '45', diasAte: '90' };
    const f = paraFiltrosExtras(e, { comLogin: false, temTags: false, campanhaReal: null });
    expect(f).toEqual({ saiuDoWhatsapp: 'so', diasSemConversaDe: 45, diasSemConversaAte: 90 });
    expect(temExtras(f)).toBe(true);
    expect(estadoDeExtras(f)).toMatchObject({ saiu: 'so', diasDe: '45', diasAte: '90' });
    expect(paraFiltrosExtras(ESTADO_EXTRAS_VAZIO, { comLogin: false, temTags: false, campanhaReal: null })).toEqual({});
    expect(estadoDeExtras({ saiuDoWhatsapp: 'lixo' }).saiu).toBe('');
  });
});
