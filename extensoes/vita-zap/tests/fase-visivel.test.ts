// @vitest-environment jsdom
//
// 0.7.70: a fase do funil aparece em todo lugar (HTML SINTÉTICO do WhatsApp; dados fictícios): selo na linha da
// lista, selo no cabeçalho da conversa, abas do funil com contador e visibilidade padrão, e o painel Cliente com
// "Fase: ..." e aviso ao salvar. Contato sem telefone mantém a fase.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { iniciarCrm, type ControladorCrm } from '../src/content/crm';
import { limparAvisos } from '../src/content/crm/ui';
import type { Contato } from '../src/shared/crm-tipos';
import { instalarChromeFalso, type ChromeFalso } from './ajuda/chrome-falso';
import { contato, gravadoPorNome, porId } from './ajuda/fabrica';
import { montarWhatsApp, nomesNaTela, nomesVisiveis, type LinhaFalsa } from './ajuda/whatsapp-falso';

const AGORA = new Date('2026-10-21T15:00:00Z');
const LINHAS: LinhaFalsa[] = [
  { nome: 'Ana Souza', data: '11:40', previa: 'Quanto fica o saco?' },
  { nome: 'Bruno Lima', data: '10:20', previa: 'Bom dia' },
  { nome: 'Carla Dias', data: 'Ontem', previa: 'Segue o pedido', minha: true },
];

let ctrl: ControladorCrm | null = null;
let chrome: ChromeFalso;

const sombra = (id: string): ShadowRoot => {
  const host = document.getElementById(id);
  if (!host?.shadowRoot) throw new Error(`host ${id} não encontrado`);
  return host.shadowRoot;
};
const popover = () => sombra('vita-zap-overlay');
const topo = () => sombra('vita-zap-topo');
const linha = (nome: string): HTMLElement => document.querySelector(`#lista [data-nome="${nome}"]`) as HTMLElement;
const hostDaLinha = (nome: string): Element | null => linha(nome).querySelector('[data-vita-zap-linha]');
/** Selo de fase dentro da linha da conversa (ou null). */
const seloDaLinha = (nome: string): HTMLElement | null => hostDaLinha(nome)?.shadowRoot?.querySelector<HTMLElement>('.fase-linha') ?? null;
const seloDoCabecalho = (): HTMLButtonElement | null => document.getElementById('vita-zap-cabecalho')?.shadowRoot?.querySelector<HTMLButtonElement>('.fasebtn') ?? null;
const rotulos = (): string[] => [...topo().querySelectorAll('.taba')].map((b) => [...b.childNodes].find((n) => n.nodeType === 3)?.textContent ?? '');
const aba = (rotulo: string): HTMLButtonElement => {
  const b = [...topo().querySelectorAll<HTMLButtonElement>('.taba')].find((x) => [...x.childNodes].some((n) => n.nodeType === 3 && n.textContent === rotulo));
  if (!b) throw new Error(`aba "${rotulo}" não encontrada`);
  return b;
};
const contagem = (rotulo: string): number => Number(aba(rotulo).querySelector('.n')?.textContent);
const chipFase = (rotulo: string): HTMLButtonElement => {
  const b = [...popover().querySelectorAll<HTMLButtonElement>('button')].find((x) => x.textContent?.trim().replace(/^✓\s*/, '') === rotulo);
  if (!b) throw new Error(`chip "${rotulo}" não encontrado`);
  return b;
};
const abrirPainelCliente = () => (sombra('vita-zap-cabecalho').querySelector('[title^="Cliente"]') as HTMLButtonElement).click();
const ana = () => gravadoPorNome(chrome, 'Ana Souza');

async function iniciar(): Promise<ControladorCrm> {
  ctrl = await iniciarCrm({ agora: () => AGORA, periodicoMs: 0 });
  return ctrl;
}

function montar(inicial: Record<string, unknown> = {}, aberta: string | null = 'Ana Souza'): void {
  chrome = instalarChromeFalso(inicial);
  montarWhatsApp(LINHAS, aberta);
}

const SEM_BARRA = { 'vz.config': { barraSuperior: false } };
const comFase = (...cs: Contato[]) => ({ 'vz.contatos': porId(...cs) });

beforeEach(() => {
  limparAvisos();
});
afterEach(async () => {
  await new Promise((r) => setTimeout(r, 40)); // deixa as gravações pendentes terminarem
  ctrl?.parar();
  ctrl = null;
});

describe('definirFase pelo painel: grava, carimba faseDesde e mantém o contato sem telefone', () => {
  it('grava a fase e o instante de entrada; trocar recarimba; tirar apaga os dois', async () => {
    montar(SEM_BARRA);
    await iniciar();
    abrirPainelCliente();
    chipFase('Negociando').click();
    await vi.waitFor(() => expect(ana()?.fase).toBe('negociando'));
    const desde = ana()?.faseDesde;
    expect(desde).toBeTruthy();
    expect(Number.isNaN(Date.parse(desde as string))).toBe(false);
    chipFase('Fechado').click();
    await vi.waitFor(() => expect(ana()?.fase).toBe('fechado'));
    chipFase('Fechado').click();
    await vi.waitFor(() => expect(ana()?.fase).toBeUndefined());
    expect(ana()?.faseDesde).toBeUndefined();
  });

  it('depois de reiniciar o CRM da página a fase continua valendo (selo e cabeçalho voltam)', async () => {
    montar(SEM_BARRA);
    await iniciar();
    abrirPainelCliente();
    chipFase('Negociando').click();
    await vi.waitFor(() => expect(seloDaLinha('Ana Souza')?.textContent).toBe('Negociando'));
    await new Promise((r) => setTimeout(r, 40));
    ctrl?.parar();
    montarWhatsApp(LINHAS, 'Ana Souza');
    await iniciar();
    ctrl?.ciclo();
    expect(seloDaLinha('Ana Souza')?.textContent).toBe('Negociando');
    expect(seloDoCabecalho()?.textContent).toBe('Negociando');
  });
});

describe('selo da fase na linha da lista', () => {
  it('aparece ao marcar, atualiza ao trocar e some ao tirar', async () => {
    montar(SEM_BARRA);
    await iniciar();
    expect(seloDaLinha('Ana Souza')).toBeNull();
    abrirPainelCliente();
    chipFase('Negociando').click();
    await vi.waitFor(() => expect(seloDaLinha('Ana Souza')?.textContent).toBe('Negociando'));
    expect(seloDaLinha('Ana Souza')?.style.background).toMatch(/#8e24aa|rgb\(142, 36, 170\)/); // cor de corDaFase
    expect(seloDaLinha('Bruno Lima')).toBeNull(); // só quem tem fase
    chipFase('Fechado').click();
    await vi.waitFor(() => expect(seloDaLinha('Ana Souza')?.textContent).toBe('Fechado'));
    chipFase('Fechado').click(); // de novo: tira a fase
    await vi.waitFor(() => expect(seloDaLinha('Ana Souza')).toBeNull());
    expect(hostDaLinha('Ana Souza')).toBeNull();
  });

  it('mostra a fase de quem já tinha, mesmo na aba "Todas", e não repinta nem causa ciclos em cadeia', async () => {
    montar({ ...comFase(contato('Bruno Lima', { fase: 'orcamento' })), ...SEM_BARRA });
    const c = await iniciar();
    c.ciclo();
    expect(seloDaLinha('Bruno Lima')?.textContent).toBe('Orçamento');
    expect(seloDaLinha('Ana Souza')).toBeNull();
    const host = hostDaLinha('Bruno Lima');
    c.ciclo();
    c.ciclo();
    expect(hostDaLinha('Bruno Lima')).toBe(host); // mesma chave: o DOM não foi tocado
    await new Promise((r) => setTimeout(r, 400)); // assenta (a leitura da lista grava o último contato uma vez)
    const ciclos = c.metricas.ciclos;
    await new Promise((r) => setTimeout(r, 400));
    expect(c.metricas.ciclos).toBe(ciclos); // o selo (nosso) não acorda o observador
  });

  it('o selo da fase convive com "há N dias" e "dispensar" nas abas Aguardando/Precisa', async () => {
    montar({ ...comFase(contato('Ana Souza', { fase: 'negociando' })), 'vz.config': { barraSuperior: false, aba: 'precisa' } });
    const c = await iniciar();
    c.ciclo();
    const raiz = hostDaLinha('Ana Souza')?.shadowRoot as ShadowRoot;
    expect(raiz.querySelector('.fase-linha')?.textContent).toBe('Negociando');
    expect(raiz.querySelector('.idade')).not.toBeNull();
    expect([...raiz.querySelectorAll('button.mini')].map((b) => b.textContent)).toEqual(['dispensar']);
    expect(nomesVisiveis()).toContain('Ana Souza');
  });
});

describe('selo da fase no cabeçalho da conversa aberta', () => {
  it('aparece ao lado dos botões, abre o painel Cliente ao clicar e some sem fase', async () => {
    montar(SEM_BARRA);
    await iniciar();
    expect(seloDoCabecalho()).toBeNull();
    abrirPainelCliente();
    chipFase('Negociando').click();
    await vi.waitFor(() => expect(seloDoCabecalho()?.textContent).toBe('Negociando'));
    expect(seloDoCabecalho()?.style.background).toMatch(/#8e24aa|rgb\(142, 36, 170\)/);
    expect(seloDoCabecalho()?.getAttribute('data-fase')).toBe('negociando');
    // fecha o painel e reabre pelo selo
    (popover().querySelector('[aria-label="Fechar"], .fechar, button[title="Fechar"]') as HTMLButtonElement | null)?.click();
    seloDoCabecalho()?.click();
    await vi.waitFor(() => expect(popover().textContent).toContain('Fase: Negociando'));
    chipFase('Negociando').click();
    await vi.waitFor(() => expect(seloDoCabecalho()).toBeNull());
  });
});

describe('painel Cliente: fase no cabeçalho, aviso e chip marcado', () => {
  it('mostra "Sem fase", marca com ✓ e avisa "Fase salva", e avisa "Fase removida" ao tirar', async () => {
    montar(SEM_BARRA);
    await iniciar();
    abrirPainelCliente();
    expect(popover().querySelector('.fase-cabecalho')?.textContent).toBe('Sem fase');
    expect(popover().textContent).toContain('0 notas · 0 etiquetas');
    chipFase('Negociando').click();
    await vi.waitFor(() => expect(popover().querySelector('.fase-cabecalho')?.textContent).toBe('Fase: Negociando'));
    expect(popover().textContent).toContain('0 notas · 0 etiquetas');
    expect([...popover().querySelectorAll('.toast')].map((t) => t.textContent)).toContain('Fase salva: Negociando');
    const marcado = chipFase('Negociando');
    expect(marcado.textContent?.trim()).toBe('✓ Negociando');
    expect(marcado.getAttribute('aria-pressed')).toBe('true');
    expect(chipFase('Fechado').textContent?.trim()).toBe('Fechado');
    expect(chipFase('Fechado').getAttribute('aria-pressed')).toBe('false');
    marcado.click();
    await vi.waitFor(() => expect(popover().querySelector('.fase-cabecalho')?.textContent).toBe('Sem fase'));
    expect([...popover().querySelectorAll('.toast')].map((t) => t.textContent)).toContain('Fase removida');
    expect(chipFase('Negociando').textContent?.trim()).toBe('Negociando');
  });
});

describe('barra superior: abas do funil com contador e visibilidade padrão', () => {
  it('quem nunca mexeu vê "Negociando" (mesmo com 0) e as outras fases só com conversas', async () => {
    montar();
    await iniciar();
    expect(rotulos().slice(4)).toEqual(['Negociando']);
    expect(contagem('Negociando')).toBe(0);
    ctrl?.parar();
    montar({ ...comFase(contato('Ana Souza', { fase: 'negociando' }), contato('Bruno Lima', { fase: 'orcamento' }), contato('Carla Dias', { fase: 'perdido' })) });
    await iniciar();
    expect(rotulos().slice(4)).toEqual(['Orçamento', 'Negociando', 'Perdido']);
    expect(contagem('Negociando')).toBe(1);
    expect(contagem('Orçamento')).toBe(1);
    expect(contagem('Perdido')).toBe(1);
  });

  it('o contador sobe na hora ao marcar a fase (contato sem telefone) e o clique filtra a lista', async () => {
    montar();
    const c = await iniciar();
    expect(contagem('Negociando')).toBe(0);
    abrirPainelCliente();
    chipFase('Negociando').click();
    await vi.waitFor(() => expect(contagem('Negociando')).toBe(1));
    chipFase('Novo').click(); // troca: Negociando volta a 0 e "Novo" passa a aparecer com 1
    await vi.waitFor(() => expect(rotulos()).toContain('Novo'));
    expect(contagem('Negociando')).toBe(0);
    expect(contagem('Novo')).toBe(1);
    chipFase('Negociando').click();
    await vi.waitFor(() => expect(contagem('Negociando')).toBe(1));
    expect(rotulos()).not.toContain('Novo');
    aba('Negociando').click();
    c.ciclo();
    expect(nomesNaTela()).toEqual(['Ana Souza']);
    expect(aba('Negociando').getAttribute('aria-selected')).toBe('true');
  });

  it('respeita o que o usuário já salvou: aba escondida continua escondida; aba ligada aparece com 0', async () => {
    montar({ 'vz.config': { abasOcultas: ['fase:negociando'], abasMostradas: ['fase:perdido'] } });
    await iniciar();
    expect(rotulos().slice(4)).toEqual(['Perdido']);
    expect(contagem('Perdido')).toBe(0);
  });

  it('nos ajustes, as abas de funil sem conversas aparecem desmarcadas e ligar uma grava a escolha', async () => {
    montar();
    const c = await iniciar();
    (topo().querySelector('[data-tip="Ajustes de filtro"]') as HTMLButtonElement).click();
    const caixa = (rotulo: string) => [...popover().querySelectorAll('label.check')].find((l) => l.textContent === rotulo)?.querySelector('input') as HTMLInputElement;
    expect(caixa('Negociando').checked).toBe(true);
    expect(caixa('Perdido').checked).toBe(false);
    caixa('Perdido').click();
    expect(rotulos()).toContain('Perdido');
    expect(c.estado.dados.config.abasMostradas).toEqual(['fase:perdido']);
    expect(caixa('Perdido').checked).toBe(true);
    caixa('Perdido').click(); // desligar de novo = esconder de propósito
    expect(rotulos()).not.toContain('Perdido');
    expect(c.estado.dados.config.abasOcultas).toEqual(['fase:perdido']);
    expect(c.estado.dados.config.abasMostradas).toEqual([]);
  });
});
