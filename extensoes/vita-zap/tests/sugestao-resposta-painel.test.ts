// @vitest-environment jsdom
//
// 0.7.74: a opção "Sugestão de resposta com IA" na aba Dados (React + chrome falso + banco falso; dados fictícios): DESLIGADA por padrão, texto de 3 linhas,
// liga/desliga sem apagar o resto das sugestões, contador de usadas/descartadas, e vai para o espelho do backup. Nada aqui fala com o CRM.

import 'fake-indexeddb/auto';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { abrirBanco, lerEspelhoSugestoes, type Banco } from '../src/shared/banco';
import { AJUDA_DADOS } from '../src/shared/sugestao-resposta';
import { configSugestoesPadrao, type ConfigSugestoes } from '../src/shared/sugestoes';
import { SugestaoRespostaIa } from '../src/sidepanel/SugestaoRespostaIa';
import { useCrm } from '../src/sidepanel/crm';
import { instalarChromeFalso, type ChromeFalso } from './ajuda/chrome-falso';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let raiz: Root;
let el: HTMLElement;
let db: Banco;
let chrome: ChromeFalso;
let n = 0;
let fetchEspiao: ReturnType<typeof vi.fn>;
const pausa = (ms = 50) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const caixa = (): HTMLInputElement => el.querySelector('label.check input') as HTMLInputElement;
const guardado = (): ConfigSugestoes | undefined => (chrome.dados.get('vz.config') as { sugestoes?: ConfigSugestoes } | undefined)?.sugestoes;

function Tela() {
  const crm = useCrm();
  return createElement(SugestaoRespostaIa, { db, crm });
}
async function montar(inicial: Record<string, unknown> = {}) {
  chrome = instalarChromeFalso({ ...inicial });
  db = await abrirBanco(`sugestao-ia-painel-${Date.now()}-${(n += 1)}`);
  await act(async () => raiz.render(createElement(Tela)));
  await pausa(80);
}

beforeEach(() => {
  fetchEspiao = vi.fn(async () => new Response('{}'));
  vi.stubGlobal('fetch', fetchEspiao);
  el = document.createElement('div');
  document.body.append(el);
  raiz = createRoot(el);
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await act(async () => raiz.unmount());
  el.remove();
});

describe('opção "Sugestão de resposta com IA"', () => {
  it('começa DESLIGADA, com 3 linhas de explicação e contador zerado; só olhar não grava nada', async () => {
    await montar();
    expect(caixa().checked).toBe(false);
    expect(el.textContent).toContain('Sugestão de resposta com IA');
    expect(AJUDA_DADOS).toHaveLength(3);
    for (const linha of AJUDA_DADOS) expect(el.textContent).toContain(linha);
    expect(el.textContent).toContain('sem CPF, CNPJ, telefone nem e-mail');
    expect(el.textContent).toContain('nada é enviado sozinho');
    expect(el.querySelector('[data-contador-sugestao-ia]')?.textContent).toContain('0 sugestões usadas e 0 descartadas');
    expect(guardado()).toBeUndefined();
    expect(fetchEspiao).not.toHaveBeenCalled();
  });

  it('ligar grava só esta opção, mantém o resto das sugestões e entra no espelho do backup; desligar volta', async () => {
    const outras: ConfigSugestoes = { ...configSugestoesPadrao(), ligadas: true };
    await montar({ 'vz.config': { sugestoes: outras } });
    await act(async () => caixa().click());
    await pausa();
    expect(guardado()?.sugestaoIa?.ligada).toBe(true);
    expect(guardado()?.ligadas).toBe(true);
    expect(guardado()?.regras).toEqual(outras.regras);
    expect((await lerEspelhoSugestoes(db))?.sugestaoIa?.ligada).toBe(true);
    await act(async () => caixa().click());
    await pausa();
    expect(guardado()?.sugestaoIa?.ligada).toBe(false);
    expect(fetchEspiao).not.toHaveBeenCalled();
  });

  it('mostra o contador dos últimos 30 dias (usadas e descartadas) e ignora o que é mais antigo', async () => {
    const agora = Date.now();
    const uso = (em: number, resultado: 'usou' | 'descartou') => ({ em, contato: 'ana souza', resultado });
    await montar({ 'vz.config': { sugestoes: { ...configSugestoesPadrao(), sugestaoIa: { ligada: true, usos: [uso(agora - 1000, 'usou'), uso(agora - 2000, 'usou'), uso(agora - 3000, 'descartou'), uso(agora - 50 * 24 * 3_600_000, 'usou')] } } } });
    expect(caixa().checked).toBe(true);
    expect(el.querySelector('[data-contador-sugestao-ia]')?.textContent).toContain('2 sugestões usadas e 1 descartada');
  });
});
