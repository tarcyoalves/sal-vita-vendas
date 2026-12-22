// Triagem (0.7.75), camada 1: as regras puras. Dados fictícios. Cada grupo, a prioridade, as marcas, os limiares, o CRM ausente,
// o resumo e o estado guardado (validade de 7 dias, backup). Nenhuma rede, nenhum WhatsApp, nenhuma IA.

import { describe, expect, it } from 'vitest';
import type { ContatoVarrido } from '../src/shared/contatos';
import { idLembreteCrm } from '../src/shared/crm-remoto';
import type { Lembrete } from '../src/shared/crm-tipos';
import type { NaoEnviar } from '../src/shared/exportar';
import {
  avisoDoCrm,
  CONFIG_TRIAGEM_PADRAO,
  doGrupo,
  normalizarConfigTriagem,
  resumoDaTriagem,
  triar,
  varreduraCompleta,
  type ConfigTriagem,
  type ContextoTriagem,
  type GrupoTriagem,
  type LembreteDoCrm,
} from '../src/shared/triagem';
import {
  ESTADO_TRIAGEM_VAZIO,
  escolherParaAnalisar,
  lerTriagemIa,
  mesclarBackupTriagem,
  normalizarEstadoTriagem,
  paraBackupTriagem,
  podarIa,
  resultadoVigente,
  VALIDADE_IA_MS,
  type ResultadoIaContato,
} from '../src/shared/triagem-estado';
import { contato, porId } from './ajuda/fabrica';

const AGORA = new Date('2026-12-02T15:00:00Z'); // 12h em Fortaleza, 2026-12-02
const DIA = 86_400_000;
const dataHa = (n: number): string => new Date(AGORA.getTime() - n * DIA).toISOString().slice(0, 10);
const isoHa = (n: number): string => new Date(AGORA.getTime() - n * DIA - 3_600_000).toISOString();

const varrido = (nome: string, extra: Partial<ContatoVarrido> = {}): ContatoVarrido => ({
  chave: nome.toLowerCase(), nome, rotuloData: 'x', ultimaConversa: dataHa(3), revisarData: null, soNumero: false, pareceGrupo: false, temConversa: true, ultimaDeMim: true, duplicado: false, varridoEm: AGORA.toISOString(), ...extra,
});
const crmItem = (taskId: number, titulo: string, telefone: string | null, quando: number, situacao: 'futuro' | 'vencido'): LembreteDoCrm => ({ taskId, titulo, telefone, venceEm: AGORA.getTime() + quando * DIA, situacao });

function ctx(extra: Partial<ContextoTriagem> = {}): ContextoTriagem {
  return { agora: AGORA, config: CONFIG_TRIAGEM_PADRAO, naoEnviar: [], dadosCrm: { contatos: {}, lembretes: [] }, crm: { em: AGORA.getTime(), truncado: false, itens: [] }, vinculos: {}, ...extra };
}
const grupoDe = (nome: string, c: ContatoVarrido[], x: ContextoTriagem) => triar(c, x).itens.find((i) => i.nome === nome);

describe('quem entra na triagem', () => {
  it('só contato salvo, com conversa e que não é grupo; o resto é contado como ignorado', () => {
    const r = triar(
      [varrido('Ana'), varrido('Grupo X', { pareceGrupo: true }), varrido('+55 84 99999-0000', { soNumero: true }), varrido('Sem conversa', { temConversa: false }), varrido('Pode ser grupo', { possivelGrupo: true })],
      ctx(),
    );
    expect(r.itens.map((i) => i.nome)).toEqual(['Ana']);
    expect(r.ignorados).toBe(4);
  });
});

describe('cada grupo', () => {
  it('Cliente esperando: o cliente falou por último e a conversa é de até 7 dias', () => {
    const c = [varrido('A', { ultimaDeMim: false, ultimaConversa: dataHa(7) }), varrido('B', { ultimaDeMim: false, ultimaConversa: dataHa(8) }), varrido('C', { ultimaDeMim: true, ultimaConversa: dataHa(1) }), varrido('D', { ultimaDeMim: null, ultimaConversa: dataHa(1) }), varrido('E', { ultimaDeMim: undefined, ultimaConversa: dataHa(1) })];
    const r = triar(c, ctx());
    expect(Object.fromEntries(r.itens.map((i) => [i.nome, i.grupo]))).toEqual({ A: 'esperando', B: 'emDia', C: 'emDia', D: 'emDia', E: 'emDia' });
    expect(grupoDe('A', c, ctx())?.motivo).toMatch(/O cliente escreveu por último, há 7 dias/);
  });

  it('sem data lida não dá para afirmar "esperando" nem "sumido": fica em dia, dizendo por quê', () => {
    const it0 = grupoDe('A', [varrido('A', { ultimaDeMim: false, ultimaConversa: null, revisarData: 'x' })], ctx());
    expect(it0).toMatchObject({ grupo: 'emDia', diasSemConversa: null });
    expect(it0?.motivo).toMatch(/data da última conversa não foi lida/);
  });

  it('Lembrete vencido do CRM: casa por telefone, por vínculo e por nome', () => {
    const local = porId(contato('Ana Souza', { id: 'a1', telefone: '5584999990000' }), contato('Bia', { id: 'b1' }));
    const crm = { em: AGORA.getTime(), truncado: false, itens: [crmItem(1, 'Qualquer', '84999990000', -3, 'vencido'), crmItem(2, 'Outro nome', null, -2, 'vencido'), crmItem(3, 'Carlos Pereira - Padaria', null, -5, 'vencido')] };
    const x = ctx({ dadosCrm: { contatos: local, lembretes: [] }, crm, vinculos: { 'nome:bia': 2 } });
    const c = [varrido('Ana Souza'), varrido('Bia'), varrido('Carlos Pereira'), varrido('Dora')];
    const r = triar(c, x);
    const por = Object.fromEntries(r.itens.map((i) => [i.nome, [i.grupo, i.taskId, i.como]]));
    expect(por['Ana Souza']).toEqual(['vencido', 1, 'telefone']);
    expect(por['Bia']).toEqual(['vencido', 2, 'vinculo']);
    expect(por['Carlos Pereira']).toEqual(['vencido', 3, 'nome']);
    expect(por['Dora'][0]).toBe('emDia');
    expect(grupoDe('Ana Souza', c, x)?.motivo).toMatch(/Lembrete do CRM venceu em \d\d\/\d\d/);
  });

  it('Lembrete vencido LOCAL: pendente e vencido; o futuro, o concluído e o espelho do CRM não contam', () => {
    const lem = (id: string, contatoId: string, venceEm: number, status: Lembrete['status'] = 'pendente'): Lembrete => ({ id, contatoId, nome: 'x', venceEm, criadoEm: 1, status });
    const local = porId(contato('Ana', { id: 'a' }), contato('Bia', { id: 'b' }), contato('Caio', { id: 'c' }), contato('Dora', { id: 'd' }));
    const lembretes = [lem('l1', 'a', AGORA.getTime() - 1000), lem('l2', 'b', AGORA.getTime() + DIA), lem('l3', 'c', AGORA.getTime() - 1000, 'concluido'), lem(idLembreteCrm(9, AGORA.getTime() - 5), 'd', AGORA.getTime() - 5)];
    const r = triar([varrido('Ana'), varrido('Bia'), varrido('Caio'), varrido('Dora')], ctx({ dadosCrm: { contatos: local, lembretes } }));
    expect(Object.fromEntries(r.itens.map((i) => [i.nome, i.grupo]))).toEqual({ Ana: 'vencido', Bia: 'emDia', Caio: 'emDia', Dora: 'emDia' });
  });

  it('Negociação parada: Orçamento/Negociando há MAIS de N dias (3/7/14); sem data de entrada não afirma', () => {
    const local = porId(
      contato('Ana', { id: 'a', fase: 'negociando', faseDesde: isoHa(9) }),
      contato('Bia', { id: 'b', fase: 'orcamento', faseDesde: isoHa(5) }),
      contato('Caio', { id: 'c', fase: 'negociando' }),
      contato('Dora', { id: 'd', fase: 'novo', faseDesde: isoHa(40) }),
      contato('Edu', { id: 'e', fase: 'fechado', faseDesde: isoHa(40) }),
      contato('Fabi', { id: 'f', fase: 'negociando', faseDesde: isoHa(7) }),
    );
    const c = ['Ana', 'Bia', 'Caio', 'Dora', 'Edu', 'Fabi'].map((n) => varrido(n));
    const em = (diasParada: ConfigTriagem['diasParada']) => Object.fromEntries(triar(c, ctx({ dadosCrm: { contatos: local, lembretes: [] }, config: { ...CONFIG_TRIAGEM_PADRAO, diasParada } })).itens.map((i) => [i.nome, i.grupo === 'parada']));
    expect(em(7)).toEqual({ Ana: true, Bia: false, Caio: false, Dora: false, Edu: false, Fabi: false });
    expect(em(3)).toMatchObject({ Ana: true, Bia: true, Fabi: true, Caio: false });
    expect(em(14)).toMatchObject({ Ana: false, Bia: false });
    expect(grupoDe('Ana', c, ctx({ dadosCrm: { contatos: local, lembretes: [] } }))?.motivo).toBe('Em Negociando há 9 dias.');
  });

  it('Já agendado: lembrete FUTURO no CRM (mesma regra da trava)', () => {
    const crm = { em: AGORA.getTime(), truncado: false, itens: [crmItem(1, 'Ana Souza', null, 20, 'futuro'), crmItem(2, 'Bia Lima', null, -1, 'futuro')] };
    const r = triar([varrido('Ana Souza'), varrido('Bia Lima')], ctx({ crm }));
    expect(Object.fromEntries(r.itens.map((i) => [i.nome, i.grupo]))).toEqual({ 'Ana Souza': 'agendado', 'Bia Lima': 'emDia' }); // o futuro que já passou não trava
    expect(r.itens[0].motivo).toMatch(/Lembrete no CRM para \d\d\/\d\d/);
  });

  it('Sumido: 30 dias ou mais (30/45/60)', () => {
    const c = [varrido('A', { ultimaConversa: dataHa(29) }), varrido('B', { ultimaConversa: dataHa(30) }), varrido('C', { ultimaConversa: dataHa(50) })];
    const sumidos = (diasSumido: ConfigTriagem['diasSumido']) => triar(c, ctx({ config: { ...CONFIG_TRIAGEM_PADRAO, diasSumido } })).itens.filter((i) => i.grupo === 'sumido').map((i) => i.nome).sort();
    expect(sumidos(30)).toEqual(['B', 'C']);
    expect(sumidos(45)).toEqual(['C']);
    expect(sumidos(60)).toEqual([]);
  });

  it('Não enviar mais / pausa: definitivo e pausa vigente ficam fora de tudo; pausa vencida não bloqueia', () => {
    const nao = (chave: string, ate?: string): NaoEnviar => ({ chave, nome: chave, desde: '2026-11-01T00:00:00Z', motivo: 'm', ...(ate ? { ate } : {}) });
    const c = ['a', 'b', 'c'].map((n) => varrido(n, { ultimaDeMim: false, ultimaConversa: dataHa(1) }));
    const r = triar(c, ctx({ naoEnviar: [nao('a'), nao('b', '2026-12-20T02:59:59.999Z'), nao('c', '2026-11-20T02:59:59.999Z')] }));
    expect(Object.fromEntries(r.itens.map((i) => [i.nome, i.grupo]))).toEqual({ a: 'naoEnviar', b: 'naoEnviar', c: 'esperando' });
    expect(r.itens.find((i) => i.nome === 'a')?.marcas).toEqual([]);
  });
});

describe('prioridade e marcas secundárias', () => {
  const local = porId(contato('Ana', { id: 'a', telefone: '5584999990000', fase: 'negociando', faseDesde: isoHa(20) }));
  const crmTudo = { em: AGORA.getTime(), truncado: false, itens: [crmItem(1, 'Ana', '84999990000', -2, 'vencido'), crmItem(2, 'Ana', '84999990000', 10, 'futuro')] };

  it('esperando vence vencido, parada e agendado, que viram marcas', () => {
    const i = grupoDe('Ana', [varrido('Ana', { ultimaDeMim: false, ultimaConversa: dataHa(2) })], ctx({ dadosCrm: { contatos: local, lembretes: [] }, crm: crmTudo }));
    expect(i?.grupo).toBe('esperando');
    expect(i?.marcas).toEqual(['vencido', 'parada', 'agendado']);
  });

  it('sem "esperando": vencido > parada > agendado > sumido', () => {
    const x = ctx({ dadosCrm: { contatos: local, lembretes: [] }, crm: crmTudo });
    expect(grupoDe('Ana', [varrido('Ana', { ultimaConversa: dataHa(40) })], x)).toMatchObject({ grupo: 'vencido', marcas: ['parada', 'agendado', 'sumido'] });
    const semVencido = ctx({ dadosCrm: { contatos: local, lembretes: [] }, crm: { ...crmTudo, itens: [crmTudo.itens[1]] } });
    expect(grupoDe('Ana', [varrido('Ana', { ultimaConversa: dataHa(40) })], semVencido)).toMatchObject({ grupo: 'parada', marcas: ['agendado', 'sumido'] });
    const soAgendado = ctx({ dadosCrm: { contatos: porId(contato('Ana', { id: 'a', telefone: '5584999990000' })), lembretes: [] }, crm: { ...crmTudo, itens: [crmTudo.itens[1]] } });
    expect(grupoDe('Ana', [varrido('Ana', { ultimaConversa: dataHa(40) })], soAgendado)).toMatchObject({ grupo: 'agendado', marcas: ['sumido'] });
  });

  it('o grupo principal é único: a soma dos grupos é o total triado', () => {
    const c = Array.from({ length: 30 }, (_, i) => varrido(`Cliente ${i}`, { ultimaDeMim: i % 2 === 0 ? false : true, ultimaConversa: dataHa(i * 3) }));
    const r = triar(c, ctx());
    expect(Object.values(r.contagens).reduce((s, n) => s + n, 0)).toBe(r.itens.length);
    expect(r.itens).toHaveLength(30);
  });
});

describe('sem login no CRM', () => {
  it('os grupos do CRM não aparecem, os locais continuam e o aviso diz isso', () => {
    const lem: Lembrete = { id: 'l', contatoId: 'a', nome: 'Ana', venceEm: AGORA.getTime() - 1, criadoEm: 1, status: 'pendente' };
    const local = porId(contato('Ana', { id: 'a' }));
    const r = triar([varrido('Ana'), varrido('Bia', { ultimaDeMim: false, ultimaConversa: dataHa(1) })], ctx({ crm: null, dadosCrm: { contatos: local, lembretes: [lem] } }));
    expect(Object.fromEntries(r.itens.map((i) => [i.nome, i.grupo]))).toEqual({ Ana: 'vencido', Bia: 'esperando' });
    expect(avisoDoCrm('sem-login')).toMatch(/Sem login no CRM.*não aparecem/);
    expect(avisoDoCrm('ok')).toBe('');
    expect(avisoDoCrm('falhou', 'rede caiu')).toMatch(/rede caiu/);
    expect(avisoDoCrm('nunca')).toMatch(/ainda não foi consultado/);
  });

  it('lista do CRM cortada: avisa que "vencido" e "agendado" podem estar incompletos', () => {
    expect(triar([varrido('A')], ctx({ crm: { em: 1, truncado: true, itens: [] } })).crmIncompleto).toBe(true);
    expect(triar([varrido('A')], ctx()).crmIncompleto).toBe(false);
  });
});

describe('filtros rápidos (desligados por padrão)', () => {
  const c = [varrido('CLIENTE Ana (RN)'), varrido('CLIENTE Bia (PR)'), varrido('Fornecedor Caio (RN)')];
  it('sem preencher nada, ninguém é filtrado', () => {
    expect(triar(c, ctx()).itens).toHaveLength(3);
  });
  it('Nome contém e Região, juntos ou separados', () => {
    expect(triar(c, ctx({ config: { ...CONFIG_TRIAGEM_PADRAO, nome: 'CLIENTE' } })).itens.map((i) => i.nome)).toEqual(['CLIENTE Ana (RN)', 'CLIENTE Bia (PR)']);
    const r = triar(c, ctx({ config: { ...CONFIG_TRIAGEM_PADRAO, nome: 'CLIENTE', regiao: 'RN' } }));
    expect(r.itens.map((i) => i.nome)).toEqual(['CLIENTE Ana (RN)']);
    expect(r.ignorados).toBe(2);
  });
  it('a região também vale pelo DDD do telefone conhecido', () => {
    const local = porId(contato('Fornecedor Caio (SP)', { id: 'c', telefone: '5584999990000' }));
    expect(triar([varrido('Fornecedor Caio (SP)')], ctx({ dadosCrm: { contatos: local, lembretes: [] }, config: { ...CONFIG_TRIAGEM_PADRAO, regiao: '84' } })).itens).toHaveLength(1);
  });
});

describe('configuração, resumo e ordem', () => {
  it('limiares fora da lista voltam ao padrão', () => {
    expect(normalizarConfigTriagem({ diasParada: 5, diasSumido: 31, nome: 'x', regiao: 7 })).toEqual({ diasParada: 7, diasSumido: 30, nome: 'x', regiao: '' });
    expect(normalizarConfigTriagem({ diasParada: 14, diasSumido: 60 })).toMatchObject({ diasParada: 14, diasSumido: 60 });
    expect(normalizarConfigTriagem(null)).toEqual(CONFIG_TRIAGEM_PADRAO);
  });

  it('linha-resumo no formato do dono; grupo zerado some; singular e plural', () => {
    const z = { esperando: 0, vencido: 0, parada: 0, agendado: 0, sumido: 0, emDia: 0, naoEnviar: 0 } as Record<GrupoTriagem, number>;
    expect(resumoDaTriagem({ ...z, esperando: 8, vencido: 3, parada: 5, agendado: 12, sumido: 40, emDia: 99 })).toBe('8 esperando você (até 7 dias) · 3 lembretes vencidos · 5 negociações paradas · 12 já agendados · 40 sumidos');
    expect(resumoDaTriagem({ ...z, vencido: 1, sumido: 1 })).toBe('1 lembrete vencido · 1 sumido');
    expect(resumoDaTriagem(z)).toBe('Ninguém precisa de contato agora.');
  });

  it('em cada grupo: o mais urgente primeiro (esperando há mais tempo); sumidos: o mais recente primeiro', () => {
    const c = [varrido('B', { ultimaDeMim: false, ultimaConversa: dataHa(1) }), varrido('A', { ultimaDeMim: false, ultimaConversa: dataHa(6) }), varrido('S1', { ultimaConversa: dataHa(80) }), varrido('S2', { ultimaConversa: dataHa(31) })];
    const r = triar(c, ctx());
    expect(doGrupo(r, 'esperando').map((i) => i.nome)).toEqual(['A', 'B']);
    expect(doGrupo(r, 'sumido').map((i) => i.nome)).toEqual(['S2', 'S1']);
  });

  it('é pura: a mesma entrada dá a mesma saída e não muda a entrada', () => {
    const c = [varrido('A', { ultimaDeMim: false })];
    const copia = JSON.stringify(c);
    expect(triar(c, ctx())).toEqual(triar(c, ctx()));
    expect(JSON.stringify(c)).toBe(copia);
  });

  it('5.000 contatos contra 3.000 lembretes do CRM em poucos segundos', () => {
    const itens = Array.from({ length: 3000 }, (_, i) => crmItem(i + 1, `Pessoa${i} Sobrenome${i}`, `8499${String(i).padStart(7, '0')}`, i % 2 === 0 ? 5 : -5, i % 2 === 0 ? 'futuro' : 'vencido'));
    const c = Array.from({ length: 5000 }, (_, i) => varrido(`Pessoa${i} Sobrenome${i}`));
    const t0 = Date.now();
    const r = triar(c, ctx({ crm: { em: 1, truncado: false, itens } }));
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(r.contagens.agendado).toBe(1500);
    expect(r.contagens.vencido).toBe(1500);
  });

  it('a varredura completa é a que não foi pausada nem parou antes do fim', () => {
    expect(varreduraCompleta([])).toBe(true);
    expect(varreduraCompleta(['Varredura pausada pelo usuário.'])).toBe(false);
    expect(varreduraCompleta(['Atenção: a varredura parou antes do final da lista do WhatsApp. Parte dos contatos pode não ter sido lida.'])).toBe(false);
    expect(varreduraCompleta(['Varredura limitada a 5000 contatos únicos.'])).toBe(true);
  });
});

describe('o que a IA devolve e o que fica guardado', () => {
  const HOJE = '2026-12-02';
  const bom = { intencao: 'Quer 10 sacos entregues em Mossoró.', precisaContatoAgora: 'sim', motivo: 'Pergunta sem resposta.', acaoSugerida: 'responder' };

  it('lê o formato do servidor e rejeita o que está fora dele', () => {
    expect(lerTriagemIa(bom, HOJE)).toMatchObject({ precisaContatoAgora: 'sim', acaoSugerida: 'responder' });
    expect(lerTriagemIa({ ...bom, precisaContatoAgora: 'quem sabe' }, HOJE)).toBeNull();
    expect(lerTriagemIa({ ...bom, acaoSugerida: 'enviar' }, HOJE)).toBeNull();
    expect(lerTriagemIa('texto', HOJE)).toBeNull();
  });

  it('texto com link, preço ou alegação da marca vira o texto padrão', () => {
    const r = lerTriagemIa({ ...bom, intencao: 'Quer sal 100% natural em https://x.com', motivo: 'Pediu desconto de R$ 5' }, HOJE);
    expect(r?.intencao).toMatch(/Leia a conversa/);
    expect(r?.motivo).toMatch(/confira a conversa/);
  });

  it('lembrete: data futura vale; passada, ausente ou absurda vira daqui a 7 dias; "fase" sem etapa válida vira "nada"', () => {
    expect(lerTriagemIa({ ...bom, acaoSugerida: 'lembrete', dataSugeridaLembrete: '2026-12-20' }, HOJE)?.dataSugeridaLembrete).toBe('2026-12-20');
    expect(lerTriagemIa({ ...bom, acaoSugerida: 'lembrete', dataSugeridaLembrete: '2026-11-20' }, HOJE)?.dataSugeridaLembrete).toBe('2026-12-09');
    expect(lerTriagemIa({ ...bom, acaoSugerida: 'lembrete' }, HOJE)?.dataSugeridaLembrete).toBe('2026-12-09');
    expect(lerTriagemIa({ ...bom, acaoSugerida: 'lembrete', dataSugeridaLembrete: '2030-01-01' }, HOJE)?.dataSugeridaLembrete).toBe('2026-12-09');
    expect(lerTriagemIa({ ...bom, acaoSugerida: 'fase', faseSugerida: 'negociando' }, HOJE)).toMatchObject({ acaoSugerida: 'fase', faseSugerida: 'negociando' });
    expect(lerTriagemIa({ ...bom, acaoSugerida: 'fase', faseSugerida: 'xyz' }, HOJE)?.acaoSugerida).toBe('nada');
  });

  const res = (chave: string, ha: number, estado: ResultadoIaContato['estado'] = 'aberto'): ResultadoIaContato => ({ chave, nome: chave, analisadoEm: AGORA.getTime() - ha, estado, ...(estado === 'erro' ? { erro: 'x' } : { ia: lerTriagemIa(bom, HOJE)! }) });

  it('resultado vale 7 dias; erro nunca vale; poda tira o velho', () => {
    expect(resultadoVigente(res('a', VALIDADE_IA_MS - 1000), AGORA.getTime())).toBe(true);
    expect(resultadoVigente(res('a', VALIDADE_IA_MS + 1000), AGORA.getTime())).toBe(false);
    expect(resultadoVigente(res('a', 1000, 'erro'), AGORA.getTime())).toBe(false);
    expect(Object.keys(podarIa({ a: res('a', 1000), b: res('b', VALIDADE_IA_MS + 1000) }, AGORA.getTime()))).toEqual(['a']);
  });

  it('escolhe no máximo 30, os mais urgentes, e NÃO reanalisa quem tem resultado vigente (a não ser que peça)', () => {
    const itens = Array.from({ length: 45 }, (_, i) => triar([varrido(`c${i}`, { ultimaDeMim: false, ultimaConversa: dataHa(1) })], ctx()).itens[0]);
    const ia = { c0: res('c0', 1000), c1: res('c1', 1000) };
    const e = escolherParaAnalisar(itens, ia, AGORA.getTime());
    expect(e.escolhidos).toHaveLength(30);
    expect(e.escolhidos.map((i) => i.chave)).not.toContain('c0');
    expect(e.escolhidos[0].chave).toBe('c2');
    expect(e.jaAnalisados).toBe(2);
    expect(e.restantes).toBe(13);
    expect(escolherParaAnalisar(itens, ia, AGORA.getTime(), new Set(['c0'])).escolhidos[0].chave).toBe('c0');
  });

  it('estado guardado: normaliza lixo, mantém a lista do CRM e o resultado da IA', () => {
    const e = normalizarEstadoTriagem({ crm: { em: 5, truncado: true, itens: [{ taskId: 1, titulo: 'a', telefone: null, venceEm: 9, situacao: 'futuro' }, { taskId: 'x' }, 7] }, situacaoCrm: 'ok', tentativaCrmEm: 6, ia: { a: res('a', 10), b: { chave: 'b' }, c: 3 } });
    expect(e.crm).toEqual({ em: 5, truncado: true, itens: [{ taskId: 1, titulo: 'a', telefone: null, venceEm: 9, situacao: 'futuro' }] });
    expect(Object.keys(e.ia)).toEqual(['a']);
    expect(normalizarEstadoTriagem(undefined)).toEqual(ESTADO_TRIAGEM_VAZIO);
    expect(normalizarEstadoTriagem({ situacaoCrm: 'sem-login' }).situacaoCrm).toBe('sem-login');
  });

  it('backup: leva só a data e os resultados da IA; mesclar mantém o mais recente; substituir troca; sem o campo não toca', () => {
    const base = { ...ESTADO_TRIAGEM_VAZIO, crm: { em: 99, truncado: false, itens: [] }, situacaoCrm: 'ok' as const, ia: { a: res('a', 5000), b: res('b', 100) } };
    const b = paraBackupTriagem(base, AGORA.getTime());
    expect(b.consultaEm).toBe(99);
    expect(b.ia.map((x) => x.chave).sort()).toEqual(['a', 'b']);
    expect(JSON.stringify(b)).not.toMatch(/itens/);
    const outro = { ...ESTADO_TRIAGEM_VAZIO, ia: { a: res('a', 100), z: res('z', 100) } };
    const mesclado = mesclarBackupTriagem(outro, b, 'mesclar', AGORA.getTime());
    expect(Object.keys(mesclado.ia).sort()).toEqual(['a', 'b', 'z']);
    expect(mesclado.ia.a.analisadoEm).toBe(AGORA.getTime() - 100); // o mais recente de cada contato vence
    expect(Object.keys(mesclarBackupTriagem(outro, b, 'substituir', AGORA.getTime()).ia).sort()).toEqual(['a', 'b']);
    expect(mesclarBackupTriagem(outro, undefined, 'mesclar', AGORA.getTime())).toBe(outro);
  });
});
