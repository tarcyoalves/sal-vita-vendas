import { describe, it, expect, vi, beforeEach } from 'vitest';

// Banco falso em memória: só a linha de app_settings que o router usa.
const store = vi.hoisted(() => {
  process.env.JWT_SECRET = 'teste-jwt-secret-apenas-para-vitest-0123456789';
  return { value: null as string | null };
});
vi.mock('../server/db', () => ({
  db: {
    select: () => ({ from: () => ({ where: async () => (store.value === null ? [] : [{ value: store.value }]) }) }),
    insert: () => ({ values: (v: { value: string }) => ({ onConflictDoUpdate: async () => { store.value = v.value; } }) }),
  },
}));

import { zapFreteRouter } from '../server/routers/zapFrete';
import { arredondar2, calcularFrete, tabelaFreteInput, tabelaFreteSchema } from '../server/lib/zapFrete';

// Todos os números abaixo são FICTÍCIOS: o repositório é público.
const base = {
  prazos: [{ id: 'a', rotulo: 'Prazo A', fator: 0.9 }, { id: 'b', rotulo: 'Prazo B', fator: 1 }],
  prazoPadrao: 'a',
  adicionais: [{ id: 'base', rotulo: 'Base', valorPorTonelada: 0 }, { id: 'extra', rotulo: 'Extra', valorPorTonelada: 10 }],
  embalagens: [{ id: 's20', rotulo: 'Saco 20 kg', pesoKg: 20 }],
};

const chamador = (role: string | null) =>
  zapFreteRouter.createCaller({ user: role ? { id: 1, email: 'a@b.c', name: 'Ana', role, mustChangePassword: false } : null, req: { headers: {} }, res: {} } as never);

beforeEach(() => { store.value = null; });

describe('validação da tabela de frete', () => {
  it('aceita a tabela válida', () => expect(tabelaFreteInput.safeParse(base).success).toBe(true));
  it('rejeita campo desconhecido (strict)', () => {
    expect(tabelaFreteInput.safeParse({ ...base, extra: 1 }).success).toBe(false);
    expect(tabelaFreteInput.safeParse({ ...base, prazos: [{ ...base.prazos[0], x: 1 }], prazoPadrao: 'a' }).success).toBe(false);
  });
  it('limites de fator', () => {
    const com = (fator: number) => tabelaFreteInput.safeParse({ ...base, prazos: [{ id: 'a', rotulo: 'A', fator }] }).success;
    expect(com(0)).toBe(false);
    expect(com(1.01)).toBe(false);
    expect(com(0.12345)).toBe(false);
    expect(com(0.1234)).toBe(true);
    expect(com(1)).toBe(true);
  });
  it('limites de adicional, peso, rótulo, id e quantidades', () => {
    const ad = (valorPorTonelada: number) => tabelaFreteInput.safeParse({ ...base, adicionais: [{ id: 'x', rotulo: 'X', valorPorTonelada }] }).success;
    expect(ad(-1)).toBe(false);
    expect(ad(1.234)).toBe(false);
    expect(ad(1.23)).toBe(true);
    const peso = (pesoKg: number) => tabelaFreteInput.safeParse({ ...base, embalagens: [{ id: 'x', rotulo: 'X', pesoKg }] }).success;
    expect(peso(0)).toBe(false);
    expect(peso(5001)).toBe(false);
    expect(peso(5000)).toBe(true);
    expect(tabelaFreteInput.safeParse({ ...base, embalagens: [{ id: 'x', rotulo: 'x'.repeat(41), pesoKg: 1 }] }).success).toBe(false);
    expect(tabelaFreteInput.safeParse({ ...base, embalagens: [{ id: 'x'.repeat(21), rotulo: 'X', pesoKg: 1 }] }).success).toBe(false);
    const muitos = (n: number, mk: (i: number) => object) => Array.from({ length: n }, (_, i) => mk(i));
    expect(tabelaFreteInput.safeParse({ ...base, adicionais: muitos(7, (i) => ({ id: `c${i}`, rotulo: 'C', valorPorTonelada: 0 })) }).success).toBe(false);
    expect(tabelaFreteInput.safeParse({ ...base, embalagens: muitos(11, (i) => ({ id: `e${i}`, rotulo: 'E', pesoKg: 1 })) }).success).toBe(false);
    expect(tabelaFreteInput.safeParse({ ...base, prazos: [] }).success).toBe(false);
  });
  it('ids únicos e prazoPadrao existente', () => {
    expect(tabelaFreteInput.safeParse({ ...base, prazos: [base.prazos[0], base.prazos[0]] }).success).toBe(false);
    expect(tabelaFreteInput.safeParse({ ...base, adicionais: [base.adicionais[0], base.adicionais[0]] }).success).toBe(false);
    expect(tabelaFreteInput.safeParse({ ...base, embalagens: [base.embalagens[0], base.embalagens[0]] }).success).toBe(false);
    expect(tabelaFreteInput.safeParse({ ...base, prazoPadrao: 'zzz' }).success).toBe(false);
  });
});

describe('permissões do router', () => {
  it('sem login: nada', async () => {
    await expect(chamador(null).obter()).rejects.toThrow();
  });
  it('sem tabela salva, obter devolve a tabela inicial válida (21 dias padrão, 3 cenários separados, 4 embalagens)', async () => {
    const t = await chamador('user').obter();
    expect(tabelaFreteSchema.safeParse(t).success).toBe(true);
    expect(t?.prazoPadrao).toBe('p21');
    expect(t?.adicionais.map((a) => a.id)).toEqual(['batida', 'paletizada', 'descarga']);
    expect(t?.embalagens).toHaveLength(4);
  });
  it('a tabela salva pelo admin prevalece sobre a inicial', async () => {
    await chamador('admin').salvar(base);
    expect((await chamador('user').obter())?.prazoPadrao).toBe('a');
  });
  it('atendente obtém mas não salva', async () => {
    await chamador('admin').salvar(base);
    const lida = await chamador('user').obter();
    expect(lida?.prazoPadrao).toBe('a');
    await expect(chamador('user').salvar(base)).rejects.toThrow();
  });
  it('gerente salva; servidor preenche autor e data', async () => {
    const r = await chamador('manager').salvar(base);
    expect(r.atualizadoPor).toBe('Ana');
    expect(Number.isNaN(Date.parse(r.atualizadoEm))).toBe(false);
    expect(await chamador('manager').obter()).toEqual(r);
  });
  it('salvar recusa entrada inválida e não grava', async () => {
    await expect(chamador('admin').salvar({ ...base, prazoPadrao: 'zzz' })).rejects.toThrow();
    expect(store.value).toBeNull();
  });
  it('JSON corrompido no banco: volta a tabela inicial (o atendente nunca fica sem frete)', async () => {
    store.value = '{nao e json';
    expect((await chamador('user').obter())?.prazoPadrao).toBe('p21');
  });
});

describe('calcularFrete', () => {
  it('conta do prazo padrão: 300 / 0,9 = 333,33 por t; saco de 20 kg = 6,67', () => {
    const r = calcularFrete(300, base, 'a');
    const c0 = r!.cenarios[0];
    expect(arredondar2(c0.porTonelada)).toBe(333.33);
    expect(arredondar2(c0.porEmbalagem[0].valor)).toBe(6.67);
  });
  it('cenários são separados, nunca somados', () => {
    const r = calcularFrete(300, base, 'a')!;
    expect(r.cenarios).toHaveLength(2);
    expect(arredondar2(r.cenarios[1].porTonelada)).toBe(344.44); // (300 + 10) / 0,9
    expect(r.cenarios[0].porTonelada).toBeCloseTo(300 / 0.9, 9);
  });
  it('prazo com fator 1 não altera; prazo desconhecido cai no padrão', () => {
    expect(calcularFrete(300, base, 'b')!.cenarios[0].porTonelada).toBe(300);
    expect(calcularFrete(300, base, 'nao-existe')!.prazoId).toBe('a');
    expect(calcularFrete(300, base)!.prazoId).toBe('a');
  });
  it('frete inválido devolve null', () => {
    expect(calcularFrete(NaN, base, 'a')).toBeNull();
    expect(calcularFrete(-1, base, 'a')).toBeNull();
  });
  it('arredonda meio para cima só na exibição', () => {
    expect(arredondar2(1.005)).toBe(1.01);
    expect(arredondar2(2.675)).toBe(2.68);
  });
});
