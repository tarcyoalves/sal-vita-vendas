// @vitest-environment jsdom
//
// 0.7.81: autoteste no WhatsApp real (só leitura) e retrato anônimo da estrutura, contra o WhatsApp falso FIEL (tests/ajuda/whatsapp-real-081.ts).
// Prova: abre as conversas pelo caminho estrito e volta à anterior (um grupo), confere cabeçalho/telefone/rodapé, falha com motivo quando a conversa não abre,
// NÃO digita nem envia, o relatório não leva nomes nem telefones, a trava impede rodar junto com envio, e o retrato não vaza texto nem dígitos reais.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { autotesteWhatsApp } from '../src/content/autoteste';
import { TEMPOS_DADOS } from '../src/content/crm/dados-do-contato';
import { gerarRetrato } from '../src/content/retrato';
import { conferirAbas, relatorioAnonimo, sugerirAlvos } from '../src/shared/autoteste';
import { CONFIG_PADRAO } from '../src/shared/crm-store';
import type { DadosCrm } from '../src/shared/crm-tipos';
import { gerarRetratoParaSuporte, passoCrm, rodarAutoteste, type DepsAutoteste } from '../src/sidepanel/autoteste-motor';
import { liberar, tentarTravar } from '../src/sidepanel/trava-whatsapp';
import { instalarChromeFalso } from './ajuda/chrome-falso';
import { contato, porId } from './ajuda/fabrica';
import { montarWhatsAppReal, type ContatoReal } from './ajuda/whatsapp-real-081';

const EUZER = 'Euzer Cliente Ibia Mg';
const SECRETO_MSG = 'preciso de 30 sacos de sal grosso amanha';
const CONTATOS: ContatoReal[] = [
  { nome: 'Game Américas', telefone: '5511900000001', grupo: true, previa: 'Zé: bora?' },
  { nome: EUZER, telefone: '5531988880001', previa: SECRETO_MSG, minha: true, icones: ['ic-keyboard-voice-filled'] },
  { nome: 'Beto Cliente Lagoa Mg', telefone: '5531988880002', previa: 'ok' },
  { nome: 'Carla Só Busca', telefone: '5531988880003', conversa: false },
];

beforeEach(() => {
  instalarChromeFalso();
  TEMPOS_DADOS.abrir = 100;
  TEMPOS_DADOS.ler = 100;
});
afterEach(() => vi.unstubAllGlobals());

describe('autoteste no WhatsApp (content script)', () => {
  it('abre as conversas marcadas pelo caminho estrito, confere cabeçalho e telefone e volta à conversa anterior (um grupo)', async () => {
    const wa = montarWhatsAppReal(CONTATOS, 'Game Américas');
    const r = await autotesteWhatsApp([{ nome: EUZER, telefone: '5531988880001' }, { nome: 'Beto Cliente Lagoa Mg' }, { nome: 'Carla Só Busca' }]);
    const por = (id: number) => r.passos.find((p) => p.id === id)!;
    expect(por(1).ok).toBe(true);
    expect(por(2).ok).toBe(true);
    expect(por(2).motivo).not.toMatch(/ic-/);
    expect(por(3).ok).toBe(true);
    expect(por(3).motivo).toContain('Voltei à conversa "Game Américas"');
    // 0.7.83: o telefone veio do id das mensagens; o painel Dados do contato não existe neste WhatsApp falso: aviso claro, sem número.
    expect(por(4).ok).toBe('aviso');
    expect(por(4).motivo).toContain('telefone lido do id das mensagens');
    expect(por(4).motivo).toContain('painel Dados do contato');
    expect(por(4).motivo).toContain('NÃO leu o número');
    expect(por(4).motivo).not.toMatch(/\d{8,}/);
    expect(por(5).ok).toBe(true);
    expect(wa.aberta()).toBe('Game Américas');
    expect(wa.busca()).toBe('');
    expect(wa.eventos.filter((e) => e.startsWith('abriu:')).slice(0, 3)).toEqual([`abriu:${EUZER}`, 'abriu:Beto Cliente Lagoa Mg', 'abriu:Carla Só Busca']);
    // Só leitura: nada foi escrito na caixa de mensagem.
    expect(document.querySelector('#main [contenteditable]')?.textContent ?? '').toBe('');
  }, 40000);

  it('conversa que não abre: FALHOU com o motivo e a conversa que ficou aberta (nada de sucesso falso)', async () => {
    montarWhatsAppReal(CONTATOS, 'Game Américas');
    const r = await autotesteWhatsApp([{ nome: 'Fulano Que Não Existe' }]);
    const p3 = r.passos.find((p) => p.id === 3)!;
    expect(p3.ok).toBe(false);
    expect(p3.motivo).toContain('NÃO abriu');
    expect(p3.motivo).toContain('Game Américas');
  }, 20000);

  it('lista que não existe: passo 1 FALHOU com o que faltou', async () => {
    document.body.innerHTML = '<div id="app"></div>';
    const r = await autotesteWhatsApp([]);
    expect(r.passos[0]).toMatchObject({ id: 1, ok: false });
    expect(r.passos[0].motivo).toContain('lista de conversas');
  });
});

const dados = (): DadosCrm => ({
  conversas: { [EUZER.toLowerCase()]: { chave: EUZER.toLowerCase(), nome: EUZER, ultimaDeMim: false, naoLida: false, naoLidas: 0, grupo: false, arquivada: false, rotuloData: 'Ontem', dataMsg: '2026-10-20', hora: null, previa: 'x', ass: 'a', desdeEm: 1, vistaEm: 1 } },
  contatos: porId(contato(EUZER, { telefone: '5531988880001', fase: 'negociando', etiquetas: ['e1'] }), contato('Carla Só Busca', { telefone: '5531988880003' })),
  etiquetas: [{ id: 'e1', nome: 'Quente', cor: '#f00' }],
  lembretes: {},
  config: { ...CONFIG_PADRAO },
} as unknown as DadosCrm);

const repoFalso = (): DepsAutoteste['repo'] => ({
  conta: async () => ({ baseUrl: '', usuario: { id: 1, name: 'Dona', email: 'd@x.com' }, pendentes: 0 }) as never,
  catalogoTags: async () => ({ ok: true, tags: [{ id: 1, name: 'Quente', color: '#f00' }] }),
  carteiraDisponivel: async () => true,
  carteiraListar: async () => ({ ok: true, pagina: {} }) as never,
  backupCrmListar: async () => ({ ok: true, valor: [] }) as never,
});

describe('autoteste: motor do painel', () => {
  it('sugere um da Negociando/etiqueta e um achado só pela busca; confere abas; relatório sem nomes nem telefones', async () => {
    const d = dados();
    const s = sugerirAlvos(d);
    expect(s.sugeridos.map((x) => x.motivo)).toEqual(['da aba Negociando', 'achado só pela busca']);
    expect(conferirAbas(d, new Date('2026-10-21T15:00:00Z')).ok).toBe(true);

    montarWhatsAppReal(CONTATOS, 'Game Américas');
    const pedir: DepsAutoteste['pedir'] = async (p) => {
      if (p.tipo !== 'autoteste') throw new Error('pedido inesperado');
      const r = await autotesteWhatsApp(p.alvos);
      return { ok: true, passos: r.passos, nomesCitados: r.nomesCitados };
    };
    const r = await rodarAutoteste({ pedir, repo: repoFalso(), dados: d, agora: new Date(), versao: '0.7.81' }, s.todos.filter((t) => t.nome === EUZER));
    expect(r.passos.map((p) => p.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(r.passos.find((p) => p.id === 7)).toMatchObject({ ok: true });
    expect(r.relatorio).toContain('Contato 1');
    for (const proibido of [EUZER, 'Beto Cliente', 'Game Américas', '5531988880001', '31988880001', SECRETO_MSG]) expect(r.relatorio).not.toContain(proibido);
    expect(r.relatorio).not.toMatch(/\d{6,}/);
  }, 40000);

  it('a trava do WhatsApp impede rodar junto com envio/conferência/triagem (nada é pedido à página)', async () => {
    expect(tentarTravar('campanha')).toBe(true);
    try {
      const pedir = vi.fn();
      const r = await rodarAutoteste({ pedir, repo: null, dados: null, agora: new Date(), versao: '0.7.81' }, []);
      expect(pedir).not.toHaveBeenCalled();
      expect(r.passos[0]).toMatchObject({ ok: false });
      expect(r.passos[0].motivo).toContain('campanha');
      expect((await gerarRetratoParaSuporte({ pedir, agora: new Date() })).ok).toBe(false);
    } finally {
      liberar('campanha');
    }
  });

  it('CRM sem login: AVISO (não falha); com a carteira recusando: FALHOU com o motivo', async () => {
    expect((await passoCrm({ ...repoFalso()!, conta: async () => ({ baseUrl: '', usuario: null, pendentes: 0 }) as never })).ok).toBe('aviso');
    const p = await passoCrm({ ...repoFalso()!, carteiraListar: async () => ({ ok: false, motivo: 'sem permissão', tipo: 'http' }) as never });
    expect(p.ok).toBe(false);
    expect(p.motivo).toContain('sem permissão');
  });
});

describe('retrato anônimo da estrutura', () => {
  function textoDe(o: unknown): string {
    return JSON.stringify(o);
  }
  it('nenhum nome, telefone, mensagem nem dígito real vaza (só estrutura)', async () => {
    montarWhatsAppReal(CONTATOS, 'Game Américas');
    // conversa individual aberta com mensagens, e a busca em uso
    document.querySelector<HTMLElement>('[data-nome="Euzer Cliente Ibia Mg"] .interno')!.click();
    document.querySelector('#main footer')!.insertAdjacentHTML('beforeend', `<div aria-label="Conversa com ${EUZER}" title="${EUZER}"><img src="blob:segredo.png" alt="${EUZER}"></div>`);
    const retrato = gerarRetrato('0.7.81', new Date('2026-12-03T10:00:00Z'));
    const t = textoDe(retrato);
    for (const proibido of [EUZER, 'Euzer', 'Beto', 'Game Américas', 'Zé', 'Carla', '5531988880001', '5531988880002', '5511900000001', '31988880001', SECRETO_MSG, 'sal grosso', 'blob:', 'segredo', 'oi!!']) expect(t).not.toContain(proibido);
    const semMarcas = t.replace(/\[txt:\d+\]/g, '').replace(/"nos":\d+/g, '').replace(/"retratoDeEstrutura":\d+/g, '').replace(/0\.7\.81|2026-12-03/g, '');
    expect(semMarcas.match(/[1-9]\d{2,}/g) ?? []).toEqual([]);
    // mas a estrutura que o suporte precisa está lá
    expect(t).toContain('"role":"listitem"');
    expect(t).toContain('data-icon');
    expect(t).toContain('"[txt:');
    expect(t).toContain('x');
    expect((retrato.lista as unknown[]).length).toBeGreaterThan(0);
    expect(retrato.cabecalho).not.toBeNull();
    expect(retrato.rodape).not.toBeNull();
    expect((retrato.mensagens as unknown[]).length).toBeGreaterThan(0);
  });

  it('com a busca em uso, o retrato traz os resultados (e a seção "Contatos") sem nomes', async () => {
    montarWhatsAppReal(CONTATOS, 'Game Américas');
    const busca = document.querySelector('input')!;
    busca.value = 'Carla';
    busca.dispatchEvent(new Event('input', { bubbles: true }));
    const r = gerarRetrato('0.7.81');
    expect((r.busca as { emUso: boolean; resultados: unknown[] }).emUso).toBe(true);
    expect((r.busca as { resultados: unknown[] }).resultados.length).toBeGreaterThan(0);
    expect(textoDe(r)).not.toContain('Carla');
  });

  it('o botão grava o JSON pelo adaptador de downloads e respeita erro do WhatsApp', async () => {
    montarWhatsAppReal(CONTATOS, 'Game Américas');
    const baixar = vi.fn(async () => undefined);
    const pedir: DepsAutoteste['pedir'] = async () => ({ ok: true, retrato: gerarRetrato('0.7.81') });
    const r = await gerarRetratoParaSuporte({ pedir, agora: new Date('2026-12-03T10:05:00Z') }, baixar);
    expect(r).toEqual({ ok: true, arquivo: 'vita-zap-retrato-2026-12-03-10-05.json' });
    expect(baixar).toHaveBeenCalledTimes(1);
    const [nome, json] = baixar.mock.calls[0] as unknown as [string, string];
    expect(nome).toMatch(/^vita-zap-retrato-/);
    expect(json).not.toContain('Game Américas');
    expect((await gerarRetratoParaSuporte({ pedir: async () => ({ ok: false, codigo: 'nao_pronto', erro: 'Abra o WhatsApp Web' }), agora: new Date() }, baixar))).toEqual({ ok: false, erro: 'Abra o WhatsApp Web' });
  });

  it('relatorioAnonimo troca nomes e números', () => {
    const t = relatorioAnonimo([{ id: 3, titulo: 'x', ok: false, motivo: 'Ana Souza não abriu; tel +55 (84) 99999-0000' }], ['Ana Souza'], '0.7.81');
    expect(t).toContain('Contato 1');
    expect(t).not.toContain('Ana Souza');
    expect(t).not.toMatch(/9999/);
  });
});

describe('autoteste e retrato são só leitura (arquitetura)', () => {
  it('nem o autoteste nem o retrato escrevem na página, colam, clicam ou usam o armazenamento', async () => {
    const { readFileSync } = await import('node:fs');
    for (const f of ['src/content/autoteste.ts', 'src/content/retrato.ts', 'src/shared/autoteste.ts']) {
      const c = readFileSync(f, 'utf8').replace(/\/\/.*$/gm, '');
      expect(c, f).not.toMatch(/escreverNoCampo|colarComClipboard|colarArquivo|execCommand|\.click\(|dispatchEvent|chrome\.storage|\.value\s*=|insertText/);
    }
  });
});
