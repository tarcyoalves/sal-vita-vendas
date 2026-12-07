// @vitest-environment jsdom
//
// 0.7.83: abas de etiquetas (Cliente, Corretor de sal, Transportadoras, Outras e as que o usuário cria). Classificação inicial (uma vez, previsível), criar na aba
// aberta, mover de aba, busca em todas as abas com o nome da aba, contador por aba, excluir aba sem apagar etiquetas, backup ida e volta, e o layout da linha
// (nome longo quebra, selos e botões não se sobrepõem). HTML sintético do WhatsApp e CRM falso; dados fictícios.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { iniciarCrm, type ControladorCrm } from '../src/content/crm';
import { limparAvisos } from '../src/content/crm/ui';
import { exportarJson, lerImportacao, mesclarDados } from '../src/shared/crm-importacao';
import { dadosVazios, sanearDados } from '../src/shared/crm-store';
import type { DadosCrm, Etiqueta } from '../src/shared/crm-tipos';
import { abasDeEtiquetas, criarGrupo, excluirGrupo, grupoDaEtiqueta, grupoInicial, moverEtiqueta, renomearGrupo } from '../src/shared/grupos-etiqueta';
import { lerAnotacoesAntigas } from '../src/shared/recuperar-etiquetas';
import { criarRepositorioCRM } from '../src/shared/repositorio-crm';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import { ServicoCrm } from '../src/shared/servico-crm';
import { instalarChromeFalso, type ChromeFalso } from './ajuda/chrome-falso';
import { BASE, criarCrmFalso, EMAIL, SENHA, task } from './ajuda/crm-falso';
import { contatoLegado, porId } from './ajuda/fabrica';
import { montarWhatsApp } from './ajuda/whatsapp-falso';

const AGORA = new Date('2026-12-03T15:00:00Z');

describe('classificação inicial (uma vez, previsível)', () => {
  it('cliente (crmId) -> Cliente; "corretor" -> Corretor de sal; "transport" -> Transportadoras; o resto -> Outras', () => {
    expect(grupoInicial({ nome: 'Quente', crmId: 3 })).toBe('cliente');
    expect(grupoInicial({ nome: 'CORRETOR DE SAL' })).toBe('corretor');
    expect(grupoInicial({ nome: 'Corretor Zé' })).toBe('corretor');
    expect(grupoInicial({ nome: 'Transportadora Rápida' })).toBe('transportadoras');
    expect(grupoInicial({ nome: 'TRANSPORT. Norte' })).toBe('transportadoras');
    expect(grupoInicial({ nome: 'Atacado' })).toBe('outras');
    expect(grupoInicial({ nome: 'Corretor de sal', crmId: 9 })).toBe('cliente'); // de cliente vence o nome
  });

  it('dados de antes da 0.7.83 (sem o campo) são classificados ao ler e a aba fica gravada', () => {
    const s = sanearDados({ etiquetas: [{ id: 'a', nome: 'Quente', cor: '#ef4444', crmId: 3 }, { id: 'b', nome: 'CORRETOR DE SAL', cor: '#0288d1' }, { id: 'c', nome: 'Atacado', cor: '#0288d1' }, { id: 'd', nome: 'Transportes Sul', cor: '#0288d1', grupo: 'g-minha' }] });
    expect(s.etiquetas?.map((e) => [e.nome, e.grupo])).toEqual([['Quente', 'cliente'], ['CORRETOR DE SAL', 'corretor'], ['Atacado', 'outras'], ['Transportes Sul', 'g-minha']]);
  });

  it('a aba "Outras" só aparece se tiver etiqueta interna nela', () => {
    const d = dadosVazios();
    expect(abasDeEtiquetas([], []).map((a) => a.nome)).toEqual(['Cliente', 'Corretor de sal', 'Transportadoras']);
    expect(abasDeEtiquetas([{ nome: 'Atacado', grupo: 'outras' }], []).map((a) => a.nome)).toEqual(['Cliente', 'Corretor de sal', 'Transportadoras', 'Outras']);
    expect(d.etiquetas).toEqual([]);
  });

  it('etiqueta de cliente SEMPRE na aba Cliente; interna nunca na Cliente; aba que não existe vira Outras', () => {
    expect(grupoDaEtiqueta({ nome: 'X', crmId: 1, grupo: 'corretor' })).toBe('cliente');
    expect(grupoDaEtiqueta({ nome: 'X', grupo: 'cliente' })).toBe('outras');
    expect(grupoDaEtiqueta({ nome: 'X', grupo: 'g-sumiu' }, [])).toBe('outras');
    expect(grupoDaEtiqueta({ nome: 'X', grupo: 'g-a' }, [{ id: 'g-a', nome: 'A' }])).toBe('g-a');
  });
});

describe('criar, renomear, excluir aba e mover etiqueta (regras)', () => {
  const dados = (): DadosCrm => ({ ...dadosVazios(), etiquetas: [{ id: 'i1', nome: 'Imob 1', cor: '#111111', grupo: 'g1' }, { id: 'c1', nome: 'Quente', cor: '#ef4444', crmId: 3, grupo: 'cliente' }] });

  it('cria aba personalizada (nome obrigatório, sem repetir, com limite)', () => {
    const d = dados();
    expect(criarGrupo(d, '   ')).toEqual({ erro: 'Dê um nome à aba.' });
    expect(criarGrupo(d, 'corretor DE sal')).toEqual({ erro: 'Já existe uma aba com esse nome.' });
    const r = criarGrupo(d, 'Corretor de imóveis', 'g1');
    expect(r).toEqual({ grupo: { id: 'g1', nome: 'Corretor de imóveis' } });
    expect(criarGrupo(d, 'Corretor de imóveis')).toEqual({ erro: 'Já existe uma aba com esse nome.' });
  });

  it('renomeia só aba personalizada', () => {
    const d = dados();
    criarGrupo(d, 'Imóveis', 'g1');
    expect(renomearGrupo(d, 'cliente', 'Outro')).toContain('padrão');
    expect(renomearGrupo(d, 'g1', 'Corretores de imóveis')).toBeNull();
    expect(d.config.gruposEtiqueta).toEqual([{ id: 'g1', nome: 'Corretores de imóveis' }]);
  });

  it('excluir aba NÃO apaga etiqueta: ela vai para "Outras"', () => {
    const d = dados();
    criarGrupo(d, 'Imóveis', 'g1');
    expect(excluirGrupo(d, 'g1')).toBe(1);
    expect(d.etiquetas.map((e) => [e.nome, e.grupo])).toEqual([['Imob 1', 'outras'], ['Quente', 'cliente']]);
    expect(d.config.gruposEtiqueta).toEqual([]);
    expect(excluirGrupo(d, 'corretor')).toBe(0); // padrão não se exclui
  });

  it('mover: interna -> outra aba interna; de cliente e interna -> Cliente não são movimentos desta função', () => {
    const d = dados();
    expect(moverEtiqueta(d, 'i1', 'transportadoras')).toBeNull();
    expect(d.etiquetas[0]!.grupo).toBe('transportadoras');
    expect(moverEtiqueta(d, 'c1', 'corretor')).toContain('fica na aba Cliente');
    expect(moverEtiqueta(d, 'i1', 'cliente')).toContain('Tornar de cliente');
    expect(moverEtiqueta(d, 'i1', 'nao-existe')).toBe('Aba não encontrada.');
  });
});

describe('backup ida e volta', () => {
  it('Exportar dados do CRM: a aba de cada etiqueta e as abas personalizadas voltam; arquivo antigo (sem os campos) continua valendo', () => {
    const d: DadosCrm = { ...dadosVazios(), etiquetas: [{ id: 'i1', nome: 'Imob 1', cor: '#111111', grupo: 'g1' }, { id: 'c1', nome: 'Quente', cor: '#ef4444', crmId: 3, grupo: 'cliente' }] };
    criarGrupo(d, 'Imóveis', 'g1');
    const lido = lerImportacao(exportarJson(d, AGORA));
    expect(lido.ok && lido.dados.etiquetas?.map((e) => [e.nome, e.grupo])).toEqual([['Imob 1', 'g1'], ['Quente', 'cliente']]);
    expect(lido.ok && lido.dados.config?.gruposEtiqueta).toEqual([{ id: 'g1', nome: 'Imóveis' }]);
    const volta = lido.ok ? mesclarDados(dadosVazios(), lido.dados) : dadosVazios();
    expect(volta.config.gruposEtiqueta).toEqual([{ id: 'g1', nome: 'Imóveis' }]);
    // arquivo de antes: sem `grupo` nas etiquetas e sem `gruposEtiqueta`
    const antigo = JSON.stringify({ app: 'vita-zap-crm', versao: 1, contatos: {}, etiquetas: [{ id: 'x', nome: 'CORRETOR DE SAL', cor: '#0288d1' }], lembretes: [], respostas: [] });
    const r = lerImportacao(antigo);
    expect(r.ok && r.dados.etiquetas?.[0]?.grupo).toBe('corretor');
    expect(r.ok && r.dados.config).toBeUndefined();
  });

  it('o backup completo (anotações) leva as abas e a recuperação as devolve', () => {
    const d: DadosCrm = { ...dadosVazios(), etiquetas: [{ id: 'i1', nome: 'Imob 1', cor: '#111111', grupo: 'g1' }] };
    criarGrupo(d, 'Imóveis', 'g1');
    const antigas = lerAnotacoesAntigas({ app: 'vita-zap-crm', contatos: { a: { id: 'a', nome: 'Ana', aliases: ['ana'], etiquetas: ['i1'], notas: [], criadoEm: 1, atualizadoEm: 1 } }, etiquetas: d.etiquetas, gruposEtiqueta: d.config.gruposEtiqueta });
    expect(antigas?.gruposEtiqueta).toEqual([{ id: 'g1', nome: 'Imóveis' }]);
  });
});

// ── Popover do WhatsApp ──────────────────────────────────────────────────────

let ctrl: ControladorCrm | null = null;
let chrome: ChromeFalso;
const sombra = (id: string): ShadowRoot => document.getElementById(id)!.shadowRoot!;
const popover = () => sombra('vita-zap-overlay');
const abrirPainelCliente = () => (sombra('vita-zap-cabecalho').querySelector('[title^="Cliente"]') as HTMLButtonElement).click();
const aba = (id: string): HTMLButtonElement => popover().querySelector(`[data-aba-etiqueta="${id}"]`) as HTMLButtonElement;
const linha = (nome: string): HTMLElement | null => popover().querySelector(`[data-etiqueta="${nome}"]`);
const botao = (t: string): HTMLButtonElement => [...popover().querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === t) as HTMLButtonElement;
const etiquetasLocais = () => (chrome.dados.get('vz.etiquetas') ?? []) as Etiqueta[];

async function iniciar(etiquetas: Etiqueta[], contatoEtiquetas: string[] = []): Promise<void> {
  chrome = instalarChromeFalso({ 'vz.config': { barraSuperior: false }, 'vz.contatos': porId(contatoLegado('Ana Souza Cliente', '5584999990000', { etiquetas: contatoEtiquetas })), 'vz.etiquetas': etiquetas });
  const crm = criarCrmFalso([task({ id: 1, title: 'Padaria da Ana', phone: '84999990000' })], () => AGORA.getTime());
  const local = new RepositorioLocal();
  const servico = new ServicoCrm(local, crm.transporte);
  const repo = criarRepositorioCRM(local, servico);
  montarWhatsApp([{ nome: 'Ana Souza Cliente', data: '11:40', previa: 'Quanto fica?' }], 'Ana Souza Cliente');
  await servico.definirUrl(BASE);
  expect((await servico.entrar(EMAIL, SENHA)).ok).toBe(true);
  ctrl = await iniciarCrm({ agora: () => AGORA, periodicoMs: 0, repositorio: repo });
}

beforeEach(() => limparAvisos());
afterEach(() => {
  ctrl?.parar();
  ctrl = null;
  vi.unstubAllGlobals();
});

describe('popover: abas de etiquetas', () => {
  const ETQS: Etiqueta[] = [
    { id: 'q', nome: 'Quente', cor: '#ef4444', crmId: 3, grupo: 'cliente' },
    { id: 'cs', nome: 'CORRETOR DE SAL ESPECIAL COM NOME MUITO LONGO', cor: '#0288d1', grupo: 'corretor' },
    { id: 't', nome: 'Rápido', cor: '#0288d1', grupo: 'transportadoras' },
    { id: 'o', nome: 'Atacado', cor: '#0288d1', grupo: 'outras' },
  ];

  it('mostra as abas com o contador de marcadas e só as etiquetas da aba aberta; a busca olha todas e mostra a aba', async () => {
    await iniciar(ETQS, ['cs', 'o']);
    abrirPainelCliente();
    await vi.waitFor(() => expect(aba('corretor')).not.toBeNull());
    expect([...popover().querySelectorAll('[data-aba-etiqueta]')].map((b) => b.textContent)).toEqual(['Cliente', 'Corretor de sal (1)', 'Transportadoras', 'Outras (1)']);
    expect(linha('Atacado')).toBeNull(); // está em "Outras"
    aba('corretor').click();
    expect(linha('CORRETOR DE SAL ESPECIAL COM NOME MUITO LONGO')).not.toBeNull();
    expect(linha('Rápido')).toBeNull();
    // busca: todas as abas, com o nome da aba ao lado
    const busca = popover().querySelector('input[aria-label="Buscar etiquetas"]') as HTMLInputElement;
    busca.value = 'a';
    busca.dispatchEvent(new Event('input'));
    expect(linha('Atacado')?.querySelector('[data-aba-do-item]')?.textContent).toBe('Outras');
    expect(linha('Rápido')?.querySelector('[data-aba-do-item]')?.textContent).toBe('Transportadoras');
  });

  it('"+ Nova" cria na aba aberta (interna na aba Corretor de sal) com a aba gravada', async () => {
    await iniciar(ETQS);
    abrirPainelCliente();
    await vi.waitFor(() => expect(aba('corretor')).not.toBeNull());
    aba('corretor').click();
    botao('Nova').click();
    expect(popover().querySelector('[data-tipo-da-aba]')?.textContent).toContain('Corretor de sal');
    (popover().querySelector('input[aria-label="Nome da nova etiqueta"]') as HTMLInputElement).value = 'Corretor João';
    botao('Criar e aplicar').click();
    await vi.waitFor(() => expect(etiquetasLocais().find((e) => e.nome === 'Corretor João')).toBeDefined());
    expect(etiquetasLocais().find((e) => e.nome === 'Corretor João')).toMatchObject({ grupo: 'corretor' });
    expect(etiquetasLocais().find((e) => e.nome === 'Corretor João')?.crmId).toBeUndefined();
  });

  it('botão "+": cria aba personalizada, "+ Nova" cai nela; renomear; excluir manda as etiquetas para Outras (nada é apagado)', async () => {
    await iniciar(ETQS);
    abrirPainelCliente();
    await vi.waitFor(() => expect(aba('corretor')).not.toBeNull());
    (popover().querySelector('[data-nova-aba]') as HTMLButtonElement).click();
    (popover().querySelector('input[aria-label="Nome da aba"]') as HTMLInputElement).value = 'Corretor de imóveis';
    (popover().querySelector('[data-salvar-aba]') as HTMLButtonElement).click();
    await vi.waitFor(() => expect([...popover().querySelectorAll('[data-aba-etiqueta]')].some((b) => b.textContent === 'Corretor de imóveis')).toBe(true));
    botao('Nova').click();
    (popover().querySelector('input[aria-label="Nome da nova etiqueta"]') as HTMLInputElement).value = 'Imob Pedro';
    botao('Criar e aplicar').click();
    await vi.waitFor(() => expect(etiquetasLocais().find((e) => e.nome === 'Imob Pedro')).toBeDefined());
    const personalizada = (chrome.dados.get('vz.config') as { gruposEtiqueta: Array<{ id: string; nome: string }> }).gruposEtiqueta[0]!;
    expect(etiquetasLocais().find((e) => e.nome === 'Imob Pedro')?.grupo).toBe(personalizada.id);
    // renomear
    (popover().querySelector('[data-renomear-aba]') as HTMLButtonElement).click();
    (popover().querySelector('input[aria-label="Nome da aba"]') as HTMLInputElement).value = 'Imóveis';
    (popover().querySelector('[data-salvar-aba]') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(aba(personalizada.id).textContent).toContain('Imóveis'));
    // excluir (2 cliques)
    (popover().querySelector('[data-excluir-aba]') as HTMLButtonElement).click();
    (popover().querySelector('[data-confirmar-excluir-aba]') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(popover().querySelector(`[data-aba-etiqueta="${personalizada.id}"]`)).toBeNull());
    expect(etiquetasLocais().find((e) => e.nome === 'Imob Pedro')).toMatchObject({ grupo: 'outras' });
    expect(popover().textContent).toContain('nenhuma etiqueta foi apagada');
  });

  it('mover uma interna para outra aba (seletor) grava; para a aba Cliente pede confirmação e é "Tornar de cliente"', async () => {
    await iniciar(ETQS);
    abrirPainelCliente();
    await vi.waitFor(() => expect(aba('transportadoras')).not.toBeNull());
    aba('transportadoras').click();
    const sel = linha('Rápido')!.querySelector('select[data-mover-etiqueta]') as HTMLSelectElement;
    sel.value = 'corretor';
    sel.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(etiquetasLocais().find((e) => e.nome === 'Rápido')?.grupo).toBe('corretor'));
    // para Cliente: recusa na confirmação = nada muda
    const confirmar = vi.fn(() => false);
    vi.stubGlobal('confirm', confirmar);
    window.confirm = confirmar as unknown as typeof window.confirm;
    aba('corretor').click();
    const sel2 = linha('Rápido')!.querySelector('select[data-mover-etiqueta]') as HTMLSelectElement;
    sel2.value = 'cliente';
    sel2.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(confirmar).toHaveBeenCalledTimes(1));
    expect((confirmar.mock.calls[0] as unknown as string[])[0]).toContain('ir para o CRM');
    expect(etiquetasLocais().find((e) => e.nome === 'Rápido')?.crmId).toBeUndefined();
  });

  it('LAYOUT: nome longo tem classe que quebra a linha e title; selo e botões ficam em itens que não encolhem, e as ações descem para a linha de baixo', async () => {
    await iniciar(ETQS);
    abrirPainelCliente();
    await vi.waitFor(() => expect(aba('corretor')).not.toBeNull());
    aba('corretor').click();
    const l = linha('CORRETOR DE SAL ESPECIAL COM NOME MUITO LONGO')!;
    expect(l.querySelector('.eti-nome')?.getAttribute('title')).toBe('CORRETOR DE SAL ESPECIAL COM NOME MUITO LONGO');
    expect(l.querySelector('.eti-origem')).not.toBeNull();
    expect(l.querySelector('.eti-acoes [data-mover-etiqueta]')).not.toBeNull();
    const css = readFileSync(join(__dirname, '../src/content/crm/estilo.ts'), 'utf8');
    expect(css).toMatch(/\.eti-linha \{[^}]*flex-wrap: wrap/);
    expect(css).toMatch(/\.eti-nome \{[^}]*overflow-wrap: anywhere/);
    expect(css).toMatch(/\.eti-nome \{[^}]*min-width: 90px/);
    expect(css).toMatch(/\.eti-origem \{ flex: none; \}/);
    expect(css).toMatch(/\.eti-acoes \{[^}]*flex: 1 0 100%/);
  });
});
