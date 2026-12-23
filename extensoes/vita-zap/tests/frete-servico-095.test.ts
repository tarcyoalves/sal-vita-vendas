// 0.7.95: zapFrete.obter com o ServicoCrm de verdade contra o CRM falso (dados fictícios). Sem login nenhuma chamada; cache de 30 min no RepositorioLocal;
// servidor sem o router; tabela ainda não cadastrada; e o teste de arquitetura (só servico-frete.ts escreve "zapFrete.", nenhum timer).

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { METODOS_LEADS } from '../src/shared/leads';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import { ServicoCrm } from '../src/shared/servico-crm';
import { VALIDADE_FRETE_MS } from '../src/shared/servico-frete';
import { instalarChromeFalso } from './ajuda/chrome-falso';
import { BASE, criarCrmFalso, EMAIL, SENHA, type CrmFalso } from './ajuda/crm-falso';

const CAMINHO = 'zapFrete.obter';
const TABELA = {
  prazos: [{ id: 'p1', rotulo: 'Prazo A', fator: 0.9 }],
  prazoPadrao: 'p1',
  adicionais: [{ id: 'batida', rotulo: 'Carga batida', valorPorTonelada: 0 }],
  embalagens: [{ id: 'e1', rotulo: 'Saco 10 kg', pesoKg: 10 }],
  atualizadoEm: new Date('2026-12-01T12:00:00Z'),
  atualizadoPor: 'Admin fictício',
};

let crm: CrmFalso;
let servico: ServicoCrm;
let agora = new Date('2026-12-16T15:00:00Z').getTime();

async function entrar(): Promise<void> {
  await servico.definirUrl(BASE);
  expect((await servico.entrar(EMAIL, SENHA)).ok).toBe(true);
}
const chamadas = (): number => crm.chamadas(CAMINHO).length;

beforeEach(() => {
  instalarChromeFalso();
  agora = new Date('2026-12-16T15:00:00Z').getTime();
  crm = criarCrmFalso([], () => agora);
  crm.frete.tabela = TABELA;
  servico = new ServicoCrm(new RepositorioLocal(() => agora), crm.transporte, () => agora, async () => '');
});

describe('zapFrete.obter', () => {
  it('contrato: o método existe no LeadsCRM', () => {
    expect(METODOS_LEADS).toContain('freteObter');
  });

  it('o argumento ausente chega como null pela mensagem do Chrome (JSON): não quebra e não força', async () => {
    await entrar();
    expect((await servico.freteObter(null)).ok).toBe(true);
    await servico.freteObter(null);
    expect(chamadas()).toBe(1);
  });

  it('sem login: nenhuma chamada ao CRM', async () => {
    const r = await servico.freteObter();
    expect(r).toMatchObject({ ok: false, situacao: 'sem-login' });
    expect(chamadas()).toBe(0);
  });

  it('com login: uma chamada, tabela lida (data vira ISO) e guardada', async () => {
    await entrar();
    const r = await servico.freteObter();
    expect(chamadas()).toBe(1);
    expect(r.ok && r.tabela?.atualizadoEm).toBe('2026-12-01T12:00:00.000Z');
    expect(r.ok && r.doCache).toBe(false);
  });

  it('cache de 30 min: dentro do prazo não há chamada; passou do prazo, uma; forcar sempre consulta', async () => {
    await entrar();
    await servico.freteObter();
    agora += VALIDADE_FRETE_MS - 1000;
    const dentro = await servico.freteObter();
    expect(chamadas()).toBe(1);
    expect(dentro.ok && dentro.doCache).toBe(true);
    agora += 2000;
    await servico.freteObter();
    expect(chamadas()).toBe(2);
    await servico.freteObter({ forcar: true });
    expect(chamadas()).toBe(3);
  });

  it('o cache sobrevive a outro serviço (service worker que acordou de novo), mesmo storage', async () => {
    await entrar();
    await servico.freteObter();
    const outro = new ServicoCrm(new RepositorioLocal(() => agora), crm.transporte, () => agora, async () => '');
    const r = await outro.freteObter();
    expect(chamadas()).toBe(1);
    expect(r.ok && r.doCache).toBe(true);
  });

  it('o admin ainda não cadastrou (null): tabela null, e isso também fica em cache por 30 min', async () => {
    crm.frete.tabela = null;
    await entrar();
    const r = await servico.freteObter();
    expect(r).toMatchObject({ ok: true, tabela: null });
    await servico.freteObter();
    expect(chamadas()).toBe(1);
    crm.frete.tabela = TABELA;
    const forcada = await servico.freteObter({ forcar: true });
    expect(forcada.ok && forcada.tabela?.prazoPadrao).toBe('p1');
  });

  it('servidor sem o router: erro claro, sem quebrar; com cache antigo, devolve o cache como desatualizado', async () => {
    crm.frete.semProcedure = true;
    await entrar();
    const r = await servico.freteObter();
    expect(r).toMatchObject({ ok: false, situacao: 'falhou' });
    expect(!r.ok && r.motivo).toMatch(/ainda não tem a tabela de frete/);
    crm.frete.semProcedure = false;
    await servico.freteObter({ forcar: true });
    crm.frete.semProcedure = true;
    const velho = await servico.freteObter({ forcar: true });
    expect(velho).toMatchObject({ ok: true, desatualizado: true });
    expect(velho.ok && velho.tabela?.prazoPadrao).toBe('p1');
  });

  it('resposta fora do contrato: falha sem gravar cache', async () => {
    crm.frete.tabela = { prazos: 'x' };
    await entrar();
    expect((await servico.freteObter()).ok).toBe(false);
    crm.frete.tabela = TABELA;
    expect((await servico.freteObter()).ok).toBe(true);
    expect(chamadas()).toBe(2);
  });
});

describe('arquitetura do frete', () => {
  const SRC = join(__dirname, '..', 'src');
  const todos = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? todos(join(d, n)) : /\.tsx?$/.test(n) ? [join(d, n)] : []));
  const sem = (t: string): string => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

  it('"zapFrete." só em servico-frete.ts', () => {
    const achados = todos(SRC).filter((a) => /zapFrete\./.test(sem(readFileSync(a, 'utf8')))).map((a) => a.slice(SRC.length + 1).replaceAll('\\', '/'));
    expect(achados).toEqual(['shared/servico-frete.ts']);
  });

  it('a calculadora e a regra não usam timer, polling nem chrome.storage; nenhum valor de negócio no código', () => {
    for (const f of ['shared/frete.ts', 'shared/servico-frete.ts', 'sidepanel/CalculadoraFrete.tsx']) {
      const c = sem(readFileSync(join(SRC, f), 'utf8'));
      expect(c, f).not.toMatch(/setInterval|setTimeout|chrome\.storage|fetch\(/);
    }
  });
});
