// 0.7.73: sugestões com um clique, regras PURAS (dados fictícios): cada gatilho (palavra inteira, acento, caixa, contato novo, borda das X horas,
// expediente em Fortaleza), cada ação, limite de 2 cartões, "Agora não" por 24 h, interruptor geral desligado = nada, só respostas já cadastradas.

import { describe, expect, it } from 'vitest';
import type { Etiqueta, RespostaRapida } from '../src/shared/crm-tipos';
import {
  configSugestoesPadrao,
  contemPalavraInteira,
  dentroDoExpediente,
  EXPEDIENTE_PADRAO,
  mesclarSugestoes,
  normalizarConfigSugestoes,
  podar,
  registrarAplicada,
  registrarVisto,
  regrasDeExemplo,
  silenciar,
  SILENCIO_MS,
  sugestoesParaConversa,
  textoDaNota,
  textoDaSugestao,
  type ConfigSugestoes,
  type ContextoSugestao,
  type MensagemParaRegra,
  type RegraSugestao,
} from '../src/shared/sugestoes';

const AGORA = new Date('2026-10-21T15:00:00Z'); // quarta, 12:00 em Fortaleza
const haHoras = (h: number, de = AGORA) => de.getTime() - h * 3_600_000;
const cliente = (texto: string, quando: number | null = haHoras(1)): MensagemParaRegra => ({ de: 'cliente', texto, quando });
const eu = (texto: string, quando: number | null = haHoras(1)): MensagemParaRegra => ({ de: 'eu', texto, quando });
const ETIQUETAS: Etiqueta[] = [{ id: 'e1', nome: 'Quente', cor: '#c62828' }];
const RESPOSTAS: RespostaRapida[] = [
  { id: 'r1', titulo: 'Ausência', atalho: 'aus', texto: 'Olá! Estamos fora do expediente. Respondemos amanhã.' },
  { id: 'r2', titulo: 'Tabela de preços', atalho: 'tab', texto: 'Segue a tabela.' },
];

function ctx(extra: Partial<ContextoSugestao> = {}): ContextoSugestao {
  return { agora: AGORA, chave: 'ana souza cliente', nome: 'Ana Souza Cliente', mensagens: [cliente('Oi')], contato: null, etiquetas: ETIQUETAS, respostas: RESPOSTAS, ...extra };
}

/** Configuração ligada, só com as regras dadas (todas ligadas). */
function cfg(regras: RegraSugestao[], extra: Partial<ConfigSugestoes> = {}): ConfigSugestoes {
  return { ...configSugestoesPadrao(), ligadas: true, regras: regras.map((r) => ({ ...r, ligada: true })), ...extra };
}
const exemplo = (id: string): RegraSugestao => regrasDeExemplo().find((r) => r.id === id) as RegraSugestao;
const regra = (r: Partial<RegraSugestao> & Pick<RegraSugestao, 'id' | 'gatilho' | 'acao'>): RegraSugestao => ({ nome: r.id, ligada: true, ...r });

describe('padrão: tudo desligado, 4 regras de exemplo', () => {
  it('interruptor geral desligado e nenhuma das 4 regras de exemplo ligada', () => {
    const p = configSugestoesPadrao();
    expect(p.ligadas).toBe(false);
    expect(p.regras.map((r) => r.id)).toEqual(['exemplo-preco', 'exemplo-novo', 'exemplo-espera', 'exemplo-ausencia']);
    expect(p.regras.every((r) => r.ligada === false && r.exemplo === true)).toBe(true);
  });

  it('as 4 regras de exemplo fazem o que o dono pediu', () => {
    const [preco, novo, espera, ausencia] = regrasDeExemplo();
    expect(preco.gatilho).toMatchObject({ tipo: 'palavras' });
    expect((preco.gatilho as { palavras: string[] }).palavras).toEqual(expect.arrayContaining(['preço', 'valor', 'cotação']));
    expect(preco.acao).toEqual({ tipo: 'etapa', fase: 'orcamento' });
    expect(novo).toMatchObject({ gatilho: { tipo: 'contato_novo' }, acao: { tipo: 'etapa', fase: 'novo' } });
    expect(espera).toMatchObject({ gatilho: { tipo: 'sem_resposta_nossa', horas: 4 }, acao: { tipo: 'lembrete', quantidade: 1, unidade: 'horas' } });
    expect(ausencia).toMatchObject({ gatilho: { tipo: 'fora_expediente' }, acao: { tipo: 'resposta' } });
  });

  it('interruptor geral desligado: nada aparece, mesmo com todas as regras ligadas e o gatilho valendo', () => {
    const c = { ...cfg(regrasDeExemplo()), ligadas: false };
    expect(sugestoesParaConversa(c, ctx({ mensagens: [cliente('Qual o preço?')] }))).toEqual([]);
  });

  it('com o interruptor ligado mas as regras de exemplo desligadas, nada aparece', () => {
    const c = { ...configSugestoesPadrao(), ligadas: true };
    expect(sugestoesParaConversa(c, ctx({ mensagens: [cliente('Qual o preço?')] }))).toEqual([]);
  });
});

describe('gatilho: palavras (última mensagem recebida)', () => {
  const r = cfg([exemplo('exemplo-preco')]);
  const acha = (texto: string) => sugestoesParaConversa(r, ctx({ mensagens: [cliente(texto)] }));

  it('acha palavra com acento, maiúscula e pontuação', () => {
    expect(acha('Qual o PREÇO do saco?')).toHaveLength(1);
    expect(acha('quero uma cotacao, por favor')).toHaveLength(1);
    expect(acha('Bom dia! Valor?')).toHaveLength(1);
  });

  it('expressão com mais de uma palavra', () => {
    expect(acha('Quanto   custa o frete?')).toHaveLength(1);
  });

  it('só palavra INTEIRA: "valores", "precoce" e "invalor" não casam', () => {
    expect(contemPalavraInteira('os valores subiram', 'valor')).toBe(false);
    expect(contemPalavraInteira('tomate precoce', 'preco')).toBe(false);
    expect(contemPalavraInteira('invalor', 'valor')).toBe(false);
    expect(contemPalavraInteira('o valor', 'valor')).toBe(true);
    expect(contemPalavraInteira('valor.', 'valor')).toBe(true);
    expect(acha('os valores subiram')).toEqual([]);
  });

  it('olha a ÚLTIMA mensagem RECEBIDA: a mensagem mais velha do cliente não vale; as minhas são ignoradas', () => {
    expect(sugestoesParaConversa(r, ctx({ mensagens: [cliente('Qual o preço?'), cliente('Obrigado')] }))).toEqual([]);
    expect(sugestoesParaConversa(r, ctx({ mensagens: [cliente('Qual o preço?'), eu('R$ 30 o saco')] }))).toHaveLength(1);
    expect(sugestoesParaConversa(r, ctx({ mensagens: [eu('Nosso preço é bom')] }))).toEqual([]);
  });

  it('o texto da sugestão traz a palavra achada, em português simples', () => {
    const [s] = acha('Qual o preço?');
    expect(textoDaSugestao(s)).toBe('Sugestão: mover para Orçamento (cliente escreveu "preço").');
    expect(s.botao).toBe('Aplicar');
  });
});

describe('gatilho: contato novo', () => {
  const r = cfg([exemplo('exemplo-novo')]);

  it('sem fase, sem nota, sem etiqueta e primeira vez: sugere', () => {
    expect(sugestoesParaConversa(r, ctx())).toHaveLength(1);
    const com = { ...ctx(), contato: { notas: 0, etiquetas: [], lembretesPendentes: 0 } };
    expect(sugestoesParaConversa(r, com)).toHaveLength(1);
  });

  it('com fase, com nota ou com etiqueta: não é contato novo', () => {
    expect(sugestoesParaConversa(r, ctx({ contato: { fase: 'negociando', notas: 0, etiquetas: [], lembretesPendentes: 0 } }))).toEqual([]);
    expect(sugestoesParaConversa(r, ctx({ contato: { notas: 1, etiquetas: [], lembretesPendentes: 0 } }))).toEqual([]);
    expect(sugestoesParaConversa(r, ctx({ contato: { notas: 0, etiquetas: ['e1'], lembretesPendentes: 0 } }))).toEqual([]);
  });

  it('só vale na janela de 48 h desde a primeira vez que a conversa foi vista', () => {
    const visto = (h: number) => registrarVisto(r, 'ana souza cliente', new Date(haHoras(h)));
    expect(sugestoesParaConversa(visto(47), ctx())).toHaveLength(1);
    expect(sugestoesParaConversa(visto(49), ctx())).toEqual([]);
  });

  it('registrarVisto grava só a primeira vez (devolve a mesma configuração depois)', () => {
    const a = registrarVisto(r, 'k', AGORA);
    expect(a.vistos.k).toBe(AGORA.getTime());
    expect(registrarVisto(a, 'k', new Date(AGORA.getTime() + 999))).toBe(a);
  });
});

describe('gatilho: cliente esperando há X horas', () => {
  const r = cfg([exemplo('exemplo-espera')]);
  const com = (horas: number, extra = 0) => sugestoesParaConversa(r, ctx({ mensagens: [eu('Oi'), cliente('Alô?', haHoras(horas) - extra)] }));

  it('borda: exatamente 4 h conta; 1 ms a menos não', () => {
    expect(com(4)).toHaveLength(1);
    expect(com(4, -1)).toEqual([]); // chegou 1 ms depois = 3 h 59 min 59,999 s
    expect(com(4, 1)).toHaveLength(1);
    expect(com(3.99)).toEqual([]);
    expect(com(30)).toHaveLength(1);
  });

  it('só quando a última mensagem é do cliente (se eu respondi por último, não há espera)', () => {
    expect(sugestoesParaConversa(r, ctx({ mensagens: [cliente('Alô?', haHoras(10)), eu('Já vou ver', haHoras(9))] }))).toEqual([]);
  });

  it('mensagem sem hora lida: não dá para saber, não sugere', () => {
    expect(sugestoesParaConversa(r, ctx({ mensagens: [cliente('Alô?', null)] }))).toEqual([]);
  });

  it('sugere um lembrete para daqui a 1 hora (a hora do lembrete é a de agora + 1 h)', () => {
    const [s] = com(5);
    expect(s.acao).toEqual({ tipo: 'lembrete', venceEm: AGORA.getTime() + 3_600_000, quantidade: 1, unidade: 'horas' });
    expect(s.acaoTexto).toBe('criar lembrete em 1 hora');
  });

  it('já tem lembrete pendente: não sugere de novo', () => {
    expect(sugestoesParaConversa(r, ctx({ mensagens: [cliente('Alô?', haHoras(9))], contato: { notas: 0, etiquetas: [], lembretesPendentes: 1 } }))).toEqual([]);
  });

  it('o número de horas é configurável', () => {
    const r2 = cfg([regra({ id: 'x', gatilho: { tipo: 'sem_resposta_nossa', horas: 24 }, acao: { tipo: 'lembrete', quantidade: 2, unidade: 'dias' } })]);
    expect(sugestoesParaConversa(r2, ctx({ mensagens: [cliente('?', haHoras(23))] }))).toEqual([]);
    const [s] = sugestoesParaConversa(r2, ctx({ mensagens: [cliente('?', haHoras(24))] }));
    expect(s.acaoTexto).toBe('criar lembrete em 2 dias');
  });
});

describe('gatilho: fora do expediente (Fortaleza)', () => {
  const r = cfg([exemplo('exemplo-ausencia')]);
  const em = (iso: string) => sugestoesParaConversa(r, ctx({ agora: new Date(iso), mensagens: [cliente('Oi', new Date(iso).getTime() - 60_000)] }));

  it('usa o fuso de Fortaleza, não o UTC', () => {
    expect(em('2026-10-21T10:30:00Z')).toHaveLength(1); // 07:30 em Fortaleza: antes de abrir
    expect(em('2026-10-21T20:30:00Z')).toEqual([]); // 17:30 em Fortaleza: ainda aberto (20:30 em UTC)
  });

  it('bordas de segunda a sexta: 08:00 já é dentro; 18:00 já é fora', () => {
    expect(em('2026-10-21T10:59:00Z')).toHaveLength(1); // 07:59
    expect(em('2026-10-21T11:00:00Z')).toEqual([]); // 08:00
    expect(em('2026-10-21T20:59:00Z')).toEqual([]); // 17:59
    expect(em('2026-10-21T21:00:00Z')).toHaveLength(1); // 18:00
  });

  it('sábado até 12:00 (configurável); domingo sempre fora', () => {
    expect(em('2026-10-24T14:59:00Z')).toEqual([]); // sábado 11:59
    expect(em('2026-10-24T15:00:00Z')).toHaveLength(1); // sábado 12:00
    expect(em('2026-10-25T15:00:00Z')).toHaveLength(1); // domingo ao meio-dia
    const semSabado = { ...EXPEDIENTE_PADRAO, sabado: false };
    expect(dentroDoExpediente(new Date('2026-10-24T13:00:00Z'), semSabado)).toBe(false);
  });

  it('horário configurável', () => {
    const e = { inicio: '09:30', fim: '17:00', sabado: false, sabadoFim: '12:00' };
    expect(dentroDoExpediente(new Date('2026-10-21T12:29:00Z'), e)).toBe(false); // 09:29
    expect(dentroDoExpediente(new Date('2026-10-21T12:30:00Z'), e)).toBe(true); // 09:30
  });

  it('só quando o cliente escreveu por último; sugere a resposta de ausência JÁ cadastrada', () => {
    const noite = new Date('2026-10-21T23:00:00Z');
    expect(sugestoesParaConversa(r, ctx({ agora: noite, mensagens: [eu('Boa noite')] }))).toEqual([]);
    const [s] = sugestoesParaConversa(r, ctx({ agora: noite, mensagens: [cliente('Oi', noite.getTime() - 1000)] }));
    expect(s.botao).toBe('Usar');
    expect(s.acao).toEqual({ tipo: 'resposta', resposta: RESPOSTAS[0] });
    expect(textoDaSugestao(s)).toBe('Sugestão: usar a resposta rápida "Ausência" (fora do expediente).');
  });

  it('sem resposta de ausência cadastrada: a sugestão simplesmente não aparece (nada é inventado)', () => {
    const noite = new Date('2026-10-21T23:00:00Z');
    expect(sugestoesParaConversa(r, ctx({ agora: noite, respostas: [RESPOSTAS[1]], mensagens: [cliente('Oi', noite.getTime() - 1000)] }))).toEqual([]);
    expect(sugestoesParaConversa(r, ctx({ agora: noite, respostas: [], mensagens: [cliente('Oi', noite.getTime() - 1000)] }))).toEqual([]);
  });

  it('a resposta pode ser escolhida pelo id; o texto vem sempre do cadastro do dono', () => {
    const noite = new Date('2026-10-21T23:00:00Z');
    const r2 = cfg([regra({ id: 'x', gatilho: { tipo: 'fora_expediente' }, acao: { tipo: 'resposta', respostaId: 'r2', procurar: '' } })]);
    const [s] = sugestoesParaConversa(r2, ctx({ agora: noite, mensagens: [cliente('Oi', noite.getTime() - 1000)] }));
    expect(s.acao).toEqual({ tipo: 'resposta', resposta: RESPOSTAS[1] });
  });
});

describe('ações: o que é sugerido e quando deixa de ser', () => {
  const palavra = (acao: RegraSugestao['acao']) => cfg([regra({ id: 'x', gatilho: { tipo: 'palavras', palavras: ['preço'] }, acao })]);
  const msg = { mensagens: [cliente('preço?')] };

  it('etapa: não sugere se o contato já está nela', () => {
    expect(sugestoesParaConversa(palavra({ tipo: 'etapa', fase: 'orcamento' }), ctx({ ...msg, contato: { fase: 'orcamento', notas: 0, etiquetas: [], lembretesPendentes: 0 } }))).toEqual([]);
    expect(sugestoesParaConversa(palavra({ tipo: 'etapa', fase: 'orcamento' }), ctx({ ...msg, contato: { fase: 'novo', notas: 0, etiquetas: [], lembretesPendentes: 0 } }))).toHaveLength(1);
  });

  it('etiqueta: não sugere se o contato já tem (compara o nome sem acento nem caixa)', () => {
    const r = palavra({ tipo: 'etiqueta', etiqueta: 'quente' });
    expect(sugestoesParaConversa(r, ctx({ ...msg, contato: { notas: 0, etiquetas: ['e1'], lembretesPendentes: 0 } }))).toEqual([]);
    const [s] = sugestoesParaConversa(r, ctx(msg));
    expect(s.acaoTexto).toBe('aplicar a etiqueta "quente"');
  });
});

describe('limite de 2 sugestões e "Agora não"', () => {
  const tres = cfg([
    regra({ id: 'a', gatilho: { tipo: 'palavras', palavras: ['preço'] }, acao: { tipo: 'etapa', fase: 'orcamento' } }),
    regra({ id: 'b', gatilho: { tipo: 'palavras', palavras: ['preço'] }, acao: { tipo: 'etiqueta', etiqueta: 'Quente' } }),
    regra({ id: 'c', gatilho: { tipo: 'palavras', palavras: ['preço'] }, acao: { tipo: 'lembrete', quantidade: 1, unidade: 'dias' } }),
  ]);
  const c = ctx({ mensagens: [cliente('preço?')] });

  it('no máximo 2 cartões, na ordem das regras', () => {
    expect(sugestoesParaConversa(tres, c).map((s) => s.regraId)).toEqual(['a', 'b']);
  });

  it('"Agora não" silencia a regra para ESTE contato por 24 h; a terceira regra passa a aparecer', () => {
    const s = silenciar(tres, 'a', 'ana souza cliente', AGORA);
    expect(s.silenciadas['a|ana souza cliente']).toBe(AGORA.getTime() + SILENCIO_MS);
    expect(s.contadores.a).toEqual({ aplicadas: 0, agoraNao: 1 });
    expect(sugestoesParaConversa(s, c).map((x) => x.regraId)).toEqual(['b', 'c']);
  });

  it('borda das 24 h: 1 ms antes continua em silêncio; na hora, volta', () => {
    const s = silenciar(tres, 'a', 'ana souza cliente', AGORA);
    const antes = new Date(AGORA.getTime() + SILENCIO_MS - 1);
    const depois = new Date(AGORA.getTime() + SILENCIO_MS);
    expect(sugestoesParaConversa(s, { ...c, agora: antes }).map((x) => x.regraId)).toEqual(['b', 'c']);
    expect(sugestoesParaConversa(s, { ...c, agora: depois }).map((x) => x.regraId)).toEqual(['a', 'b']);
  });

  it('silenciar para um contato não silencia para outro', () => {
    const s = silenciar(tres, 'a', 'ana souza cliente', AGORA);
    expect(sugestoesParaConversa(s, { ...c, chave: 'bia cliente' }).map((x) => x.regraId)).toEqual(['a', 'b']);
  });

  it('aplicar conta e também descansa a regra por 24 h para o contato', () => {
    const s = registrarAplicada(tres, 'a', 'ana souza cliente', AGORA);
    expect(s.contadores.a).toEqual({ aplicadas: 1, agoraNao: 0 });
    expect(sugestoesParaConversa(s, c).map((x) => x.regraId)).toEqual(['b', 'c']);
  });

  it('regra desligada não entra', () => {
    const r = { ...tres, regras: tres.regras.map((x) => (x.id === 'a' ? { ...x, ligada: false } : x)) };
    expect(sugestoesParaConversa(r, c).map((x) => x.regraId)).toEqual(['b', 'c']);
  });

  it('podar tira o que venceu; devolve a mesma configuração se nada saiu', () => {
    const s = silenciar(tres, 'a', 'k', AGORA);
    expect(podar(s, AGORA)).toBe(s);
    const depois = podar(s, new Date(AGORA.getTime() + SILENCIO_MS + 1));
    expect(depois.silenciadas).toEqual({});
  });
});

describe('a nota que fica no contato', () => {
  it('"Sugestão aplicada: ..." com a ação e o motivo', () => {
    const [s] = sugestoesParaConversa(cfg([exemplo('exemplo-preco')]), ctx({ mensagens: [cliente('Qual o preço?')] }));
    expect(textoDaNota(s)).toBe('Sugestão aplicada: mover para Orçamento (cliente escreveu "preço").');
  });
});

describe('leitura defensiva e mesclagem (backup)', () => {
  it('sem nada guardado (ou lixo): o padrão, desligado', () => {
    for (const lixo of [undefined, null, 'x', 5, [], {}]) {
      const c = normalizarConfigSugestoes(lixo);
      expect(c.ligadas).toBe(false);
      expect(c.regras.every((r) => !r.ligada)).toBe(true);
    }
    expect(normalizarConfigSugestoes(undefined).regras).toHaveLength(4);
  });

  it('descarta regra quebrada, repetida, e limita palavras e horas', () => {
    const c = normalizarConfigSugestoes({
      ligadas: true,
      regras: [
        { id: 'ok', nome: 'Ok', ligada: true, gatilho: { tipo: 'palavras', palavras: ['preço', '', '  '] }, acao: { tipo: 'etapa', fase: 'orcamento' } },
        { id: 'ok', nome: 'Repetida', ligada: true, gatilho: { tipo: 'contato_novo' }, acao: { tipo: 'etapa', fase: 'novo' } },
        { id: 'ruim1', nome: 'Fase inválida', gatilho: { tipo: 'contato_novo' }, acao: { tipo: 'etapa', fase: 'xyz' } },
        { id: 'ruim2', nome: 'Sem palavras', gatilho: { tipo: 'palavras', palavras: [] }, acao: { tipo: 'etapa', fase: 'novo' } },
        { id: 'ruim3', nome: 'Gatilho desconhecido', gatilho: { tipo: 'mágica' }, acao: { tipo: 'etapa', fase: 'novo' } },
        { id: 'h', nome: 'Horas', gatilho: { tipo: 'sem_resposta_nossa', horas: 99999 }, acao: { tipo: 'lembrete', quantidade: 500, unidade: 'dias' } },
      ],
    });
    expect(c.regras.map((r) => r.id)).toEqual(['ok', 'h']);
    expect(c.regras[0].gatilho).toEqual({ tipo: 'palavras', palavras: ['preço'] });
    expect(c.regras[1]).toMatchObject({ gatilho: { horas: 720 }, acao: { quantidade: 90 } });
    expect(c.ligadas).toBe(true);
  });

  it('o dono apagou todas as regras: continua sem regras (não volta os exemplos)', () => {
    expect(normalizarConfigSugestoes({ ligadas: false, regras: [] }).regras).toEqual([]);
  });

  it('expediente com horário sem sentido volta ao padrão', () => {
    expect(normalizarConfigSugestoes({ expediente: { inicio: '18:00', fim: '08:00' } }).expediente).toEqual(EXPEDIENTE_PADRAO);
    expect(normalizarConfigSugestoes({ expediente: { inicio: '25:99' } }).expediente.inicio).toBe('08:00');
  });

  it('mesclar: o que existe vence (inclusive o interruptor); entram as regras novas; sem nada guardado, vale o backup', () => {
    const atual: ConfigSugestoes = { ...configSugestoesPadrao(), ligadas: false, regras: [exemplo('exemplo-preco')] };
    const vindo: ConfigSugestoes = { ...configSugestoesPadrao(), ligadas: true, regras: [{ ...exemplo('exemplo-preco'), nome: 'Outro nome' }, exemplo('exemplo-novo')], contadores: { 'exemplo-preco': { aplicadas: 3, agoraNao: 1 } } };
    const m = mesclarSugestoes(atual, vindo, 'mesclar');
    expect(m.ligadas).toBe(false);
    expect(m.regras.map((r) => [r.id, r.nome])).toEqual([['exemplo-preco', 'Perguntou preço, valor ou cotação'], ['exemplo-novo', 'Contato novo']]);
    expect(m.contadores['exemplo-preco']).toEqual({ aplicadas: 3, agoraNao: 1 });
    const s = mesclarSugestoes(atual, vindo, 'substituir');
    expect(s.regras).toHaveLength(2);
    expect(s.ligadas).toBe(true); // "substituir tudo": vale o que o dono deixou no backup
    expect(mesclarSugestoes(atual, vindo, 'mesclar', false)).toEqual(vindo); // computador que nunca configurou as sugestões
  });
});
