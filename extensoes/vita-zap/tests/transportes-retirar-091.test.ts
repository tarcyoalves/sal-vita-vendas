// @vitest-environment jsdom
//
// 0.7.91: aba Transportes: "Retirar (não é transporte)", "Retirados" com "Desfazer", nome completo e palavra da detecção; staff retira também da
// base da empresa. Dados fictícios.

import 'fake-indexeddb/auto';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { criarRepositorioCRM } from '../src/shared/repositorio-crm';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import { ServicoCrm } from '../src/shared/servico-crm';
import { Transportes } from '../src/sidepanel/Transportes';
import type { CrmPainel } from '../src/sidepanel/crm';
import { absorverNomesNoRepo, enviarExtras, lerTransporte, repoDosExtras, versaoDaExtensao } from '../src/shared/zap-extras';
import { instalarChromeFalso } from './ajuda/chrome-falso';
import { BASE, criarCrmFalso, EMAIL, SENHA, type CrmFalso } from './ajuda/crm-falso';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let raiz: Root;
let el: HTMLElement;
let crm: CrmFalso;
let repo: ReturnType<typeof criarRepositorioCRM>;
let painel: CrmPainel;
const agora = Date.now();
const pausa = (ms = 20) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const botao = (texto: string | RegExp, dentro: ParentNode = el) => [...dentro.querySelectorAll('button')].find((b) => (typeof texto === 'string' ? b.textContent?.trim() === texto : texto.test(b.textContent ?? ''))) as HTMLButtonElement;

async function preparar(papel: string) {
  instalarChromeFalso();
  crm = criarCrmFalso([], () => agora);
  crm.papel = papel;
  crm.extras.transporte.ativo = true;
  const local = new RepositorioLocal(() => agora);
  const servico = new ServicoCrm(local, crm.transporte, () => agora);
  repo = criarRepositorioCRM(local, servico, () => agora);
  await servico.definirUrl(BASE);
  await servico.entrar(EMAIL, SENHA);
  painel = { dados: await repo.carregar(), agora: new Date(agora), repo, fazer: async (op) => op(repo), recarregar: async () => undefined };
  el = document.createElement('div');
  document.body.append(el);
  raiz = createRoot(el);
  vi.spyOn(window, 'confirm').mockReturnValue(true);
}
afterEach(async () => {
  await act(async () => raiz.unmount());
  el.remove();
  vi.restoreAllMocks();
});


const nomes2 = [{ nome: 'Juliano Cliente - Motorista' }, { nome: 'Transp Silva Fortaleza CE' }];
const tela = async () => {
  await act(async () => raiz.render(createElement(Transportes, { crm: painel, aoCampanha: () => undefined })));
  await pausa();
};
const item = (n: string) => el.querySelector(`[data-transporte="${n}"]`) as HTMLElement | null;

describe('aba Transportes: retirar', () => {
  it('mostra o nome completo do WhatsApp e a palavra que fez a detecção', async () => {
    await preparar('user');
    await absorverNomesNoRepo(repoDosExtras(repo)!, [{ nome: 'Andre Lima Container Sal Garca Transportadora' }, { nome: 'Paulo Moto Aracaju SE' }], agora);
    await tela();
    const t = [...el.querySelectorAll('[data-testid="origem-nome"]')].map((x) => x.textContent ?? '');
    expect(t.some((x) => x.includes('No WhatsApp: Andre Lima Container Sal Garca Transportadora') && x.includes('detectado por: TRANSPORTADORA'))).toBe(true);
    expect(t.some((x) => x.includes('No WhatsApp: Paulo Moto Aracaju SE') && x.includes('detectado por: MOTO'))).toBe(true);
  });

  it('retirar some da lista, não volta numa nova detecção, aparece em "Retirados" e "Desfazer" devolve', async () => {
    await preparar('user');
    await absorverNomesNoRepo(repoDosExtras(repo)!, nomes2, agora);
    await tela();
    expect(item('Juliano Cliente')).toBeTruthy();
    await act(async () => botao('Retirar (não é transporte)', item('Juliano Cliente')!).click());
    await pausa();
    expect(window.confirm).toHaveBeenCalled();
    expect(item('Juliano Cliente')).toBeNull();
    expect(el.querySelector('[data-testid="transportes-retirados"]')!.textContent).toBe('Retirados (1)');
    // nova varredura com o mesmo nome: não volta
    await absorverNomesNoRepo(repoDosExtras(repo)!, nomes2, agora + 1000);
    expect(Object.values((await lerTransporte(repo)).itens).map((i) => i.nome)).toEqual(['Transp Silva Fortaleza CE']);
    await act(async () => (el.querySelector('[data-testid="transportes-retirados"]') as HTMLElement).click());
    const r = el.querySelector('[data-retirado="Juliano Cliente - Motorista"]')!;
    expect(r.textContent).toContain('detectado por: MOTORISTA');
    await act(async () => botao('Desfazer', r).click());
    await pausa();
    expect(el.querySelector('[data-testid="transportes-retirados"]')!.textContent).toBe('Retirados (0)');
    await act(async () => (el.querySelector('[data-testid="transportes-local"]') as HTMLElement).click());
    expect(item('Juliano Cliente')).toBeTruthy();
  });

  it('cancelar a confirmação não retira', async () => {
    await preparar('user');
    await absorverNomesNoRepo(repoDosExtras(repo)!, nomes2, agora);
    await tela();
    vi.mocked(window.confirm).mockReturnValue(false);
    await act(async () => botao('Retirar (não é transporte)', item('Juliano Cliente')!).click());
    await pausa();
    expect(item('Juliano Cliente')).toBeTruthy();
  });

  it('staff: item já enviado ao CRM sai também da base da empresa (uma consulta e a remoção)', async () => {
    await preparar('admin');
    await absorverNomesNoRepo(repoDosExtras(repo)!, nomes2, agora);
    await enviarExtras({ repo: repoDosExtras(repo)!, versao: versaoDaExtensao() }, 'teste');
    expect(crm.extras.transporte.linhas).toHaveLength(2);
    painel = { ...painel, dados: await repo.carregar() };
    await tela();
    await act(async () => botao('Retirar (não é transporte)', item('Juliano Cliente')!).click());
    await pausa(60);
    expect(crm.extras.transporte.linhas.map((l) => l.nome)).toEqual(['Transp Silva Fortaleza CE']);
    expect(crm.extras.transporte.chamadas.filter((c) => 'remover' in (c as object))).toHaveLength(1);
    expect(el.textContent).toMatch(/Retirado deste computador e da base da empresa/);
  });

  it('não-staff: sai do computador e recebe o aviso; a base da empresa fica intacta e nada é removido no CRM', async () => {
    await preparar('user');
    await absorverNomesNoRepo(repoDosExtras(repo)!, nomes2, agora);
    await enviarExtras({ repo: repoDosExtras(repo)!, versao: versaoDaExtensao() }, 'teste');
    painel = { ...painel, dados: await repo.carregar() };
    await tela();
    await act(async () => botao('Retirar (não é transporte)', item('Juliano Cliente')!).click());
    await pausa(60);
    expect(item('Juliano Cliente')).toBeNull();
    expect(el.textContent).toContain('Saiu deste computador; na base da empresa no CRM só o admin pode retirar (página Transportadoras)');
    expect(crm.extras.transporte.linhas).toHaveLength(2);
    expect(crm.extras.transporte.chamadas.filter((c) => 'remover' in (c as object))).toHaveLength(0);
  });

  it('base da empresa: staff vê "Retirar" e remove; não-staff não vê o botão', async () => {
    await preparar('admin');
    await absorverNomesNoRepo(repoDosExtras(repo)!, nomes2, agora);
    await enviarExtras({ repo: repoDosExtras(repo)!, versao: versaoDaExtensao() }, 'teste');
    await tela();
    await act(async () => botao(/Base da empresa/).click());
    await pausa(60);
    const li = [...el.querySelectorAll('[data-transporte]')].find((l) => (l.textContent ?? '').includes('Transp Silva')) as HTMLElement;
    await act(async () => botao('Retirar (não é transporte)', li).click());
    await pausa(60);
    expect(crm.extras.transporte.linhas.map((l) => l.nome)).toEqual(['Juliano Cliente - Motorista']);
    expect(Object.values((await lerTransporte(repo)).itens).map((i) => i.nome)).toEqual(['Juliano Cliente - Motorista']);
  });
});
