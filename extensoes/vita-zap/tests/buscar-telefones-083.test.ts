// @vitest-environment jsdom
//
// 0.7.83: "Buscar telefones dos clientes sem número". Quem entra na lista, o motor (um por vez, pausa, Parar, resumo, só o pedido de leitura), a gravação com
// salvaguardas (nunca sobrescreve, nunca junta contatos) e o lado do WhatsApp (abre pelo caminho estrito, lê o Dados do contato, fecha, não digita). Dados fictícios.

import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lerTelefoneDaConversa } from '../src/content/buscar-telefone';
import { TEMPOS_DADOS } from '../src/content/crm/dados-do-contato';
import { FaixaLead } from '../src/content/crm/faixa-lead';
import { TEMPOS_BUSCA } from '../src/content/lista';
import { alvosSemTelefone, textoResumoBuscaTelefones } from '../src/shared/buscar-telefones';
import type { Etiqueta } from '../src/shared/crm-tipos';
import type { PedidoConteudo, RespostaConteudo } from '../src/shared/mensagens';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import { buscarTelefones } from '../src/sidepanel/buscar-telefones-motor';
import { guardarTelefoneDoContato } from '../src/sidepanel/memoria-crm';
import { instalarChromeFalso } from './ajuda/chrome-falso';
import { contato, gravadoPorNome, porId } from './ajuda/fabrica';
import { montarWhatsAppComBusca } from './ajuda/whatsapp-busca-falso';

const RAIZ = join(__dirname, '..');
const ETQ_CLIENTE: Etiqueta = { id: 'e-cli', nome: 'Sal refinado', cor: '#16a34a', crmId: 1 };
const ETQ_INTERNA: Etiqueta = { id: 'e-int', nome: 'Pessoal', cor: '#455a64' };
const dados = (contatos: ReturnType<typeof contato>[]) => ({ contatos: porId(...contatos), etiquetas: [ETQ_CLIENTE, ETQ_INTERNA] });

describe('quem entra na busca', () => {
  it('etiqueta de cliente, fase ou lead vinculado, sem telefone; etiqueta só interna, com telefone ou sem nada ficam de fora', () => {
    const c1 = contato('Ana Cliente', { etiquetas: ['e-cli'] });
    const c2 = contato('Beto Cliente', { fase: 'negociando' });
    const c3 = contato('Caio Cliente');
    const c4 = contato('Duda Cliente', { etiquetas: ['e-int'] });
    const c5 = contato('Edu Cliente', { etiquetas: ['e-cli'], telefone: '5584999990000' });
    const c6 = contato('Fabi Cliente', { aliases: ['fabi cliente', 'fabiana gtex'] });
    const r = alvosSemTelefone(dados([c1, c2, c3, c4, c5, c6]), { 'nome:fabiana gtex': 9 });
    expect(r.map((a) => a.nome).sort()).toEqual(['Ana Cliente', 'Beto Cliente', 'Fabi Cliente']);
    expect(r.find((a) => a.nome === 'Beto Cliente')?.porque).toContain('Negociando');
    expect(r.find((a) => a.nome === 'Fabi Cliente')?.porque).toBe('lead vinculado');
  });
});

describe('motor: um por vez, só leitura', () => {
  const alvos = ['A', 'B', 'C', 'D', 'E'].map((n, i) => ({ contatoId: `id-${i}`, nome: `${n} Cliente`, porque: 'etiqueta de cliente' }));
  let pedidos: PedidoConteudo[];
  let pausas: number[];
  const respostas: Record<string, RespostaConteudo> = {};
  const deps = (guardar: (id: string, t: string) => Promise<'guardado' | 'ja-tinha' | 'invalido' | 'de-outro-contato' | 'fora-do-escopo'> = async () => 'guardado') => ({
    pedir: async (p: PedidoConteudo) => {
      pedidos.push(p);
      return p.tipo === 'lerTelefone' ? (respostas[p.nome] ?? { ok: true, telefone: '5584999990000', motivoTelefone: 'ok' as const }) : ({ ok: false, codigo: 'interno', erro: 'pedido inesperado' } as RespostaConteudo);
    },
    guardar,
    aleatorio: () => 0.5,
    esperar: async (ms: number) => void pausas.push(ms),
  });

  beforeEach(() => {
    pedidos = [];
    pausas = [];
    for (const k of Object.keys(respostas)) delete respostas[k];
  });

  it('abre um por vez, com pausa entre eles (nenhuma depois do último), mostra "n de total" e só usa o pedido lerTelefone', async () => {
    const progresso: string[] = [];
    const r = await buscarTelefones(deps(), alvos, { aoProgredir: (f, t) => progresso.push(`${f} de ${t}`) });
    expect(r.achados).toBe(5);
    expect(progresso).toEqual(['1 de 5', '2 de 5', '3 de 5', '4 de 5', '5 de 5']);
    expect(pedidos.every((p) => p.tipo === 'lerTelefone')).toBe(true);
    expect(pausas).toHaveLength(4);
    expect(pausas.every((p) => p >= 3000 && p <= 7000)).toBe(true);
  });

  it('resumo: achados, sem conversa, não encontrados com certeza (e o motivo) e falhas', async () => {
    respostas['B Cliente'] = { ok: false, codigo: 'nao_encontrado', erro: 'não apareceu' };
    respostas['C Cliente'] = { ok: false, codigo: 'ambiguo', erro: 'Há 2 conversas chamadas "C Cliente".' };
    respostas['D Cliente'] = { ok: true, motivoTelefone: 'painel-nao-abriu' };
    const guardar = vi.fn(async (id: string) => (id === 'id-4' ? ('de-outro-contato' as const) : ('guardado' as const)));
    const r = await buscarTelefones(deps(guardar), alvos);
    expect(r.achados).toBe(1);
    expect(r.semConversa).toEqual([{ nome: 'B Cliente' }]);
    expect(r.naoEncontrados.map((x) => x.nome)).toEqual(['C Cliente', 'D Cliente', 'E Cliente']);
    expect(r.naoEncontrados[1]!.motivo).toContain('não abriu');
    expect(r.naoEncontrados[2]!.motivo).toContain('outro contato');
    expect(textoResumoBuscaTelefones(r)).toBe('Achei 1 telefone. 1 sem conversa no WhatsApp Web, 3 não encontrados com certeza.');
  });

  it('Parar: não abre a próxima conversa', async () => {
    let n = 0;
    const r = await buscarTelefones(deps(async () => { n += 1; return 'guardado'; }), alvos, { parar: () => n >= 2 });
    expect(r).toMatchObject({ achados: 2, parou: true });
    expect(pedidos).toHaveLength(2);
    expect(textoResumoBuscaTelefones(r)).toContain('Parei a pedido seu.');
  });

  it('erro geral (WhatsApp fora, tela mudou, ocupado) para a rodada com o aviso', async () => {
    respostas['B Cliente'] = { ok: false, codigo: 'ocupado', erro: 'Outra operação ainda está em andamento.' };
    const r = await buscarTelefones(deps(), alvos);
    expect(r).toMatchObject({ achados: 1, parou: true, aviso: 'Outra operação ainda está em andamento.' });
    expect(pedidos).toHaveLength(2);
  });

  it('o motor e o lado do WhatsApp não digitam, colam, limpam a caixa nem enviam', () => {
    for (const arq of ['src/sidepanel/buscar-telefones-motor.ts', 'src/sidepanel/BuscarTelefones.tsx', 'src/content/buscar-telefone.ts']) {
      const fonte = readFileSync(join(RAIZ, arq), 'utf8').replace(/\/\/.*$/gm, '');
      expect(fonte, arq).not.toMatch(/abrirEColar|limparCaixa|colarAnexo|escreverNoCampo|colarComClipboard|enviarHumano|agendarEnvioHumano|caixaMensagem/);
    }
    const index = readFileSync(join(RAIZ, 'src/content/index.ts'), 'utf8');
    expect(index).toMatch(/mensagem\.tipo === 'lerTelefone'/); // conta como operação longa: não roda junto com envio, varredura ou conferência
  });
});

describe('guardar o número no contato (salvaguardas)', () => {
  beforeEach(() => void instalarChromeFalso());

  it('guarda com origem "automatico"; não sobrescreve; não grava número que já é de outro contato (não junta sozinho)', async () => {
    const ana = contato('Ana Cliente', { etiquetas: ['e-cli'] });
    const beto = contato('Beto Cliente', { telefone: '5584911112222', telefoneOrigem: 'manual' });
    const caio = contato('Caio Cliente', { etiquetas: ['e-cli'] });
    const chrome = instalarChromeFalso({ 'vz.contatos': porId(ana, beto, caio), 'vz.etiquetas': [ETQ_CLIENTE] });
    const repo = new RepositorioLocal(() => 1);
    expect(await guardarTelefoneDoContato(repo, ana.id, '+55 84 99999-0000')).toBe('guardado');
    expect(gravadoPorNome(chrome, 'Ana Cliente')).toMatchObject({ telefone: '5584999990000', telefoneOrigem: 'automatico' });
    expect(await guardarTelefoneDoContato(repo, ana.id, '5584977770000')).toBe('ja-tinha');
    expect(gravadoPorNome(chrome, 'Ana Cliente')?.telefone).toBe('5584999990000');
    expect(await guardarTelefoneDoContato(repo, caio.id, '5584911112222')).toBe('de-outro-contato');
    expect(gravadoPorNome(chrome, 'Caio Cliente')?.telefone).toBeUndefined();
    expect(await guardarTelefoneDoContato(repo, caio.id, 'lixo')).toBe('invalido');
    expect(Object.keys((chrome.dados.get('vz.contatos') as object))).toHaveLength(3); // nenhum registro novo nem juntado
  });
});

describe('lado do WhatsApp: lerTelefone', () => {
  beforeEach(() => {
    instalarChromeFalso();
    Object.assign(TEMPOS_DADOS, { abrir: 400, ler: 400 });
    Object.assign(TEMPOS_BUSCA, { minimo: 5, passo: 5, estaveis: 2, limite: 400 });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('abre a conversa pelo caminho estrito, lê o Dados do contato, fecha o painel e não escreve nada', async () => {
    const wa = montarWhatsAppComBusca([{ nome: 'Ana Souza Cliente', telefone: '5584999990000', conversa: true }, { nome: 'Beto Cliente', telefone: '5584988880000', conversa: true }]);
    const r = await lerTelefoneDaConversa('Ana Souza Cliente');
    expect(r).toMatchObject({ ok: true, telefone: '5584999990000', motivoTelefone: 'ok' });
    expect(wa.aberta()).toBe('Ana Souza Cliente');
    expect(wa.drawerAberto()).toBe(false);
    expect(wa.eventos).toEqual(['abriu:Ana Souza Cliente', 'drawer:abriu', 'drawer:fechou']);
    expect(document.querySelector('#main [contenteditable]')?.textContent ?? '').toBe('');
  });

  it('sem conversa com o nome: nao_encontrado (pula, diz por quê)', async () => {
    montarWhatsAppComBusca([{ nome: 'Ana Souza Cliente', telefone: '5584999990000', conversa: true }]);
    const r = await lerTelefoneDaConversa('Fulano Que Não Existe');
    expect(r).toMatchObject({ ok: false, codigo: 'nao_encontrado' });
  }, 20000);

  it('grupo: não lê nada', async () => {
    const wa = montarWhatsAppComBusca([{ nome: 'Compras Cliente', telefone: '5584999990000', conversa: true, grupo: true }]);
    const r = await lerTelefoneDaConversa('Compras Cliente');
    expect(r).toMatchObject({ ok: false, codigo: 'grupo' });
    expect(wa.eventos).not.toContain('drawer:abriu');
  }, 20000);

  it('o painel abre sem número: devolve ok sem telefone e o motivo', async () => {
    montarWhatsAppComBusca([{ nome: 'Ana Souza Cliente', telefone: '5584999990000', conversa: true }], { mostraTelefone: false });
    const r = await lerTelefoneDaConversa('Ana Souza Cliente');
    expect(r).toEqual({ ok: true, motivoTelefone: 'sem-numero' });
  });
});

describe('faixa: "Ler telefone desta conversa"', () => {
  it('aparece só quando a faixa diz que não achou o telefone da conversa e chama a leitura', () => {
    document.body.innerHTML = '<div id="p"><header id="h"></header></div>';
    const f = new FaixaLead();
    const lerTelefone = vi.fn();
    const acoes = { registrarContato() {}, reagendar() {}, etiquetas() {}, converter() {}, acompanhar() {}, vincular() {}, criar() {}, escolher() {}, email() {}, lerTelefone };
    const header = document.getElementById('h')!;
    f.atualizar(header, { tipo: 'nao-encontrado', semTelefone: true }, new Date(), acoes);
    const botoes = [...(document.getElementById('vita-zap-lead')!.shadowRoot!.querySelectorAll('button'))];
    const b = botoes.find((x) => x.textContent === 'Ler telefone desta conversa');
    expect(b).toBeDefined();
    b!.click();
    expect(lerTelefone).toHaveBeenCalledTimes(1);
    f.remover();
    f.atualizar(header, { tipo: 'nao-encontrado', semTelefone: false }, new Date(), acoes);
    expect([...document.getElementById('vita-zap-lead')!.shadowRoot!.querySelectorAll('button')].some((x) => x.textContent === 'Ler telefone desta conversa')).toBe(false);
  });
});
