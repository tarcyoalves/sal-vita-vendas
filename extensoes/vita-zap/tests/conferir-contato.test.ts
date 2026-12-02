// 0.7.66: funções puras da Prévia: atendeNomeERegiao, "Conferir um contato", resumo da varredura e o agrupamento do bloco
// "Batem com o nome e a região, mas ficaram fora por outra regra". Nomes fictícios.
import { describe, expect, it } from 'vitest';
import {
  agruparForaPorOutraRegra,
  conferirContatos,
  exigeConfirmacao,
  podeIncluirMesmoAssim,
  resumoDaVarredura,
  TEXTO_NENHUM_CONTATO_VARRIDO,
} from '../src/shared/conferir-contato';
import type { ContatoVarrido } from '../src/shared/contatos';
import { aplicarFiltros, atendeNomeERegiao, FILTROS_PADRAO, MOTIVO_SEM_MENSAGEM_MINHA, type ContextoFiltro, type Filtros } from '../src/shared/filtros';
import { chaveContato } from '../src/shared/nomes';
import { normalizarTelefone } from '../src/shared/telefone';

const AGORA = new Date('2026-12-01T15:00:00Z');

function contato(nome: string, p: Partial<ContatoVarrido> = {}): ContatoVarrido {
  return { chave: chaveContato(nome), nome, rotuloData: '10/11/2026', ultimaConversa: '2026-11-10', revisarData: null, soNumero: false, pareceGrupo: false, temConversa: true, ultimaDeMim: true, duplicado: false, varridoEm: AGORA.toISOString(), ...p };
}
const ctx = (extra: Partial<ContextoFiltro> = {}): ContextoFiltro => ({ agora: AGORA, naoEnviar: new Set(), ultimoEnvioPorChave: new Map(), ...extra });
const filtros = (p: Partial<Filtros> = {}): Filtros => ({ ...FILTROS_PADRAO, contem: ['CLIENTE'], palavraInteira: true, regiao: ['PR', '41', '45'], ...p });
const tel = (c: ContatoVarrido, numero: string) => new Map([[c.chave, normalizarTelefone(numero)!]]);

describe('atendeNomeERegiao', () => {
  it('nome com o termo e UF no nome atende; independe de naoEnviar, campanha recente e data', () => {
    const c = contato('Alfredo Cliente Cascavel Pr');
    expect(atendeNomeERegiao(c, filtros(), ctx())).toBe(true);
    expect(atendeNomeERegiao(c, filtros({ ultimaConversaAntesDe: '2020-01-01' }), ctx({ naoEnviar: new Set([c.chave]) }))).toBe(true);
  });

  it('DDD conferido atende; DDD de fora, sem telefone e sem UF NÃO atendem (mesmo no modo "mostrar para revisar")', () => {
    const a = contato('Berenice Cliente Foz');
    expect(atendeNomeERegiao(a, filtros(), ctx({ telefonePorChave: tel(a, '(45) 99911-2233') }))).toBe(true);
    expect(atendeNomeERegiao(a, filtros(), ctx({ telefonePorChave: tel(a, '(11) 98888-7777') }))).toBe(false);
    expect(atendeNomeERegiao(a, filtros(), ctx())).toBe(false);
    expect(atendeNomeERegiao(a, filtros({ regiaoMostrarIncertos: true }), ctx())).toBe(false);
  });

  it('nome reprovado (contém / não contém) não atende, mesmo com a UF no nome', () => {
    expect(atendeNomeERegiao(contato('Caio Fornecedor Pr'), filtros(), ctx())).toBe(false);
    expect(atendeNomeERegiao(contato('Caio Cliente Fornecedor Pr'), filtros({ naoContem: ['fornecedor'] }), ctx())).toBe(false);
  });

  it('sem região, só o nome decide', () => {
    expect(atendeNomeERegiao(contato('Dora Cliente Sampa'), filtros({ regiao: undefined }), ctx())).toBe(true);
  });
});

describe('Conferir um contato', () => {
  const lista = [contato('Elias Cliente Cascavel Pr'), contato('Fátima Cliente Sem Estado'), contato('Gilda Padaria Pr', { ultimaConversa: null })];
  const av = aplicarFiltros(lista, filtros(), ctx());

  it('mínimo 2 letras; menos que isso não busca', () => {
    expect(conferirContatos(av, '').valida).toBe(false);
    expect(conferirContatos(av, ' e ').valida).toBe(false);
    expect(conferirContatos(av, 'el').valida).toBe(true);
  });

  it('sem acento nem caixa; mostra situação (Entra/Fora), motivo completo e data da última conversa', () => {
    const r = conferirContatos(av, 'FATIMA');
    expect(r.total).toBe(1);
    expect(r.itens[0]).toMatchObject({ nome: 'Fátima Cliente Sem Estado', rotulo: 'Fora', ultimaConversa: '2026-11-10', motivo: 'sem "PR" no nome e sem telefone conhecido para conferir o DDD' });
    const e = conferirContatos(av, 'cascavel');
    expect(e.itens[0]).toMatchObject({ rotulo: 'Entra', situacao: 'incluido' });
    expect(e.itens[0].motivo).toContain('UF PR no nome');
    expect(conferirContatos(av, 'padaria').itens[0]).toMatchObject({ rotulo: 'Fora', ultimaConversa: null });
  });

  it('limite de 20 itens, mas o total real aparece', () => {
    const muitos = aplicarFiltros(Array.from({ length: 25 }, (_, i) => contato(`Cliente Teste ${i} Pr`)), filtros(), ctx());
    const r = conferirContatos(muitos, 'teste');
    expect(r.itens).toHaveLength(20);
    expect(r.total).toBe(25);
  });

  it('nada casa: total 0 e o texto de orientação é o combinado', () => {
    expect(conferirContatos(av, 'zzzz')).toEqual({ valida: true, total: 0, itens: [] });
    expect(TEXTO_NENHUM_CONTATO_VARRIDO).toBe('Nenhum contato varrido com esse nome. Faça a varredura de novo (role a lista de conversas até o fim)');
  });

  it('resumo da varredura: total e a data/hora mais recente (null se ninguém tem o dado)', () => {
    expect(resumoDaVarredura([contato('A', { varridoEm: '2026-11-30T10:00:00.000Z' }), contato('B', { varridoEm: '2026-12-01T09:00:00.000Z' })])).toEqual({ total: 2, ultimaVarreduraEm: '2026-12-01T09:00:00.000Z' });
    expect(resumoDaVarredura([contato('A', { varridoEm: '' })]).ultimaVarreduraEm).toBeNull();
    expect(resumoDaVarredura([])).toEqual({ total: 0, ultimaVarreduraEm: null });
  });
});

describe('bloco "ficaram fora por outra regra": agrupamento e travas', () => {
  const recente = '2026-11-29T10:00:00Z'; // 2 dias
  const a = contato('Heitor Cliente Cascavel Pr');
  const b = contato('Iara Cliente Toledo Pr');
  const c = contato('Jonas Cliente Maringa Pr');
  const d = contato('Katia Cliente Guarapuava Pr', { pareceGrupo: true });
  const e = contato('Lauro Cliente Londrina Pr', { soNumero: true });
  const f = contato('Marta Cliente Palotina Pr', { ultimaDeMim: false });
  const g = contato('Nilo Cliente Agendado Pr');
  const h = contato('Otavia Cliente Sem Estado'); // não atende a região: fica fora do bloco
  const todos = [a, b, c, d, e, f, g, h];
  const contexto = ctx({
    naoEnviar: new Set([c.chave]),
    ultimoEnvioPorChave: new Map([[a.chave, recente], [b.chave, '2026-11-30T10:00:00Z']]),
  });
  const f1 = filtros({ soComMensagemMinha: true });
  const av = aplicarFiltros(todos, f1, contexto);
  const excluidos = av.filter((x) => x.decisao.situacao === 'excluido');
  const grupos = agruparForaPorOutraRegra(excluidos, f1, contexto, new Set([g.chave]));

  it('só entram quem passa em nome e região; quem não dá para conferir a região fica de fora do bloco', () => {
    const nomes = grupos.flatMap((x) => x.itens.map((i) => i.contato.nome));
    expect(nomes).toContain('Heitor Cliente Cascavel Pr');
    expect(nomes).not.toContain('Otavia Cliente Sem Estado');
  });

  it('agrupa por motivo com contagem ("recebeu campanha há X dias" vira um grupo só)', () => {
    const recebeu = grupos.find((x) => x.motivo.startsWith('já recebeu campanha'));
    expect(recebeu?.itens.map((i) => i.contato.nome).sort()).toEqual(['Heitor Cliente Cascavel Pr', 'Iara Cliente Toledo Pr']);
    expect(grupos[0].itens.length).toBeGreaterThanOrEqual(grupos[grupos.length - 1].itens.length);
  });

  it('botão só para os motivos liberados; "recebeu campanha" pede confirmação', () => {
    const por = (m: string) => grupos.find((x) => x.motivo.includes(m));
    expect(por('já recebeu campanha')).toMatchObject({ incluivel: true, confirmar: true });
    // 0.7.76: "a conferir" deixou de ser FORA (é revisar), então não aparece mais neste bloco de excluídos.
    expect(grupos.find((x) => x.motivo === MOTIVO_SEM_MENSAGEM_MINHA)).toBeUndefined();
    expect(av.some((x) => x.decisao.situacao === 'revisar' && x.decisao.motivo === MOTIVO_SEM_MENSAGEM_MINHA)).toBe(true);
  });

  it('NUNCA botão para Não enviar mais, grupo, só número e agendamento (trava)', () => {
    expect(grupos.find((x) => x.motivo === 'marcado "Não enviar mais" (definitivo)')?.incluivel).toBe(false);
    expect(grupos.find((x) => x.motivo === 'grupo ou lista de transmissão')?.incluivel).toBe(false);
    expect(grupos.find((x) => x.motivo.startsWith('não salvo na agenda'))?.incluivel).toBe(false);
    expect(podeIncluirMesmoAssim('agendado para 05/12 (o agendamento prevalece)', false)).toBe(false);
    expect(podeIncluirMesmoAssim(MOTIVO_SEM_MENSAGEM_MINHA, true)).toBe(false); // travado vence qualquer motivo
    expect(podeIncluirMesmoAssim('motivo que não existe ainda')).toBe(false);
    expect(exigeConfirmacao('recebeu campanha há 2 dia(s) (mínimo 7)')).toBe(true);
    expect(exigeConfirmacao(MOTIVO_SEM_MENSAGEM_MINHA)).toBe(false);
  });

  it('contato com trava de agendamento aparece com o motivo e sem botão', () => {
    const comTrava = av.map((x) => (x.contato.chave === g.chave ? { ...x, decisao: { situacao: 'excluido' as const, motivo: 'agendado para 05/12 (o agendamento prevalece)' } } : x));
    const gs = agruparForaPorOutraRegra(comTrava.filter((x) => x.decisao.situacao === 'excluido'), f1, contexto, new Set([g.chave]));
    const t = gs.find((x) => x.motivo.startsWith('agendado para'));
    expect(t?.itens).toHaveLength(1);
    expect(t?.incluivel).toBe(false);
  });
});
