// @vitest-environment jsdom
//
// 0.7.92: prévia de mídia do WhatsApp de 12/2026 (print do dono): barra de edição no topo, legenda, faixa de baixo com miniatura, "+",
// RELÓGIO (programar) e o verde de enviar; o X abre "Deseja descartar a seleção?". HTML sintético fiel ao print (README: validar no real).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { diagnosticarRodape, fecharPreviaDeMidia, ICONE_ENVIAR, localizarPrevia } from '../src/content/envio-humano';
import { gerarRetrato } from '../src/content/retrato';
import { colarAnexo, pararObservacao } from '../src/content/execucao';
import type { EventoConteudo } from '../src/shared/mensagens';
import { instalarAnexoFalso, type AnexoFalso, type ModoPrevia } from './ajuda/whatsapp-anexo-falso';
import { montarEnvioFalso, type EnvioFalso } from './ajuda/whatsapp-envio-falso';

const NOME = 'Ana Cliente';
const avancar = (ms: number) => vi.advanceTimersByTimeAsync(ms);
let f: EnvioFalso;
let a: AnexoFalso;

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  a?.desinstalar();
  pararObservacao();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function montar(modo: ModoPrevia) {
  f = montarEnvioFalso({ nome: NOME, mensagens: [{ id: 'R1', texto: 'bom dia', autor: NOME }] });
  f.trocarDeConversa(NOME);
  a = instalarAnexoFalso(f, modo);
  const eventos: EventoConteudo[] = [];
  return { eventos, emitir: (e: EventoConteudo) => eventos.push(e) };
}

async function campanha(modo: ModoPrevia, auto: boolean) {
  const { eventos, emitir } = montar(modo);
  const p = colarAnexo(NOME, { nome: 'foto.jpg', tipo: 'image/jpeg', tamanho: 4, base64: btoa('JPEG') }, 0, auto, emitir);
  await avancar(12000);
  const r = await p;
  await avancar(9000);
  return { r, eventos };
}

describe.each(['nova_testid', 'nova_icone', 'nova_rotulo'] as const)('prévia nova (%s) com envio automático', (modo) => {
  it('clica o verde, NUNCA o relógio, e confirma pela mídia na conversa', async () => {
    const { r, eventos } = await campanha(modo, true);
    expect(r).toEqual({ ok: true });
    expect(a.cliques).toEqual({ enviar: 1, programar: 0, fechar: 0 });
    expect(eventos).toEqual([{ tipo: 'vitaZap:anexoEnviado', nome: NOME, indice: 0 }]);
  });
});

describe('prévia nova: travas', () => {
  it('dois verdes distintos: ambiguidade, não clica nada; fecha pelo X e descarta pelo diálogo', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { eventos } = await campanha('nova_ambigua', true);
    expect(a.cliques).toEqual({ enviar: 0, programar: 0, fechar: 1 });
    expect(a.descartes).toEqual({ descartar: 1, cancelar: 0 });
    expect(a.previa()).toBeNull();
    expect(eventos[0]).toMatchObject({ tipo: 'vitaZap:anexoFalhou', codigo: 'botao_enviar_ausente', fechou: true });
  });

  it('manual: a extensão não clica em nada (nem no verde nem no relógio)', async () => {
    const { r } = await campanha('nova_testid', false);
    expect(r).toEqual({ ok: true });
    expect(a.cliques).toEqual({ enviar: 0, programar: 0, fechar: 0 });
  });

  it('diagnóstico lista os botões da prévia ampliada: o verde aceito e o relógio descartado', async () => {
    montar('nova_testid');
    document.getElementById('app')!.insertAdjacentHTML('beforeend', '');
    // Monta a prévia sem passar pela campanha: cola direto.
    const p = colarAnexo(NOME, { nome: 'foto.jpg', tipo: 'image/jpeg', tamanho: 4, base64: btoa('JPEG') }, 0, false, () => undefined);
    await avancar(12000);
    await p;
    const linhas = diagnosticarRodape(document).join('\n');
    expect(linhas).toMatch(/aria-label="Enviar".*=> aceito/);
    expect(linhas).toMatch(/aria-label="Programar mensagem".*=> negativa:/);
  });
});

describe('diálogo "Deseja descartar a seleção?"', () => {
  it('fecharPreviaDeMidia: X da extensão, depois "Descartar" (só ele); a prévia some', async () => {
    montar('nova_testid');
    const p0 = colarAnexo(NOME, { nome: 'foto.jpg', tipo: 'image/jpeg', tamanho: 4, base64: btoa('JPEG') }, 0, false, () => undefined);
    await avancar(12000);
    await p0;
    const p = fecharPreviaDeMidia(document);
    await avancar(2000);
    expect(await p).toBe(true);
    expect(a.cliques.fechar).toBe(1);
    expect(a.descartes).toEqual({ descartar: 1, cancelar: 0 });
    expect(localizarPrevia(document)).toBeNull();
  });

  it('diálogo que aparece SEM a extensão ter clicado no X: ninguém mexe nele', async () => {
    montar('nova_testid');
    document.getElementById('app')!.insertAdjacentHTML('beforeend', '<div role="dialog" id="dlg-descartar"><div>Deseja descartar a seleção?</div><button>Cancelar</button><button id="d">Descartar</button></div>');
    const clique = vi.fn();
    document.getElementById('d')!.addEventListener('click', clique);
    // Sem prévia nem X da extensão: fecharPreviaDeMidia não faz nada.
    expect(await fecharPreviaDeMidia(document)).toBe(true);
    await avancar(2000);
    expect(clique).not.toHaveBeenCalled();
  });
});

describe('ícones de enviar x programar', () => {
  it.each(['send', 'ic-send', 'wds-ic-send-filled', 'ic-send-filled', 'send-outlined', 'wds-ic-send-refreshed'])('%s é enviar', (n) => expect(ICONE_ENVIAR.test(n)).toBe(true));
  it.each(['schedule-send', 'wds-ic-schedule-send', 'send-clock', 'send-later', 'wds-ic-clock', 'ic-time', 'wds-ic-add', 'wds-ic-view-once', 'ptt'])('%s NÃO é enviar', (n) => expect(ICONE_ENVIAR.test(n)).toBe(false));
});

describe('diagnóstico da prévia sem botão Enviar', () => {
  it('o relatório diz quantos botões viu e quais (rótulo/ícone), sem dado pessoal; fecha e descarta', async () => {
    const { eventos, emitir } = montar('nova_testid');
    const p = colarAnexo(NOME, { nome: 'foto.jpg', tipo: 'image/jpeg', tamanho: 4, base64: btoa('JPEG') }, 0, true, emitir);
    for (let i = 0; i < 60 && !a.previa(); i += 1) await avancar(200);
    // O WhatsApp muda: o verde some (só o relógio e o resto ficam). Nada pode ser clicado.
    document.querySelector('#previa [data-k="enviar"]')!.remove();
    await avancar(12000);
    await p;
    await avancar(9000);
    expect(a.cliques).toEqual({ enviar: 0, programar: 0, fechar: 1 });
    expect(a.descartes.descartar).toBe(1);
    const ev = eventos[0] as { codigo: string; motivo: string; fechou: boolean };
    expect(ev.codigo).toBe('botao_enviar_ausente');
    expect(ev.fechou).toBe(true);
    expect(ev.motivo).toMatch(/Vi \d+ botões na região da prévia/);
    expect(ev.motivo).toMatch(/Programar mensagem\/wds-ic-schedule-send=>descartado/);
    expect(ev.motivo).not.toContain(NOME);
  });

  it('rótulo com nome de pessoa não sai no relatório', async () => {
    montar('nova_testid');
    const p = colarAnexo(NOME, { nome: 'foto.jpg', tipo: 'image/jpeg', tamanho: 4, base64: btoa('JPEG') }, 0, false, () => undefined);
    await avancar(12000);
    await p;
    document.querySelector('#previa [data-k="enviar"]')!.setAttribute('aria-label', 'Enviar para Ana Cliente');
    const linhas = diagnosticarRodape(document).join('\n');
    expect(linhas).toContain('prévia botão');
  });
});

describe('retrato do WhatsApp com a prévia de mídia aberta', () => {
  it('inclui a prévia (estrutura anônima, legenda como [txt:N], sem mídia) e fica null sem prévia', async () => {
    montar('nova_testid');
    expect(gerarRetrato('0.7.92').previaDeMidia).toBeNull();
    const p = colarAnexo(NOME, { nome: 'foto.jpg', tipo: 'image/jpeg', tamanho: 4, base64: btoa('JPEG') }, 0, false, () => undefined);
    await avancar(12000);
    await p;
    const r = gerarRetrato('0.7.92');
    const json = JSON.stringify(r.previaDeMidia);
    expect(r.previaDeMidia).not.toBeNull();
    expect(json).toContain('wds-ic-send-filled');
    expect(json).toContain('wds-ic-schedule-send');
    expect(json).not.toContain('blob:');
    expect(json).not.toContain('foto.jpg');
  });
});
