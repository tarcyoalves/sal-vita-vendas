// Cópia diária do CRM no banco da Loja: o envio não consulta mais o banco do CRM, e cópia com mais
// de 24 h bloqueia (fail closed). Regras puras + varredura do código.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  ESPELHO_HISTORICO_DIAS, ESPELHO_RENOVAR_APOS_MS, ESPELHO_VALIDADE_MS, espelhoValido, idadeEspelho, lerMetaEspelho,
  mesclarEspelho, novaGeracao, precisaRenovarEspelho, type MetaEspelho,
} from '../server/lib/sales/espelhoCrmPuro';
import { SALES_SETTINGS_SCHEMAS } from '../shared/sales';
import { montarEntradaElegibilidade } from '../server/lib/sales/operacoesPuro';
import { avaliarElegibilidade } from '../server/lib/sales/elegibilidade';

const agora = new Date('2026-12-01T11:00:00Z');
const h = (n: number) => n * 3_600_000;
const meta = (idadeMs: number): MetaEspelho => ({ geracao: 1, em: new Date(agora.getTime() - idadeMs), suprimidos: 0, envios: 0 });

describe('validade da cópia', () => {
  it('vale até 24 h; depois bloqueia', () => {
    expect(ESPELHO_VALIDADE_MS).toBe(h(24));
    expect(espelhoValido(meta(h(1)), agora)).toBe(true);
    expect(espelhoValido(meta(h(24)), agora)).toBe(true);
    expect(espelhoValido(meta(h(24) + 1), agora)).toBe(false);
    expect(espelhoValido(meta(h(72)), agora)).toBe(false);
  });
  it('sem cópia, ou com data no futuro, bloqueia', () => {
    expect(espelhoValido(null, agora)).toBe(false);
    expect(espelhoValido(meta(-h(1)), agora)).toBe(false);
    expect(espelhoValido(meta(-60_000), agora)).toBe(true); // 1 min de relógio adiantado é tolerado
  });
  it('o ciclo renova depois de 20 h, antes de vencer', () => {
    expect(ESPELHO_RENOVAR_APOS_MS).toBeLessThan(ESPELHO_VALIDADE_MS);
    expect(precisaRenovarEspelho(null, agora)).toBe(true);
    expect(precisaRenovarEspelho(meta(h(19)), agora)).toBe(false);
    expect(precisaRenovarEspelho(meta(h(20)), agora)).toBe(true);
    expect(precisaRenovarEspelho(meta(-h(2)), agora)).toBe(true);
  });
  it('idade legível', () => {
    expect(idadeEspelho(null, agora)).toBe('sem cópia');
    expect(idadeEspelho(meta(h(26) + 5), agora)).toBe('26 h');
  });
});

describe('meta gravada em sales_settings', () => {
  it('lê o formato gravado', () => {
    const m = lerMetaEspelho({ geracao: 1795885048611123, em: '2026-12-01T10:00:00.000Z', suprimidos: 3, envios: 9 });
    expect(m).toEqual({ geracao: 1795885048611123, em: new Date('2026-12-01T10:00:00.000Z'), suprimidos: 3, envios: 9 });
  });
  it('formato estranho = sem cópia (bloqueia)', () => {
    for (const v of [null, undefined, 'x', [], {}, { geracao: '1', em: '2026-12-01T10:00:00Z' }, { geracao: 1.5, em: '2026-12-01T10:00:00Z' },
      { geracao: 0, em: '2026-12-01T10:00:00Z' }, { geracao: 1, em: 'ontem' }, { geracao: 1 }]) {
      expect(lerMetaEspelho(v), JSON.stringify(v)).toBeNull();
    }
  });
});

describe('montagem da cópia', () => {
  it('um registro por e-mail, minúsculo, com o envio mais recente', () => {
    const linhas = mesclarEspelho(
      [' Ana@Loja.com ', 'bia@x.com', 'ana@loja.com', ''],
      [{ email: 'ANA@loja.com', ms: 100 }, { email: 'ana@loja.com', ms: 300 }, { email: 'caio@y.com', ms: 50 }, { email: 'dani@z.com', ms: null }, { email: 'e@z.com', ms: 0 }],
    );
    expect(linhas).toEqual([
      { email: 'ana@loja.com', suprimido: true, ultimoEnvioMs: 300 },
      { email: 'bia@x.com', suprimido: true, ultimoEnvioMs: null },
      { email: 'caio@y.com', suprimido: false, ultimoEnvioMs: 50 },
    ]);
  });
  it('geração cresce com o tempo e cabe num inteiro seguro', () => {
    const a = novaGeracao(agora, 0.999);
    const b = novaGeracao(new Date(agora.getTime() + 1), 0);
    expect(b).toBeGreaterThan(a);
    expect(Number.isSafeInteger(a)).toBe(true);
  });
  it('o histórico copiado cobre o maior intervalo mínimo aceito mais a idade máxima da cópia', () => {
    const maxHoras = (SALES_SETTINGS_SCHEMAS.limites.shape.intervaloMinHoras as unknown as { maxValue: number }).maxValue;
    expect(ESPELHO_HISTORICO_DIAS * 24).toBeGreaterThanOrEqual(maxHoras + 24);
  });
});

describe('bloqueio continua: consulta indisponível nega', () => {
  it('supressão do CRM null (cópia vencida) = inelegível por supressao_indisponivel', () => {
    const src = readFileSync('server/lib/sales/elegibilidade.ts', 'utf8');
    expect(src).toMatch(/e\.supressao\.crm === null\) motivos\.push\('supressao_indisponivel'\)/);
    expect(typeof montarEntradaElegibilidade).toBe('function');
    expect(typeof avaliarElegibilidade).toBe('function');
  });
  it('histórico null (cópia vencida) = autorização recusada', () => {
    const src = readFileSync('server/lib/sales/hermes.ts', 'utf8');
    expect(src).toMatch(/if \(ultimo === null\) return \{ ok: false, codigo: 'historico_indisponivel'/);
    expect(src).toMatch(/const suprimidos = crm && premium \? new Set\(\[\.\.\.crm, \.\.\.premium\]\) : null;/);
  });
});

describe('o envio não consulta mais o banco do CRM', () => {
  const consultas = readFileSync('server/lib/sales/consultas.ts', 'utf8');
  it('consultas.ts não importa o banco do CRM', () => {
    expect(consultas).not.toMatch(/from '\.\.\/\.\.\/db'/);
    expect(consultas).not.toMatch(/crmDb/);
  });
  it('supressão e histórico do CRM leem a cópia e exigem cópia válida', () => {
    const sup = consultas.slice(consultas.indexOf('export async function suprimidosCrm'), consultas.indexOf('export async function supressaoEmLote'));
    expect(sup).toMatch(/geracaoValida\(\)/);
    expect(sup).toMatch(/if \(geracao === null\) \{[\s\S]*?return null;/);
    expect(sup).toMatch(/FROM sales_crm_espelho/);
    const hist = consultas.slice(consultas.indexOf('export async function ultimoEnvioMarketing'));
    expect(hist).toMatch(/if \(geracao === null\) \{[\s\S]*?return null;/);
    expect(hist).toMatch(/FROM sales_crm_espelho/);
  });
  it('só espelhoCrm.ts (cópia diária) e a saída de tarefas do ciclo tocam o banco do CRM', () => {
    const { readdirSync } = require('node:fs') as typeof import('node:fs');
    const comCrm = readdirSync('server/lib/sales').filter((f: string) => f.endsWith('.ts'))
      .filter((f: string) => /from '\.\.\/\.\.\/db'/.test(readFileSync(`server/lib/sales/${f}`, 'utf8')));
    expect(comCrm.sort()).toEqual(['ciclo.ts', 'espelhoCrm.ts']);
  });
  it('o ciclo renova a cópia antes de qualquer outro passo', () => {
    const ciclo = readFileSync('server/lib/sales/ciclo.ts', 'utf8');
    const passos = [...ciclo.matchAll(/await passo\('([a-z_]+)'/g)].map((m) => m[1]);
    expect(passos[0]).toBe('espelho_crm');
  });
  it('a cópia só vira vigente completa e mais nova que a atual', () => {
    const esp = readFileSync('server/lib/sales/espelhoCrm.ts', 'utf8');
    expect(esp).toMatch(/WHERE \(SELECT count\(\*\) FROM sales_crm_espelho WHERE geracao = \$\{geracao\}::bigint\) = \$\{linhas\.length\}/);
    expect(esp).toMatch(/< \$\{geracao\}::bigint\s+RETURNING key/);
  });
});
