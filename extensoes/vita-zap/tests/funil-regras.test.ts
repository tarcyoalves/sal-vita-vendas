// 0.7.71: regras PURAS do Funil (shared/funil.ts) e o repositório do funil (mover, tirar, desfazer). Dados fictícios.

import { describe, expect, it } from 'vitest';
import { definirFase, restaurarFase } from '../src/shared/crm-contatos';
import { dadosVazios } from '../src/shared/crm-store';
import type { Conversa, DadosCrm, Lembrete } from '../src/shared/crm-tipos';
import {
  agruparPorEtapa,
  contarParados,
  dataDaConversa,
  ETAPAS,
  filtrarCartoes,
  localDoNome,
  montarFunil,
  ordenarCartoes,
  refDoCartao,
  repositorioFunilLocal,
  textoDiasNaEtapa,
  totalNoFunil,
  totalPorEtapa,
  type CartaoFunil,
} from '../src/shared/funil';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import { instalarChromeFalso } from './ajuda/chrome-falso';
import { contato, porId } from './ajuda/fabrica';

const AGORA = new Date('2026-10-21T15:00:00Z');
const DIA = 86_400_000;
const haDias = (n: number): string => new Date(AGORA.getTime() - n * DIA - 3_600_000).toISOString();
const conv = (nome: string, dataMsg: string | null): Conversa => ({
  chave: nome.toLowerCase(), nome, ultimaDeMim: false, naoLida: false, naoLidas: 0, grupo: false, arquivada: false,
  rotuloData: null, dataMsg, hora: null, previa: 'oi', ass: `${nome}|0`, desdeEm: 0, vistaEm: 0,
});
const lembrete = (contatoId: string, venceEm: number, status: Lembrete['status'] = 'pendente'): Lembrete => ({ id: `l-${contatoId}-${venceEm}`, contatoId, nome: contatoId, venceEm, criadoEm: 1, status });

function dadosCom(...cs: ReturnType<typeof contato>[]): DadosCrm {
  const d = dadosVazios();
  d.contatos = porId(...cs);
  return d;
}

const DADOS = (): DadosCrm => {
  const d = dadosCom(
    contato('Ana Souza - Mossoró/RN', { fase: 'negociando', faseDesde: haDias(10) }),
    contato('Bia', { fase: 'negociando', faseDesde: haDias(2) }),
    contato('Caio', { fase: 'negociando', faseDesde: haDias(8) }),
    contato('Dora', { fase: 'negociando' }), // antigo: sem data
    contato('Edu', { fase: 'orcamento', faseDesde: haDias(5) }),
    contato('Fábio', { fase: 'fechado', faseDesde: haDias(1) }),
    contato('Gil', { fase: 'novo', faseDesde: haDias(0) }),
    contato('Hugo'), // sem fase: fora do funil
    contato('Ivo', { etiquetas: [] , notas: [{ id: 'n', texto: 'x', criadaEm: 1 }] }), // tem nota mas não fase: fora
  );
  d.conversas = { ana: conv('Ana Souza - Mossoró/RN', '2026-10-20'), bia: conv('Bia', '2026-10-01'), dora: conv('Dora', '2026-09-01') };
  return d;
};
const cartoes = (d: DadosCrm = DADOS()) => montarFunil({ dados: d, naoEnviar: [] }, AGORA);
const nomes = (l: CartaoFunil[]) => l.map((c) => c.nome);

describe('montarFunil e agruparPorEtapa', () => {
  it('agrupa por etapa, só com quem tem fase; as 5 etapas sempre existem', () => {
    const c = cartoes();
    expect(ETAPAS.map((e) => e.id)).toEqual(['novo', 'orcamento', 'negociando', 'fechado', 'perdido']);
    expect(totalPorEtapa(c)).toEqual({ novo: 1, orcamento: 1, negociando: 4, fechado: 1, perdido: 0 });
    expect(totalNoFunil(c)).toBe(7);
    expect(nomes(c.perdido)).toEqual([]);
    const outra = agruparPorEtapa(Object.values(c).flat());
    expect(totalPorEtapa(outra)).toEqual(totalPorEtapa(c));
  });

  it('dias na etapa (inteiros), "—" sem data, e a data da última conversa conhecida', () => {
    const c = cartoes().negociando;
    const por = Object.fromEntries(c.map((x) => [x.nome, x]));
    expect(por['Bia'].diasNaEtapa).toBe(2);
    expect(por['Dora'].diasNaEtapa).toBeNull();
    expect(textoDiasNaEtapa(2)).toBe('2 dias');
    expect(textoDiasNaEtapa(1)).toBe('1 dia');
    expect(textoDiasNaEtapa(0)).toBe('hoje');
    expect(textoDiasNaEtapa(null)).toBe('—');
    expect(dataDaConversa(por['Bia'].ultimaConversaEm)).toBe('01/10/2026');
    expect(dataDaConversa(por['Caio'].ultimaConversaEm)).toBe('—');
  });

  it('cidade/UF só quando o nome traz; nunca inventa', () => {
    const por = Object.fromEntries(cartoes().negociando.map((x) => [x.nome, x.local]));
    expect(por['Ana Souza - Mossoró/RN']).toBe('Mossoró/RN');
    expect(por['Bia']).toBeNull();
  });

  it('até 2 etiquetas no cartão; o resto vira contador', () => {
    const d = dadosCom(contato('Ana', { fase: 'novo', etiquetas: ['a', 'b', 'c'] }));
    d.etiquetas = [{ id: 'a', nome: 'A', cor: '#111' }, { id: 'b', nome: 'B', cor: '#222' }, { id: 'c', nome: 'C', cor: '#333' }];
    const [c] = cartoes(d).novo;
    expect(c.etiquetas.map((e) => e.nome)).toEqual(['A', 'B']);
    expect(c.maisEtiquetas).toBe(1);
  });

  it('selos: lembrete vencido (só pendente e já vencido) e "Não enviar mais"/pausa vigentes', () => {
    const d = dadosCom(contato('Ana', { fase: 'novo' }), contato('Bia', { fase: 'novo' }), contato('Caio', { fase: 'novo' }), contato('Dora', { fase: 'novo' }));
    d.lembretes = [lembrete('id-ana', AGORA.getTime() - 1000), lembrete('id-bia', AGORA.getTime() + DIA), lembrete('id-caio', AGORA.getTime() - 1000, 'concluido')];
    const naoEnviar = [
      { chave: 'bia', nome: 'Bia', desde: haDias(3), motivo: 'x' },
      { chave: 'caio', nome: 'Caio', desde: haDias(3), motivo: 'x', ate: new Date(AGORA.getTime() + 5 * DIA).toISOString(), prazoDias: 30 },
      { chave: 'dora', nome: 'Dora', desde: haDias(60), motivo: 'x', ate: haDias(1) }, // pausa vencida: não bloqueia
    ];
    const por = Object.fromEntries(montarFunil({ dados: d, naoEnviar }, AGORA).novo.map((c) => [c.nome, c]));
    expect(por.Ana).toMatchObject({ lembreteVencido: true, envio: null });
    expect(por.Bia).toMatchObject({ lembreteVencido: false, envio: 'naoEnviar' });
    expect(por.Caio).toMatchObject({ lembreteVencido: false, envio: 'pausa' });
    expect(por.Dora.envio).toBeNull();
  });
});

describe('localDoNome', () => {
  it.each([
    ['Ana - Mossoró/RN', 'Mossoró/RN'],
    ['Ana (Mossoró - RN)', 'Mossoró/RN'],
    ['Ana, Natal, RN', 'Natal/RN'],
    ['Padaria Sol (RN)', 'RN'],
    ['Padaria Sol - CE', 'CE'],
    ['Ana - São Paulo/SP', 'São Paulo/SP'],
  ])('"%s" → %s', (nome, esperado) => expect(localDoNome(nome)).toBe(esperado));

  it.each(['Ana', 'Ana Cliente', 'Ana - Cliente - ZZ', 'Ana - mossoró/rn', 'Mercado Sol - ME', 'Ana 84 99999-0000', '+55 84 99999-0000', 'Loja (XX)'])('"%s" → null (nada inventado)', (nome) => expect(localDoNome(nome)).toBeNull());
});

describe('ordenar, buscar, filtrar, parados', () => {
  it('parado há mais tempo primeiro; sem data por último; mais recentes; nome', () => {
    const c = cartoes().negociando;
    expect(nomes(ordenarCartoes(c, 'parados'))).toEqual(['Ana Souza - Mossoró/RN', 'Caio', 'Bia', 'Dora']);
    expect(nomes(ordenarCartoes(c, 'recentes'))).toEqual(['Ana Souza - Mossoró/RN', 'Bia', 'Dora', 'Caio']); // quem nunca foi visto no fim
    expect(nomes(ordenarCartoes(c, 'nome'))).toEqual(['Ana Souza - Mossoró/RN', 'Bia', 'Caio', 'Dora']);
    expect(nomes(c)).toEqual(nomes(cartoes().negociando)); // não mexe na lista recebida
  });

  it('sem data de entrada, desempata pela conversa mais antiga', () => {
    const d = dadosCom(contato('Zé', { fase: 'novo' }), contato('Ari', { fase: 'novo' }));
    d.conversas = { ze: conv('Zé', '2026-08-01'), ari: conv('Ari', '2026-10-01') };
    expect(nomes(ordenarCartoes(cartoes(d).novo, 'parados'))).toEqual(['Zé', 'Ari']);
  });

  it('busca por nome (sem acento nem caixa), telefone e cidade', () => {
    const todos = Object.values(cartoes()).flat();
    expect(nomes(filtrarCartoes(todos, { busca: 'fabio' }))).toEqual(['Fábio']);
    expect(nomes(filtrarCartoes(todos, { busca: 'MOSSORO' }))).toEqual(['Ana Souza - Mossoró/RN']);
    expect(filtrarCartoes(todos, { busca: 'zzz' })).toEqual([]);
    expect(filtrarCartoes(todos, { busca: '  ' })).toHaveLength(todos.length);
  });

  it('filtro "só com lembrete vencido"', () => {
    const d = DADOS();
    d.lembretes = [lembrete('id-bia', AGORA.getTime() - 5000), lembrete('id-caio', AGORA.getTime() + DIA)];
    const todos = Object.values(cartoes(d)).flat();
    expect(nomes(filtrarCartoes(todos, { soLembreteVencido: true }))).toEqual(['Bia']);
    expect(nomes(filtrarCartoes(todos, { soLembreteVencido: true, busca: 'caio' }))).toEqual([]);
  });

  it('parados em Negociando: "mais de N dias" (estrito), sem data não conta', () => {
    const c = cartoes().negociando; // 10, 8, 2 dias e um sem data
    expect(contarParados(c, 3)).toBe(2);
    expect(contarParados(c, 7)).toBe(2);
    expect(contarParados(c, 8)).toBe(1); // exatamente 8 não é "mais de 8"
    expect(contarParados(c, 14)).toBe(0);
  });
});

describe('repositório do funil: mover, tirar, desfazer', () => {
  async function montar(inicial: Record<string, unknown>) {
    const chrome = instalarChromeFalso(inicial);
    const relogio = { agora: AGORA.getTime() };
    const repo = new RepositorioLocal(() => relogio.agora);
    const funil = repositorioFunilLocal(repo);
    const contatos = () => Object.values((chrome.dados.get('vz.contatos') ?? {}) as Record<string, ReturnType<typeof contato>>);
    return { chrome, relogio, repo, funil, contatos };
  }
  const ref = (nome: string) => refDoCartao({ id: `id-${nome.toLowerCase()}`, nome });

  it('mover recarimba a data de entrada; desfazer devolve etapa E data antiga', async () => {
    const { funil, contatos } = await montar({ 'vz.contatos': porId(contato('Ana', { fase: 'negociando', faseDesde: '2026-10-01T10:00:00.000Z' })) });
    const m = await funil.mover(ref('Ana'), 'fechado');
    expect(m).toMatchObject({ para: 'fechado', de: { fase: 'negociando', faseDesde: '2026-10-01T10:00:00.000Z' } });
    expect(contatos()[0]).toMatchObject({ fase: 'fechado', faseDesde: AGORA.toISOString() });
    expect(contatos()[0].convertidoEm).toBeTypeOf('number');
    await funil.desfazer(m!);
    expect(contatos()[0]).toMatchObject({ fase: 'negociando', faseDesde: '2026-10-01T10:00:00.000Z' });
    expect(contatos()[0].convertidoEm).toBeUndefined();
  });

  it('desfazer de "Fechado" para outra etapa devolve a data de conversão original', async () => {
    const { funil, contatos } = await montar({ 'vz.contatos': porId(contato('Ana', { fase: 'fechado', faseDesde: '2026-10-01T10:00:00.000Z', convertidoEm: 1234 })) });
    const m = await funil.mover(ref('Ana'), 'perdido');
    expect(contatos()[0].convertidoEm).toBeUndefined();
    await funil.desfazer(m!);
    expect(contatos()[0]).toMatchObject({ fase: 'fechado', faseDesde: '2026-10-01T10:00:00.000Z', convertidoEm: 1234 });
  });

  it('mover para a mesma etapa não faz nada (nem muda a data de entrada)', async () => {
    const { funil, contatos, chrome, repo } = await montar({ 'vz.contatos': porId(contato('Ana', { fase: 'novo', faseDesde: '2026-10-01T10:00:00.000Z' })) });
    await repo.carregar(); // a primeira leitura pode gravar o padrão (etiquetas/respostas iniciais)
    const antes = chrome.gravacoes;
    expect(await funil.mover(ref('Ana'), 'novo')).toBeNull();
    expect(chrome.gravacoes).toBe(antes);
    expect(contatos()[0].faseDesde).toBe('2026-10-01T10:00:00.000Z');
  });

  it('tirar do funil apaga etapa e data; o contato e as notas continuam; desfazer põe de volta; tirar quem não tem etapa é nada', async () => {
    const { funil, contatos } = await montar({ 'vz.contatos': porId(contato('Ana', { fase: 'orcamento', faseDesde: '2026-10-02T10:00:00.000Z', notas: [{ id: 'n', texto: 'ligar', criadaEm: 1 }] }), contato('Bia')) });
    const m = await funil.tirar(ref('Ana'));
    expect(m).toMatchObject({ para: null });
    const ana = contatos().find((c) => c.nome === 'Ana')!;
    expect(ana.fase).toBeUndefined();
    expect(ana.faseDesde).toBeUndefined();
    expect(ana.notas).toHaveLength(1);
    await funil.desfazer(m!);
    expect(contatos().find((c) => c.nome === 'Ana')).toMatchObject({ fase: 'orcamento', faseDesde: '2026-10-02T10:00:00.000Z' });
    expect(await funil.tirar(ref('Bia'))).toBeNull();
  });
});

describe('restaurarFase (puro)', () => {
  it('põe fase, data de entrada e conversão como estavam', () => {
    const c = contato('Ana');
    definirFase(c, 'fechado', 1000);
    restaurarFase(c, { fase: 'negociando', faseDesde: '2026-10-01T10:00:00.000Z' }, 2000);
    expect(c).toMatchObject({ fase: 'negociando', faseDesde: '2026-10-01T10:00:00.000Z', atualizadoEm: 2000 });
    expect(c.convertidoEm).toBeUndefined();
    restaurarFase(c, {}, 3000);
    expect(c.fase).toBeUndefined();
    expect(c.faseDesde).toBeUndefined();
  });
});
