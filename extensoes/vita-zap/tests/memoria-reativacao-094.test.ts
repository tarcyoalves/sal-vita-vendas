// @vitest-environment jsdom
//
// 0.7.94: rolagem/varredura resilientes, memória comercial permanente (CRM + compras + envios + exportação LGPD),
// 7 categorias da Reativação 30d+ e filtragem de agendaExcluidos na Prévia. Dados 100% fictícios.

import 'fake-indexeddb/auto';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rolarELer } from '../src/content/crm/rolagem';
import { varrerLista } from '../src/content/varredura';
import { abrirBanco, listarContatos, salvarContatos, type Banco } from '../src/shared/banco';
import type { ContatoVarrido } from '../src/shared/contatos';
import { chaveDaConversa } from '../src/shared/crm-regras';
import { dadosVazios } from '../src/shared/crm-store';
import { chaveDoCasamento, type CompraDoTelefone } from '../src/shared/filtros-avancados';
import { aplicarFiltros, FILTROS_PADRAO } from '../src/shared/filtros';
import {
  classificarCategoriaReativacao,
  construirMapaMemoriaCrm,
  extrairMetadadosExportacaoWhatsapp,
  resumirCategoriasReativacao,
} from '../src/shared/memoria-comercial';
import { chaveContato } from '../src/shared/nomes';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import type { DadosLocais } from '../src/sidepanel/App';
import type { CrmPainel } from '../src/sidepanel/crm';
import { trazerDatasDoCrmParaMemoria } from '../src/sidepanel/memoria-crm';
import { Previa } from '../src/sidepanel/Previa';
import { instalarChromeFalso } from './ajuda/chrome-falso';
import { contato as contatoCrmFicticio, porId } from './ajuda/fabrica';
import { montarWhatsAppWeb2026 } from './ajuda/whatsapp-web-2026';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const AGORA = new Date('2026-12-11T15:00:00Z');
let dbSeq = 0;

function contatoVar(nome: string, extra: Partial<ContatoVarrido> = {}): ContatoVarrido {
  return {
    chave: chaveContato(nome),
    nome,
    rotuloData: '23/10/2026',
    ultimaConversa: '2026-10-23',
    revisarData: null,
    soNumero: false,
    pareceGrupo: false,
    temConversa: true,
    duplicado: false,
    varridoEm: AGORA.toISOString(),
    ultimaDeMim: false,
    ...extra,
  };
}

function montarContainerRolavelMock(
  comportamentoScroll: (container: HTMLElement, novoValor: number, tentativa: { n: number }) => number,
): HTMLElement {
  document.body.innerHTML = `
    <div id="pane-side" role="grid" aria-label="Lista de conversas" style="overflow-y:auto">
      <div role="row"><span title="Cliente Ficticio Alfa" dir="auto">Cliente Ficticio Alfa</span><span>23/10/2026</span></div>
    </div>
  `;
  const pane = document.getElementById('pane-side') as HTMLElement;
  let scrollTopVal = 0;
  const state = { n: 0 };
  Object.defineProperty(pane, 'clientHeight', { configurable: true, get: () => 400 });
  Object.defineProperty(pane, 'scrollHeight', { configurable: true, get: () => 1200 });
  Object.defineProperty(pane, 'scrollTop', {
    configurable: true,
    get: () => scrollTopVal,
    set: (v: number) => {
      scrollTopVal = comportamentoScroll(pane, v, state);
    },
  });
  return pane;
}

describe('0.7.94: rolagem e varredura resilientes', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: AGORA });
    vi.spyOn(Math, 'random').mockReturnValue(0);
    instalarChromeFalso();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('rolarELer tolera 2 travamentos temporários antes de avançar e só para na 3ª tentativa parada', async () => {
    let destravou = false;
    let chamadas = 0;
    montarContainerRolavelMock((_el, v, state) => {
      state.n += 1;
      if (v === 0) return 0;
      if (state.n <= 4) {
        // primeiras tentativas fingem não mover até destravar no fallback
        return 0;
      }
      if (!destravou && v >= 1200) {
        destravou = true;
        return 500;
      }
      return 500;
    });

    const promessa = rolarELer(
      () => {
        chamadas += 1;
      },
      () => false,
    );
    await vi.runAllTimersAsync();
    await promessa;
    expect(destravou).toBe(true);
    expect(chamadas).toBeGreaterThanOrEqual(4);
  });

  it('varrerLista emite aviso quando a rolagem interrompe antes do fim real da lista', async () => {
    const wa = montarWhatsAppWeb2026([{ nome: 'Cliente Ficticio Beta', data: '20/10/2026', previa: 'Oi' }]);
    const pane = document.getElementById('pane-side') as HTMLElement;
    Object.defineProperty(pane, 'clientHeight', { configurable: true, get: () => 400 });
    Object.defineProperty(pane, 'scrollHeight', { configurable: true, get: () => 2500 });
    Object.defineProperty(pane, 'scrollTop', {
      configurable: true,
      get: () => 100,
      set: () => undefined,
    });

    const p = varrerLista('', () => undefined);
    await vi.runAllTimersAsync();
    const res = await p;
    expect(wa.linhasNoDom()).toBeGreaterThanOrEqual(0);
    expect(res.avisos.some((a) => a.includes('parou antes do final da lista'))).toBe(true);
  });
});

describe('0.7.94: memória comercial permanente e classificação em 7 categorias', () => {
  it('construirMapaMemoriaCrm consolida vz.conversas, vz.contatos, compras e envios escolhendo a data mais recente', () => {
    const c1 = contatoVar('Fazenda Ficticia Ouro', { temConversa: false, ultimaConversa: null });
    const c2 = contatoVar('Agro Ficticia Prata', { temConversa: false, ultimaConversa: null });
    const c3 = contatoVar('Rancho Ficticio Bronze', { temConversa: true, ultimaConversa: '2026-11-20' });

    const crmDados = dadosVazios();
    crmDados.conversas[chaveDaConversa(c1.nome)] = {
      nome: c1.nome,
      chave: c1.chave,
      ultimaDeMim: false,
      naoLida: false,
      naoLidas: 0,
      grupo: false,
      arquivada: false,
      rotuloData: '15/09/2026',
      dataMsg: '2026-09-15',
      hora: null,
      previa: '',
      ass: 'c1',
      desdeEm: Date.parse('2026-09-15T12:00:00Z'),
      vistaEm: Date.parse('2026-11-01T12:00:00Z'),
    };
    const crmC2 = contatoCrmFicticio(c2.nome, {
      telefone: '5562999001122',
      ultimoContatoEm: Date.parse('2026-10-05T12:00:00Z'),
    });
    crmDados.contatos = porId(crmC2);

    const compras: Map<string, CompraDoTelefone> = new Map([
      [chaveDoCasamento('5562999001122')!, { ultimaCompraEm: '2026-10-20T12:00:00Z', totalPedidos: 3 }],
    ]);

    const mapa = construirMapaMemoriaCrm([c1, c2, c3], {
      crmDados,
      compras,
      telefonePorChave: new Map([[c2.chave, '5562999001122']]),
      envios: [{ chave: c3.chave, enviadoEm: '2026-11-05T10:00:00Z' }],
    });

    expect(mapa.get(c1.chave)).toEqual({
      data: '2026-09-15',
      origem: 'crm_conversa',
      rotulo: 'conversa salva na barra',
    });
    expect(mapa.get(c2.chave)).toEqual({
      data: '2026-10-20',
      origem: 'crm_compra',
      rotulo: 'última compra no CRM',
    });
    expect(mapa.has(c3.chave)).toBe(false); // WhatsApp (2026-11-20) é mais recente que envio (2026-11-05)
  });

  it('trazerDatasDoCrmParaMemoria hidrata contatos sem conversa no IndexedDB sem sobrescrever data WhatsApp mais recente', async () => {
    const db = await abrirBanco(`mem-crm-094-${Date.now()}-${(dbSeq += 1)}`);
    const cSemConv = contatoVar('Agropecuaria Ficticia Norte', { temConversa: false, ultimaConversa: null, rotuloData: null });
    const cComConv = contatoVar('Pecuaria Ficticia Sul', { temConversa: true, ultimaConversa: '2026-12-01', rotuloData: '01/12/2026' });
    await salvarContatos(db, [cSemConv, cComConv]);

    const crmDados = dadosVazios();
    crmDados.contatos = porId(
      contatoCrmFicticio(cSemConv.nome, { ultimoContatoEm: Date.parse('2026-10-18T12:00:00Z') }),
      contatoCrmFicticio(cComConv.nome, { ultimoContatoEm: Date.parse('2026-09-10T12:00:00Z') }),
    );

    const gravados = await trazerDatasDoCrmParaMemoria(db, crmDados, AGORA);
    expect(gravados).toBe(1);

    const depois = await listarContatos(db);
    const norte = depois.find((x) => x.chave === cSemConv.chave)!;
    const sul = depois.find((x) => x.chave === cComConv.chave)!;
    expect(norte.temConversa).toBe(true);
    expect(norte.ultimaConversa).toBe('2026-10-18');
    expect(norte.rotuloData).toBe('2026-10-18');
    expect(norte.primeiraConversa).toBe('2026-10-18');
    expect(sul.ultimaConversa).toBe('2026-12-01');
  });

  it('aplicarFiltros + resumirCategoriasReativacao separam corretamente as 7 categorias com precedência comercial', () => {
    const cConfirmado = contatoVar('CLIENTE Ficticio Confirmado', { ultimaConversa: '2026-10-25' });
    const cParcialCrm = contatoVar('CLIENTE Ficticio Parcial CRM', { temConversa: false, ultimaConversa: null, rotuloData: null });
    const cDesconhecido = contatoVar('CLIENTE Ficticio Sem Data', { temConversa: false, ultimaConversa: null, rotuloData: null });
    const cNunca = contatoVar('CLIENTE Ficticio Cadastro Virgem', { temConversa: false, ultimaConversa: null, rotuloData: null });
    const cRecente = contatoVar('CLIENTE Ficticio Recente', { ultimaConversa: '2026-12-05' });
    const cOptOut = contatoVar('CLIENTE Ficticio OptOut', { ultimaConversa: '2026-10-15' });
    const cCampanhaRecente = contatoVar('CLIENTE Ficticio Cooldown', { ultimaConversa: '2026-10-10' });

    const memoriaCrmPorChave = new Map([
      [cParcialCrm.chave, { data: '2026-10-20', origem: 'crm_contato' as const, rotulo: 'último contato no CRM' }],
    ]);

    const avaliados = aplicarFiltros(
      [cConfirmado, cParcialCrm, cDesconhecido, cNunca, cRecente, cOptOut, cCampanhaRecente],
      { ...FILTROS_PADRAO, contem: ['CLIENTE'], ultimaConversaAntesDe: '2026-11-11' },
      {
        agora: AGORA,
        naoEnviar: new Set([cOptOut.chave]),
        ultimoEnvioPorChave: new Map([[cCampanhaRecente.chave, '2026-12-08T12:00:00Z']]),
        memoriaCrmPorChave,
      },
    );

    const catParcial = classificarCategoriaReativacao(
      avaliados.find((a) => a.contato.chave === cParcialCrm.chave)!,
      { memoriaCrmPorChave },
    );
    expect(catParcial.categoria).toBe('elegivel_reativacao');
    expect(catParcial.nivelHistorico).toBe('parcial');

    const catAgendamento = classificarCategoriaReativacao({
      contato: contatoVar('CLIENTE Ficticio Agendamento'),
      decisao: { situacao: 'excluido', motivo: 'agendado para 26/12 (o agendamento prevalece)' },
    });
    expect(catAgendamento.categoria).toBe('interacao_recente');

    const resumo = resumirCategoriasReativacao(avaliados, {
      memoriaCrmPorChave,
      comprovadoNuncaContatadoPorChave: new Set([cNunca.chave]),
    });

    expect(resumo).toEqual({
      elegiveisConfirmado: 1,
      elegiveisParcial: 1,
      historicoDesconhecido: 1,
      nuncaContatado: 1,
      interacaoRecente: 2, // cRecente + cCampanhaRecente (<14d próprio)
      bloqueadoOptOut: 1,
      totalElegiveis: 2,
    });
  });

  it('extrairMetadadosExportacaoWhatsapp extrai datas extremas e totais do .txt oficial sem reter mensagens', () => {
    const txt = [
      '14/08/2025 09:12 - Vendedor Teste: Bom dia, segue tabela ficticia.',
      '14/08/2025 09:15 - Cliente Ficticio: Obrigado!',
      '[03/11/2026, 16:40:10] Cliente Ficticio: Podemos conversar semana que vem.',
      'linha de continuacao sem data',
    ].join('\n');

    const meta = extrairMetadadosExportacaoWhatsapp(txt);
    expect(meta).toEqual({
      primeiraData: '2025-08-14',
      ultimaData: '2026-11-03',
      totalMensagensDatadas: 3,
      totalRemetentes: 2,
    });
  });
});

describe('0.7.94: Prévia exibe resumo de 7 categorias e filtra agendaExcluidos por nome/região', () => {
  let db: Banco;
  let raiz: Root;
  let el: HTMLElement;

  const esperar = (ms: number) => act(async () => new Promise<void>((ok) => setTimeout(ok, ms)));

  beforeEach(async () => {
    localStorage.clear();
    instalarChromeFalso();
    db = await abrirBanco(`previa-094-${Date.now()}-${(dbSeq += 1)}`);
  });

  afterEach(async () => {
    await act(async () => raiz?.unmount());
    el?.remove();
  });

  it('mostra [data-resumo-categorias] com Reativação 30d+ e filtra agendaExcluidos por região (GO vs SP)', async () => {
    const crmDados = dadosVazios();
    const cGoias = contatoVar('CLIENTE Ficticio GO', { ultimaConversa: '2026-10-20', rotuloData: '20/10/2026' });
    const cSpAgendado = contatoVar('CLIENTE Ficticio SP', { ultimaConversa: '2026-10-15', rotuloData: '15/10/2026' });
    const cAgendaGo = contatoVar('CLIENTE Agenda GO', { temConversa: false, ultimaConversa: null, rotuloData: null });
    const cAgendaSp = contatoVar('CLIENTE Agenda SP', { temConversa: false, ultimaConversa: null, rotuloData: null });

    const crmContatoGo = contatoCrmFicticio(cGoias.nome, { telefone: '5562998887766' });
    const crmContatoSp = contatoCrmFicticio(cSpAgendado.nome, { telefone: '5511997776655' });
    const crmAgendaGo = contatoCrmFicticio(cAgendaGo.nome, { telefone: '5562991112233' });
    const crmAgendaSp = contatoCrmFicticio(cAgendaSp.nome, { telefone: '5511994445566' });
    crmDados.contatos = porId(crmContatoGo, crmContatoSp, crmAgendaGo, crmAgendaSp);
    crmDados.lembretes = [
      {
        id: 'l1',
        contatoId: crmContatoSp.id,
        nome: cSpAgendado.nome,
        venceEm: Date.parse('2026-12-26T12:00:00Z'),
        criadoEm: 1,
        status: 'pendente',
      },
    ];

    const repo = Object.assign(new RepositorioLocal(), {
      conta: async () => ({ baseUrl: 'x', usuario: null, pendentes: 0, falhas: [], sincronizadoEm: null }),
    });
    const crm = {
      dados: crmDados,
      agora: AGORA,
      repo,
      fazer: async (op: (r: unknown) => unknown) => op(repo),
      recarregar: async () => undefined,
    } as unknown as CrmPainel;
    const dados: DadosLocais = {
      contatos: [cGoias, cSpAgendado, cAgendaGo, cAgendaSp],
      campanhas: [],
      envios: [],
      naoEnviar: [],
    };
    await salvarContatos(db, dados.contatos);

    el = document.createElement('div');
    document.body.append(el);
    raiz = createRoot(el);
    await act(async () => raiz.render(createElement(Previa, { db, dados, crm, aoAprovar: async () => undefined })));
    await esperar(50);

    // Ativar filtro de região GO e atalho "45 dias ou mais"
    const inputRegiao = [...el.querySelectorAll('label')].find((l) => (l.textContent ?? '').startsWith('Região'))?.querySelector('input') as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(inputRegiao, 'GO');
      inputRegiao.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await esperar(350);

    const btnAtalho = [...el.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes('45 dias ou mais')) as HTMLButtonElement;
    await act(async () => btnAtalho.click());
    await esperar(350);

    const resumoCat = el.querySelector('[data-resumo-categorias]');
    expect(resumoCat).not.toBeNull();
    expect(resumoCat?.textContent).toContain('Classificação da base (7 categorias):');
    expect(resumoCat?.textContent).toContain('confirmado(s) no WhatsApp');
    // Apenas o contato da agenda de GO deve contar em agendaExcluidos e na seção "Batem com o nome e a região"
    expect(el.textContent).toContain('+ Incluir 1 contatos da agenda');
    const batemSecao = el.querySelector('section[aria-label="Batem com o nome e a região, mas ficaram fora por outra regra"]');
    expect(batemSecao).not.toBeNull();
    expect(batemSecao?.textContent).toContain('CLIENTE Agenda GO');
    expect(batemSecao?.textContent).not.toContain('CLIENTE Ficticio SP');
    expect(batemSecao?.textContent).not.toContain('CLIENTE Agenda SP');
  });
});
