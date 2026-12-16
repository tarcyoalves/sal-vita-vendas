// 0.7.95: a conta do frete (regra pura) com números FICTÍCIOS. O repositório é público: nenhum valor de negócio aqui.

import { describe, expect, it } from 'vitest';
import { calcularFrete, emCentavos, formatarBRL, lerValorBR, prazoEscolhido, tabelaFreteDoServidor, type TabelaFrete } from '../src/shared/frete';

const TABELA: TabelaFrete = {
  prazos: [
    { id: 'p1', rotulo: 'Prazo A', fator: 0.8 },
    { id: 'p2', rotulo: 'Prazo B', fator: 0.9 },
    { id: 'p3', rotulo: 'À vista', fator: 1 },
  ],
  prazoPadrao: 'p2',
  adicionais: [
    { id: 'batida', rotulo: 'Carga batida', valorPorTonelada: 0 },
    { id: 'paletizada', rotulo: 'Paletizada', valorPorTonelada: 10 },
    { id: 'descarga', rotulo: 'Descarga', valorPorTonelada: 25 },
  ],
  embalagens: [
    { id: 'e1', rotulo: 'Saco 10 kg', pesoKg: 10 },
    { id: 'e2', rotulo: 'Fardo 40 kg', pesoKg: 40 },
  ],
  atualizadoEm: '2026-12-01T12:00:00.000Z',
  atualizadoPor: 'Admin fictício',
};

describe('calcularFrete', () => {
  it('(motorista + adicional) / fator, e por embalagem = por tonelada x peso / 1000', () => {
    const r = calcularFrete(TABELA, 100, 'p2')!;
    expect(r.prazo.id).toBe('p2');
    const batida = r.cenarios[0];
    expect(batida.porTonelada).toBeCloseTo(100 / 0.9, 10);
    expect(batida.embalagens[0].valor).toBeCloseTo((100 / 0.9) * 0.01, 10);
    expect(batida.embalagens[1].valor).toBeCloseTo((100 / 0.9) * 0.04, 10);
  });

  it('os cenários são separados: cada um usa só o adicional dele, nunca a soma', () => {
    const r = calcularFrete(TABELA, 90, 'p2')!;
    expect(r.cenarios.map((c) => c.id)).toEqual(['batida', 'paletizada', 'descarga']);
    expect(r.cenarios.map((c) => c.porTonelada)).toEqual([(90 + 0) / 0.9, (90 + 10) / 0.9, (90 + 25) / 0.9]);
    const somado = (90 + 10 + 25) / 0.9;
    expect(r.cenarios.some((c) => c.porTonelada === somado)).toBe(false);
  });

  it('trocar o prazo muda o fator; prazo desconhecido cai no padrão; sem padrão, no primeiro', () => {
    expect(calcularFrete(TABELA, 80, 'p1')!.cenarios[0].porTonelada).toBeCloseTo(100, 10);
    expect(calcularFrete(TABELA, 80, 'p3')!.cenarios[0].porTonelada).toBe(80);
    expect(calcularFrete(TABELA, 80, 'sumiu')!.prazo.id).toBe('p2');
    expect(calcularFrete(TABELA, 80)!.prazo.id).toBe('p2');
    expect(prazoEscolhido({ ...TABELA, prazoPadrao: 'x' }, 'y')!.id).toBe('p1');
  });

  it('frete do motorista inválido (NaN, negativo) ou tabela sem prazo: null; zero é válido', () => {
    expect(calcularFrete(TABELA, Number.NaN)).toBeNull();
    expect(calcularFrete(TABELA, -1)).toBeNull();
    expect(calcularFrete({ ...TABELA, prazos: [] }, 100)).toBeNull();
    expect(calcularFrete(TABELA, 0)!.cenarios[1].porTonelada).toBeCloseTo(10 / 0.9, 10);
  });

  it('não arredonda na conta: só na exibição', () => {
    const v = calcularFrete(TABELA, 100, 'p2')!.cenarios[0].porTonelada;
    expect(v).not.toBe(111.11);
    expect(formatarBRL(v)).toBe('R$ 111,11');
  });
});

describe('formatarBRL e emCentavos', () => {
  it('sempre 2 casas, milhar com ponto, vírgula nos centavos', () => {
    expect(formatarBRL(0)).toBe('R$ 0,00');
    expect(formatarBRL(5)).toBe('R$ 5,00');
    expect(formatarBRL(1234.5)).toBe('R$ 1.234,50');
    expect(formatarBRL(1234567.891)).toBe('R$ 1.234.567,89');
    expect(formatarBRL(12.3, true)).toBe('12,30');
    expect(formatarBRL(Number.NaN)).toBe('-');
  });
  it('meio para cima (centavos)', () => {
    expect(emCentavos(1.005)).toBe(101);
    expect(formatarBRL(2.675)).toBe('R$ 2,68');
    expect(formatarBRL(0.004)).toBe('R$ 0,00');
    expect(formatarBRL(0.005)).toBe('R$ 0,01');
  });
});

describe('lerValorBR', () => {
  it('aceita vírgula e ponto, milhar e "R$"', () => {
    expect(lerValorBR('300')).toBe(300);
    expect(lerValorBR('300,5')).toBe(300.5);
    expect(lerValorBR('300,50')).toBe(300.5);
    expect(lerValorBR('1.234,56')).toBe(1234.56);
    expect(lerValorBR('R$ 300,00')).toBe(300);
    expect(lerValorBR('300.5')).toBe(300.5);
    expect(lerValorBR('1.234')).toBe(1234);
  });
  it('rejeita vazio, texto, negativo e dois separadores decimais', () => {
    for (const t of ['', '  ', 'abc', '-5', '1,2,3', '12a', ',', '.']) expect(lerValorBR(t), t).toBeNull();
  });
});

describe('tabelaFreteDoServidor', () => {
  const bruto = () => JSON.parse(JSON.stringify(TABELA)) as Record<string, unknown>;
  it('aceita a tabela do contrato (data pode vir como Date)', () => {
    const t = tabelaFreteDoServidor({ ...bruto(), atualizadoEm: new Date('2026-12-01T12:00:00Z') })!;
    expect(t.atualizadoEm).toBe('2026-12-01T12:00:00.000Z');
    expect(t.prazos).toHaveLength(3);
    expect(t.adicionais[2].valorPorTonelada).toBe(25);
  });
  it('descarta item mal formado e corrige prazo padrão inexistente', () => {
    const b = bruto();
    (b.prazos as unknown[]).push({ id: 'ruim', rotulo: 'x', fator: 1.5 }, { id: 'ruim2', rotulo: 'x', fator: 0 });
    b.prazoPadrao = 'nao-existe';
    const t = tabelaFreteDoServidor(b)!;
    expect(t.prazos.map((p) => p.id)).toEqual(['p1', 'p2', 'p3']);
    expect(t.prazoPadrao).toBe('p1');
  });
  it('fora do contrato: undefined', () => {
    expect(tabelaFreteDoServidor(null)).toBeUndefined();
    expect(tabelaFreteDoServidor('x')).toBeUndefined();
    expect(tabelaFreteDoServidor({ ...bruto(), embalagens: [] })).toBeUndefined();
    expect(tabelaFreteDoServidor({ ...bruto(), prazos: 'a' })).toBeUndefined();
  });
});
