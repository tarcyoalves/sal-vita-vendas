// Lógica pura do follow-up (F3) e da inteligência de vendas (F4) da ponte Hermes. Sem banco.
import { describe, expect, it } from 'vitest';
import {
  TAG_FU, TAG_FU_FIM, decidirResultado, dentroDaJanela, followupEncerrado, resultadoBodySchema, simulacaoFollowup,
  tarefaGrande, tentativaDevida, tentativasFeitas, type TarefaFollowup,
} from '../server/lib/hermes/followup';
import {
  analisarClientes, candidatosTarefa, chaveRecompra, diaDe, gerarTarefasBodySchema, itemRelatorio, parados, recompraAtrasada,
  simulacaoRecompra, type PedidoFaturado,
} from '../server/lib/hermes/vendas';

const DIA = 86_400_000;
// 2026-12-15 é terça. 12:00 UTC = 09:00 em Fortaleza.
const TER_9H = new Date('2026-12-15T12:00:00.000Z');

describe('janela de horário (America/Fortaleza, dia útil 8h–18h)', () => {
  it('dentro: terça 9h; limites 8h00 sim, 18h00 não', () => {
    expect(dentroDaJanela(TER_9H)).toBe(true);
    expect(dentroDaJanela(new Date('2026-12-15T11:00:00Z'))).toBe(true); // 08:00
    expect(dentroDaJanela(new Date('2026-12-15T10:59:59Z'))).toBe(false); // 07:59
    expect(dentroDaJanela(new Date('2026-12-15T20:59:59Z'))).toBe(true); // 17:59
    expect(dentroDaJanela(new Date('2026-12-15T21:00:00Z'))).toBe(false); // 18:00
  });
  it('fim de semana fora; usa o dia local (sexta 22h local = sábado UTC)', () => {
    expect(dentroDaJanela(new Date('2026-12-19T15:00:00Z'))).toBe(false); // sábado
    expect(dentroDaJanela(new Date('2026-12-20T15:00:00Z'))).toBe(false); // domingo
    expect(dentroDaJanela(new Date('2026-12-18T15:00:00Z'))).toBe(true); // sexta 12h
    expect(dentroDaJanela(new Date('2026-12-19T01:00:00Z'))).toBe(false); // sexta 22h local
    expect(dentroDaJanela(new Date('2026-12-21T02:00:00Z'))).toBe(false); // domingo 23h local
  });
});

const tarefa = (o: Partial<TarefaFollowup> & { dias: number }): TarefaFollowup => ({
  id: 1, titulo: 'Orçamento - Padaria X', tags: ['hermes', 'hermes-tarefa'], hotLead: false,
  criadoEm: new Date(TER_9H.getTime() - o.dias * DIA), ...o,
});

describe('follow-up: 2 tentativas (+2 d e +5 d)', () => {
  it('antes de 2 dias nada; a partir de 2 dias tentativa 1', () => {
    expect(tentativaDevida(tarefa({ dias: 1.9 }), TER_9H)).toBeNull();
    expect(tentativaDevida(tarefa({ dias: 2 }), TER_9H)).toBe(1);
  });
  it('com a 1 feita, só devida a partir de 5 dias; depois da 2 nunca mais', () => {
    const fu1 = ['hermes', 'hermes-tarefa', TAG_FU(1)];
    expect(tentativaDevida(tarefa({ dias: 4, tags: fu1 }), TER_9H)).toBeNull();
    expect(tentativaDevida(tarefa({ dias: 5, tags: fu1 }), TER_9H)).toBe(2);
    expect(tentativaDevida(tarefa({ dias: 30, tags: [...fu1, TAG_FU(2)] }), TER_9H)).toBeNull();
  });
  it('encerrada (respondeu/perda) e grande (≥30 t) nunca entram', () => {
    expect(tentativaDevida(tarefa({ dias: 9, tags: ['hermes-tarefa', TAG_FU_FIM] }), TER_9H)).toBeNull();
    expect(tentativaDevida(tarefa({ dias: 9, tags: ['hermes-tarefa', 'perda-preco'] }), TER_9H)).toBeNull();
    expect(tentativaDevida(tarefa({ dias: 9, hotLead: true }), TER_9H)).toBeNull();
    expect(tentativaDevida(tarefa({ dias: 9, titulo: '[≥30 t] 45 t Orçamento - X' }), TER_9H)).toBeNull();
    expect(tarefaGrande({ titulo: 'Orçamento - X', hotLead: false })).toBe(false);
    expect(followupEncerrado(['hermes'])).toBe(false);
  });
  it('contagem de tentativas pelas tags', () => {
    expect(tentativasFeitas(['x'])).toBe(0);
    expect(tentativasFeitas([TAG_FU(1)])).toBe(1);
    expect(tentativasFeitas([TAG_FU(1), TAG_FU(2)])).toBe(2);
  });
});

describe('resultado do follow-up', () => {
  it('1ª tentativa sem resposta: conta, não fecha', () => {
    const d = decidirResultado(['hermes-tarefa'], { tentativa: 1, enviado: true, resposta_cliente: false }, TER_9H);
    expect(d).toMatchObject({ tipo: 'registrar', tags: [TAG_FU(1)], fechar: null });
  });
  it('2ª sem resposta fecha como sem_resposta (motivo de perda)', () => {
    const d = decidirResultado(['hermes-tarefa', TAG_FU(1)], { tentativa: 2, enviado: true }, TER_9H);
    expect(d).toMatchObject({ tipo: 'registrar', fechar: 'sem_resposta' });
    if (d.tipo === 'registrar') expect(d.tags).toEqual(expect.arrayContaining([TAG_FU(2), TAG_FU_FIM, 'perda-sem_resposta']));
  });
  it('cliente respondeu: encerra o follow-up sem perda', () => {
    const d = decidirResultado(['hermes-tarefa'], { tentativa: 1, enviado: true, resposta_cliente: true }, TER_9H);
    expect(d).toMatchObject({ tipo: 'registrar', fechar: null });
    if (d.tipo === 'registrar') expect(d.tags).toContain(TAG_FU_FIM);
  });
  it('motivo_perda informado fecha com o motivo', () => {
    const d = decidirResultado(['hermes-tarefa'], { tentativa: 1, enviado: true, motivo_perda: 'preco' }, TER_9H);
    expect(d).toMatchObject({ fechar: 'preco' });
    if (d.tipo === 'registrar') expect(d.tags).toContain('perda-preco');
  });
  it('envio que falhou não conta tentativa', () => {
    const d = decidirResultado(['hermes-tarefa'], { tentativa: 1, enviado: false }, TER_9H);
    expect(d).toMatchObject({ tipo: 'registrar', tags: [], fechar: null });
  });
  it('tentativa fora de ordem ou repetida é recusada', () => {
    expect(decidirResultado(['x'], { tentativa: 2, enviado: true }, TER_9H)).toEqual({ tipo: 'ordem_invalida', esperada: 1 });
    expect(decidirResultado([TAG_FU(1)], { tentativa: 1, enviado: true }, TER_9H)).toEqual({ tipo: 'ordem_invalida', esperada: 2 });
    expect(decidirResultado([TAG_FU(1), TAG_FU(2)], { tentativa: 2, enviado: true }, TER_9H)).toEqual({ tipo: 'ordem_invalida', esperada: null });
  });
  it('validação do corpo (strict, tentativa 1|2, motivo no enum)', () => {
    expect(resultadoBodySchema.safeParse({ tentativa: 1, enviado: true }).success).toBe(true);
    expect(resultadoBodySchema.safeParse({ tentativa: 3, enviado: true }).success).toBe(false);
    expect(resultadoBodySchema.safeParse({ tentativa: 1 }).success).toBe(false);
    expect(resultadoBodySchema.safeParse({ tentativa: 1, enviado: true, motivo_perda: 'xyz' }).success).toBe(false);
    expect(resultadoBodySchema.safeParse({ tentativa: 1, enviado: true, extra: 1 }).success).toBe(false);
  });
});

describe('modo simulação', () => {
  it('só HERMES_FOLLOWUP_ATIVO=1 liga; HERMES_RECOMPRA_CRIAR=1 liga a criação', () => {
    expect(simulacaoFollowup({})).toBe(true);
    expect(simulacaoFollowup({ HERMES_FOLLOWUP_ATIVO: '0' })).toBe(true);
    expect(simulacaoFollowup({ HERMES_FOLLOWUP_ATIVO: '1' })).toBe(false);
    expect(simulacaoRecompra({})).toBe(true);
    expect(simulacaoRecompra({ HERMES_RECOMPRA_CRIAR: 'sim' })).toBe(true);
    expect(simulacaoRecompra({ HERMES_RECOMPRA_CRIAR: '1' })).toBe(false);
  });
});

// ── F4 ──
const HOJE = new Date('2026-12-15T12:00:00Z');
const dia = (n: number) => new Date(HOJE.getTime() - n * DIA).toISOString().slice(0, 10);
const ped = (doc: string, diasAtras: number, t: number, nome = 'Cli ' + doc.slice(-2)): PedidoFaturado => ({ doc, data: dia(diasAtras), toneladas: t, nome, cidade: 'Mossoró', uf: 'RN' });
const achar = (cs: ReturnType<typeof analisarClientes>, fim: string) => cs.find((c) => c.doc.endsWith(fim))!;

describe('ciclo, atraso e parado', () => {
  const A = '11111111000101', B = '22222222000102', C = '33333333000103';
  const cs = analisarClientes([
    // A: compra a cada 20 dias; última há 40 dias → atraso 40 > 1,5×20 → atrasada, não parada
    ped(A, 100, 10), ped(A, 80, 10), ped(A, 60, 10), ped(A, 40, 10),
    // B: ciclo 30 dias, última há 100 → parada (e atrasada)
    ped(B, 160, 5), ped(B, 130, 5), ped(B, 100, 5),
    // C: uma compra só há 10 dias → sem ciclo
    ped(C, 10, 2),
  ], HOJE);
  it('ciclo médio com ≥2 compras; sem ciclo com 1', () => {
    expect(achar(cs, '0101').ciclo_dias).toBe(20);
    expect(achar(cs, '0102').ciclo_dias).toBe(30);
    expect(achar(cs, '0103').ciclo_dias).toBeNull();
  });
  it('atraso = dias desde a última; atrasada só se > 1,5×ciclo', () => {
    expect(achar(cs, '0101')).toMatchObject({ dias_sem_comprar: 40, recompra_atrasada: true, parado: false });
    expect(achar(cs, '0103')).toMatchObject({ dias_sem_comprar: 10, recompra_atrasada: false, parado: false });
    // ciclo 20 dias ⇒ limite 30: atraso 30 não, 31 sim
    expect(analisarClientes([ped('44444444000104', 50, 1), ped('44444444000104', 30, 1)], HOJE)[0]!.recompra_atrasada).toBe(false);
    expect(analisarClientes([ped('44444444000104', 51, 1), ped('44444444000104', 31, 1)], HOJE)[0]!.recompra_atrasada).toBe(true);
  });
  it('parado: > 90 dias (90 não, 91 sim)', () => {
    expect(achar(cs, '0102').parado).toBe(true);
    expect(analisarClientes([ped('88888888000108', 90, 1)], HOJE)[0]!.parado).toBe(false);
    expect(analisarClientes([ped('88888888000108', 91, 1)], HOJE)[0]!.parado).toBe(true);
  });
  it('listas: atrasada exclui parado (sem duplicar); parados por toneladas', () => {
    expect(recompraAtrasada(cs).map((c) => c.doc)).toEqual([A]);
    expect(parados(cs).map((c) => c.doc)).toEqual([B]);
  });
  it('mesmo dia conta como uma compra; agrupa por dígitos do CNPJ formatado', () => {
    const r = analisarClientes([
      { ...ped('11.111.111/0001-01', 30, 3), doc: '11.111.111/0001-01' }, ped('11111111000101', 30, 4), ped('11111111000101', 10, 1),
    ], HOJE);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ compras: 2, ciclo_dias: 20, toneladas_12m: 8 });
  });
  it('ignora data inválida, futura, doc inválido e toneladas negativas', () => {
    const r = analisarClientes([
      { ...ped('99999999000199', 1, 1), data: '15/12/2026' }, { ...ped('99999999000199', 1, 1), data: dia(-5) },
      ped('123', 1, 1), ped('99999999000199', 1, -2),
    ], HOJE);
    expect(r).toHaveLength(0);
    expect(diaDe('2026-13-40')).toBeNull();
    expect(diaDe(null)).toBeNull();
    expect(diaDe('2026-12-15T10:00:00')).not.toBeNull();
  });
});

describe('"compra muito" (≥30 t/mês média ou pedido ≥30 t)', () => {
  it('média mensal ≥ 30 t', () => {
    // 12 meses de 30 t ⇒ 360 t em 12 meses ⇒ 30 t/mês
    const ps = Array.from({ length: 12 }, (_, i) => ped('12121212000112', 30 * i + 5, 30));
    expect(analisarClientes(ps, HOJE)[0]!).toMatchObject({ compra_muito: true });
  });
  it('um pedido ≥ 30 t basta; 29,9 t esporádico não', () => {
    expect(analisarClientes([ped('13131313000113', 20, 30)], HOJE)[0]!.compra_muito).toBe(true);
    expect(analisarClientes([ped('14141414000114', 20, 29.9)], HOJE)[0]!.compra_muito).toBe(false);
  });
});

describe('relatório sem dados sensíveis e tarefas de recompra', () => {
  const cs = analisarClientes([ped('11111111000101', 100, 40), ped('11111111000101', 95, 40), ped('22222222000102', 150, 5)], HOJE);
  it('item do relatório não traz CNPJ/telefone/e-mail', () => {
    const j = JSON.stringify(cs.map(itemRelatorio));
    expect(j).not.toMatch(/\d{11}/);
    expect(Object.keys(itemRelatorio(cs[0]!))).not.toEqual(expect.arrayContaining(['doc', 'cnpj', 'telefone', 'email']));
  });
  it('candidatos: parado → reativação, ordenados por toneladas, grande marcada, chave cnpj+tipo+mês', () => {
    const c = candidatosTarefa(cs, HOJE);
    expect(c.map((x) => x.tipo)).toEqual(['reativacao', 'reativacao']);
    expect(c[0]!.doc).toBe('11111111000101');
    expect(c[0]!.grande).toBe(true);
    expect(c[0]!.titulo.startsWith('[≥30 t]')).toBe(true);
    expect(c[0]!.chave).toBe('vendas:11111111000101:reativacao:2026-12');
    expect(chaveRecompra('11.111.111/0001-01', 'recompra', new Date('2027-01-02T00:00:00Z'))).toBe('vendas:11111111000101:recompra:2027-01');
    expect(candidatosTarefa(cs, HOJE, 1)).toHaveLength(1);
  });
  it('validação do corpo de gerar-tarefas', () => {
    expect(gerarTarefasBodySchema.safeParse({}).success).toBe(true);
    expect(gerarTarefasBodySchema.safeParse({ limite: 10 }).success).toBe(true);
    expect(gerarTarefasBodySchema.safeParse({ limite: 0 }).success).toBe(false);
    expect(gerarTarefasBodySchema.safeParse({ limite: 51 }).success).toBe(false);
    expect(gerarTarefasBodySchema.safeParse({ email: 'x' }).success).toBe(false);
  });
});
