// 0.7.78: os filtros novos da Prévia, regras puras (dados fictícios): tags todas/qualquer/nenhuma, última compra, grupo da Triagem,
// campanha anterior, faixa de dias, combinações, motivos de exclusão, leitura defensiva e rotinas de exemplo.

import { describe, expect, it } from 'vitest';
import type { ContatoVarrido } from '../src/shared/contatos';
import { aplicarFiltros, avaliarContato, FILTROS_PADRAO, type ContextoFiltro, type Filtros } from '../src/shared/filtros';
import { chaveDoCasamento, lerExtras, temExtras, type MapaCompras } from '../src/shared/filtros-avancados';
import { mesclarComPadrao, ROTINAS_EXEMPLO, ROTINAS_PADRAO } from '../src/shared/rotinas';
import type { SituacaoRelatorio } from '../src/shared/relatorio-campanha';
import { chaveContato, normalizarTexto } from '../src/shared/nomes';

const AGORA = new Date('2026-12-03T15:00:00Z');
const DIA = 86_400_000;
const iso = (diasAtras: number) => new Date(AGORA.getTime() - diasAtras * DIA).toISOString();
const dataIso = (diasAtras: number) => iso(diasAtras).slice(0, 10);

const c = (nome: string, p: Partial<ContatoVarrido> = {}): ContatoVarrido => ({ chave: chaveContato(nome), nome, rotuloData: '10/11/2026', ultimaConversa: dataIso(20), revisarData: null, soNumero: false, pareceGrupo: false, temConversa: true, ultimaDeMim: true, duplicado: false, varridoEm: '2026-12-01T12:00:00.000Z', ...p });
const f = (p: Partial<Filtros> = {}): Filtros => ({ ...FILTROS_PADRAO, ...p });
const ctx = (p: Partial<ContextoFiltro> = {}): ContextoFiltro => ({ agora: AGORA, naoEnviar: new Set(), ultimoEnvioPorChave: new Map(), ...p });
const tags = (...pares: Array<[string, string[]]>) => new Map(pares.map(([n, t]) => [chaveContato(n), new Set(t.map(normalizarTexto))]));
const compras = (...l: Array<[string, string | null, number]>): MapaCompras => new Map(l.map(([tel, quando, n]) => [chaveDoCasamento(tel) as string, { ultimaCompraEm: quando, totalPedidos: n }]));
const fone = (nome: string, tel: string) => new Map([[chaveContato(nome), tel]]);
const d = (nome: string, filtros: Filtros, contexto: ContextoFiltro, p: Partial<ContatoVarrido> = {}) => avaliarContato(c(nome, p), filtros, contexto);

describe('tags: tem qualquer uma / tem todas / não tem nenhuma destas', () => {
  const t = tags(['Ana', ['Ativo', 'Atacado']], ['Bia', ['Ativo']], ['Caio', ['Cliente perdido', 'Ativo']], ['Dora', []]);
  it('qualquer uma (padrão, como sempre): basta uma', () => {
    const cx = ctx({ tagsPorChave: t });
    expect(d('Ana', f({ tags: ['Ativo', 'Atacado'] }), cx).situacao).toBe('incluido');
    expect(d('Bia', f({ tags: ['Ativo', 'Atacado'] }), cx).situacao).toBe('incluido');
    expect(d('Dora', f({ tags: ['Ativo', 'Atacado'] }), cx)).toMatchObject({ situacao: 'excluido', motivo: expect.stringContaining('não possui as tags do CRM') });
  });
  it('todas: precisa de todas e o motivo diz o que falta', () => {
    const cx = ctx({ tagsPorChave: t });
    const filtro = f({ tags: ['Ativo', 'Atacado'], tagsModo: 'todas' });
    expect(d('Ana', filtro, cx).situacao).toBe('incluido');
    expect(d('Bia', filtro, cx)).toMatchObject({ situacao: 'excluido', motivo: 'não tem todas as tags (Ativo, Atacado); falta: Atacado' });
    expect(d('Dora', filtro, cx).motivo).toContain('falta: Ativo, Atacado');
  });
  it('não tem nenhuma destas: quem tem qualquer uma fica fora, com o nome da tag; sem tags no filtro "incluir" também funciona', () => {
    const cx = ctx({ tagsPorChave: t });
    const filtro = f({ tagsExcluir: ['cliente perdido'] });
    expect(d('Caio', filtro, cx)).toMatchObject({ situacao: 'excluido', motivo: 'tem a tag que o filtro exclui (cliente perdido)' });
    expect(d('Bia', filtro, cx).situacao).toBe('incluido');
    expect(d('Dora', filtro, cx).situacao).toBe('incluido');
  });
  it('combinados: tem "Ativo" (qualquer) e não tem "Cliente perdido"', () => {
    const cx = ctx({ tagsPorChave: t });
    const filtro = f({ tags: ['Ativo'], tagsExcluir: ['Cliente perdido'] });
    expect(['Ana', 'Bia', 'Caio', 'Dora'].map((n) => d(n, filtro, cx).situacao)).toEqual(['incluido', 'incluido', 'excluido', 'excluido']);
  });
  it('modo "todas" sem tags escolhidas não muda nada', () => {
    expect(d('Dora', f({ tagsModo: 'todas' }), ctx({ tagsPorChave: t })).situacao).toBe('incluido');
  });
});

describe('última compra (CRM): casa só por telefone', () => {
  const cmp = compras(['84999990001', iso(62), 3], ['84999990002', iso(10), 1], ['84999990003', null, 0]);
  const tel = new Map([...fone('Ana', '5584999990001'), ...fone('Bia', '5584999990002'), ...fone('Caio', '5584999990003'), ...fone('Eva', '5584999990009')]);
  const cx = () => ctx({ telefonePorChave: tel, compras: cmp });
  it('comprou há mais de 45 dias: entra quem comprou há 62; fora quem comprou há 10, quem nunca comprou e quem não tem compra', () => {
    const filtro = f({ ultimaCompra: { tipo: 'mais-de', dias: 45 } });
    expect(d('Ana', filtro, cx())).toMatchObject({ situacao: 'incluido', motivo: expect.stringContaining('comprou há 62 dias') });
    expect(d('Bia', filtro, cx())).toMatchObject({ situacao: 'excluido', motivo: 'comprou há 10 dias (o filtro pede mais de 45 dias)' });
    expect(d('Caio', filtro, cx())).toMatchObject({ situacao: 'excluido', motivo: 'nunca comprou (CRM)' });
    expect(d('Eva', filtro, cx())).toMatchObject({ situacao: 'excluido', motivo: 'sem compra registrada no CRM' });
  });
  it('comprou nos últimos 30 dias', () => {
    const filtro = f({ ultimaCompra: { tipo: 'nos-ultimos', dias: 30 } });
    expect(d('Bia', filtro, cx()).situacao).toBe('incluido');
    expect(d('Ana', filtro, cx())).toMatchObject({ situacao: 'excluido', motivo: expect.stringContaining('última compra há 62 dias') });
  });
  it('nunca comprou: o telefone sem compra no CRM entra; quem já comprou sai; telefone que não é lead do CRM vai para revisar (não dá para afirmar)', () => {
    const filtro = f({ ultimaCompra: { tipo: 'nunca' } });
    expect(d('Caio', filtro, cx()).situacao).toBe('incluido');
    expect(d('Ana', filtro, cx()).motivo).toMatch(/^já comprou/);
    expect(d('Eva', filtro, cx())).toMatchObject({ situacao: 'revisar', motivo: expect.stringContaining('não está entre os seus leads') });
  });
  it('o 9 extra do celular não atrapalha o casamento', () => {
    const filtro = f({ ultimaCompra: { tipo: 'mais-de', dias: 45 } });
    const semNove = ctx({ telefonePorChave: fone('Ana', '558499990001'), compras: cmp });
    expect(d('Ana', filtro, semNove).situacao).toBe('incluido');
  });
  it('contato sem telefone conhecido: fora com o motivo claro; com a opção, vai para revisar', () => {
    const filtro = f({ ultimaCompra: { tipo: 'mais-de', dias: 45 } });
    expect(d('Zeca', filtro, cx())).toMatchObject({ situacao: 'excluido', motivo: 'sem telefone para conferir compras' });
    expect(d('Zeca', f({ ultimaCompra: { tipo: 'mais-de', dias: 45, mostrarSemTelefone: true } }), cx())).toMatchObject({ situacao: 'revisar', motivo: 'sem telefone para conferir compras' });
  });
  it('compras não consultadas (sem cache): ninguém entra sozinho, todos vão para revisar com a explicação', () => {
    const filtro = f({ ultimaCompra: { tipo: 'mais-de', dias: 45 } });
    expect(d('Ana', filtro, ctx({ telefonePorChave: tel }))).toMatchObject({ situacao: 'revisar', motivo: expect.stringContaining('ainda não foram consultadas') });
    expect(d('Ana', filtro, ctx({ telefonePorChave: tel, semCompras: 'sem login no CRM' })).motivo).toBe('sem login no CRM');
  });
});

describe('grupo da Triagem', () => {
  const grupos = new Map<string, 'esperando' | 'vencido' | 'parada' | 'agendado' | 'sumido' | 'emDia' | 'naoEnviar'>([
    [chaveContato('Ana'), 'sumido'],
    [chaveContato('Bia'), 'parada'],
    [chaveContato('Caio'), 'emDia'],
    [chaveContato('Dora'), 'naoEnviar'],
  ]);
  it('multiescolha: entra quem está em qualquer dos grupos; os outros saem dizendo em qual grupo estão', () => {
    const filtro = f({ gruposTriagem: ['sumido', 'parada'] });
    const cx = ctx({ grupoTriagemPorChave: grupos });
    expect(d('Ana', filtro, cx)).toMatchObject({ situacao: 'incluido', motivo: expect.stringContaining('Triagem: Sumido') });
    expect(d('Bia', filtro, cx).situacao).toBe('incluido');
    expect(d('Caio', filtro, cx)).toMatchObject({ situacao: 'excluido', motivo: 'na Triagem em "Em dia" (o filtro pede Sumido ou Negociação parada)' });
    expect(d('Eva', filtro, cx)).toMatchObject({ situacao: 'excluido', motivo: 'fora da Triagem (sem conversa, só número ou grupo)' });
  });
  it('grupos ainda não calculados: revisar', () => {
    expect(d('Ana', f({ gruposTriagem: ['sumido'] }), ctx())).toMatchObject({ situacao: 'revisar', motivo: 'os grupos da Triagem ainda não foram calculados' });
  });
});

describe('resultado de campanha anterior (só o que a extensão observou)', () => {
  const sit = new Map<string, SituacaoRelatorio>([
    [chaveContato('Ana'), 'sem_resposta'],
    [chaveContato('Bia'), 'respondeu'],
    [chaveContato('Caio'), 'enviado'],
    [chaveContato('Dora'), 'pulado'],
  ]);
  const cx = () => ctx({ resultadoCampanhaPorChave: sit, nomeDaCampanha: 'Reativação' });
  it('não respondeu = SEM RESPOSTA OBSERVADA: entra; quem respondeu sai; "enviado" sem observação vai para revisar', () => {
    const filtro = f({ campanhaAnterior: { campanhaId: 'c1', resultado: 'nao-respondeu' } });
    expect(d('Ana', filtro, cx())).toMatchObject({ situacao: 'incluido', motivo: expect.stringContaining('sem resposta observada em "Reativação"') });
    expect(d('Bia', filtro, cx())).toMatchObject({ situacao: 'excluido', motivo: 'respondeu a "Reativação"' });
    expect(d('Caio', filtro, cx())).toMatchObject({ situacao: 'revisar', motivo: expect.stringContaining('ainda não observou se respondeu') });
    expect(d('Dora', filtro, cx()).motivo).toContain('não recebeu a mensagem de "Reativação"');
    expect(d('Eva', filtro, cx()).motivo).toBe('não estava em "Reativação"');
  });
  it('respondeu', () => {
    const filtro = f({ campanhaAnterior: { campanhaId: 'c1', resultado: 'respondeu' } });
    expect(d('Bia', filtro, cx()).situacao).toBe('incluido');
    expect(d('Ana', filtro, cx()).motivo).toBe('não respondeu a "Reativação" (a extensão não observou resposta)');
  });
  it('recebeu: entra quem a mensagem saiu (enviado, respondeu, sem resposta); quem foi pulado não', () => {
    const filtro = f({ campanhaAnterior: { campanhaId: 'c1', resultado: 'recebeu' } });
    expect(['Ana', 'Bia', 'Caio', 'Dora'].map((n) => d(n, filtro, cx()).situacao)).toEqual(['incluido', 'incluido', 'incluido', 'excluido']);
  });
  it('campanha não encontrada: ninguém entra, com o motivo', () => {
    expect(d('Ana', f({ campanhaAnterior: { campanhaId: 'x', resultado: 'recebeu' } }), ctx())).toMatchObject({ situacao: 'excluido', motivo: 'a campanha escolhida não foi encontrada' });
  });
});

describe('tempo sem conversa por faixa (convive com as datas)', () => {
  it('entre 30 e 90 dias, inclusive nas pontas', () => {
    const filtro = f({ diasSemConversaDe: 30, diasSemConversaAte: 90 });
    const r = (dias: number) => d('Ana', filtro, ctx(), { ultimaConversa: dataIso(dias) });
    expect(r(29)).toMatchObject({ situacao: 'excluido', motivo: 'última conversa há 29 dias (o filtro pede 30 dias ou mais)' });
    expect(r(30).situacao).toBe('incluido');
    expect(r(90).situacao).toBe('incluido');
    expect(r(91)).toMatchObject({ situacao: 'excluido', motivo: 'última conversa há 91 dias (o filtro pede no máximo 90 dias)' });
  });
  it('só um dos limites', () => {
    expect(d('Ana', f({ diasSemConversaDe: 10 }), ctx(), { ultimaConversa: dataIso(200) }).situacao).toBe('incluido');
    expect(d('Ana', f({ diasSemConversaAte: 10 }), ctx(), { ultimaConversa: dataIso(200) }).situacao).toBe('excluido');
  });
  it('as duas coisas valem: faixa de dias E as datas antigas', () => {
    const filtro = f({ diasSemConversaDe: 30, diasSemConversaAte: 90, ultimaConversaAntesDe: dataIso(50) });
    expect(d('Ana', filtro, ctx(), { ultimaConversa: dataIso(40) }).motivo).toMatch(/^última conversa posterior a/); // passa na faixa, reprova na data
    expect(d('Ana', filtro, ctx(), { ultimaConversa: dataIso(60) }).situacao).toBe('incluido');
    expect(d('Ana', filtro, ctx(), { ultimaConversa: dataIso(100) }).motivo).toMatch(/^última conversa há 100 dias/); // passa na data, reprova na faixa
  });
  it('data da última conversa não lida: revisar', () => {
    expect(d('Ana', f({ diasSemConversaDe: 30 }), ctx(), { ultimaConversa: null })).toMatchObject({ situacao: 'revisar' });
  });
});

describe('combinações', () => {
  it('rotina "Sumidos sem os perdidos": grupo Sumido + não tem "Cliente perdido"', () => {
    const cx = ctx({
      tagsPorChave: tags(['Ana', ['Cliente perdido']]),
      grupoTriagemPorChave: new Map([[chaveContato('Ana'), 'sumido'], [chaveContato('Bia'), 'sumido'], [chaveContato('Caio'), 'emDia']]),
    });
    const filtro = f({ ...(ROTINAS_EXEMPLO.find((r) => r.id === 'exemplo-sumidos-sem-perdidos')?.extras ?? {}) });
    const lista = aplicarFiltros([c('Ana'), c('Bia'), c('Caio')], filtro, cx);
    expect(lista.filter((x) => x.decisao.situacao === 'incluido').map((x) => x.contato.nome)).toEqual(['Bia']);
    expect(lista.find((x) => x.contato.nome === 'Ana')?.decisao.motivo).toContain('Cliente perdido');
  });
  it('exclusão vence revisar: compra desconhecida + tag excluída = fora, não revisar', () => {
    const filtro = f({ tagsExcluir: ['Ativo'], ultimaCompra: { tipo: 'mais-de', dias: 45 } });
    expect(d('Ana', filtro, ctx({ tagsPorChave: tags(['Ana', ['Ativo']]) }))).toMatchObject({ situacao: 'excluido' });
  });
  it('sem nenhum filtro novo o resultado é o de antes (nada muda)', () => {
    const l = aplicarFiltros([c('Ana'), c('Bia', { temConversa: false })], f(), ctx());
    expect(l.map((x) => [x.contato.nome, x.decisao.situacao])).toEqual([['Ana', 'incluido'], ['Bia', 'excluido']]);
  });
});

describe('leitura defensiva e rotinas de exemplo', () => {
  it('lerExtras descarta o que não for do formato', () => {
    expect(lerExtras({ tagsModo: 'x', tagsExcluir: [1, '', 'A'], ultimaCompra: { tipo: 'mais-de' }, gruposTriagem: ['sumido', 'lixo'], campanhaAnterior: { campanhaId: '', resultado: 'recebeu' }, diasSemConversaDe: -3 })).toEqual({ tagsExcluir: ['A'], gruposTriagem: ['sumido'] });
    expect(lerExtras(null)).toEqual({});
    expect(lerExtras({ ultimaCompra: { tipo: 'nunca', dias: 5 } }).ultimaCompra).toEqual({ tipo: 'nunca' });
    expect(temExtras({})).toBe(false);
    expect(temExtras({ diasSemConversaAte: 0 })).toBe(true);
  });
  it('quatro modelos de exemplo, com texto, sem emoji no nome, marcados como exemplo e com os filtros certos', () => {
    expect(ROTINAS_EXEMPLO.map((r) => r.nome)).toEqual(['Reposição: sem comprar há 45+ dias', 'Sumidos sem os perdidos', 'Segundo toque: não responderam à última campanha', 'Negociação parada']);
    for (const r of ROTINAS_EXEMPLO) {
      expect(r.exemplo).toBe(true);
      expect(r.icone).toBe('');
      expect(r.textoBase).toContain('{primeiro_nome}');
      expect(temExtras(r.extras ?? {})).toBe(true);
      expect(r.nome + r.descricao + r.textoBase).not.toMatch(/\p{Extended_Pictographic}/u);
    }
    expect(ROTINAS_EXEMPLO[0].extras).toEqual({ ultimaCompra: { tipo: 'mais-de', dias: 45 } });
    expect(ROTINAS_EXEMPLO[2].extras).toEqual({ campanhaAnterior: { campanhaId: 'ultima', resultado: 'nao-respondeu' } });
    expect(ROTINAS_EXEMPLO[3].extras).toEqual({ gruposTriagem: ['parada'] });
  });
  it('quem já tinha rotinas salvas ganha os exemplos; nada do que tinha se perde; extras estranhos viram nada', () => {
    const minha = { id: 'rotina-1', nome: 'Minha', descricao: '', icone: 'x', textoBase: 'oi', variacoes: [], extras: { tagsModo: 'todas', ultimaCompra: { tipo: 'bobagem' } } } as never;
    const m = mesclarComPadrao([minha]);
    expect(m.map((r) => r.id)).toEqual(['rotina-1', ...ROTINAS_PADRAO.map((r) => r.id), ...ROTINAS_EXEMPLO.map((r) => r.id)]);
    expect(m[0].extras).toEqual({ tagsModo: 'todas' });
    expect(mesclarComPadrao([]).length).toBe(ROTINAS_PADRAO.length + ROTINAS_EXEMPLO.length);
  });
});
