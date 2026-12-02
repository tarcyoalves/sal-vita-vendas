// Triagem (0.7.75) com o CRM: o ServicoCrm de verdade contra o CRM falso (dados fictícios). Uma consulta por pedido, sem login nenhuma
// chamada, servidor antigo, lista cortada; e a IA: pedido limpo de dados pessoais, Orientações do dono, erros em português.

import { beforeEach, describe, expect, it } from 'vitest';
import { CHAVE_ORIENTACOES } from '../src/shared/orientacoes';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import { ServicoCrm } from '../src/shared/servico-crm';
import { TEXTOS_TRIAGEM_IA } from '../src/shared/servico-triagem';
import { instalarChromeFalso } from './ajuda/chrome-falso';
import { BASE, criarCrmFalso, EMAIL, SENHA, task, type CrmFalso } from './ajuda/crm-falso';

let crm: CrmFalso;
let servico: ServicoCrm;
let agora = new Date('2026-12-02T15:00:00Z').getTime();
let chrome: ReturnType<typeof instalarChromeFalso>;
const SITUACAO = 'zapCrm.situacaoLembretes';
const TRIAR = 'zapIa.triarConversa';
const DIA = 86_400_000;
const triagemBoa = { intencao: 'Quer 10 sacos.', precisaContatoAgora: 'sim', motivo: 'Pergunta sem resposta.', acaoSugerida: 'lembrete', dataSugeridaLembrete: '2026-12-10' };

async function entrar(): Promise<void> {
  await servico.definirUrl(BASE);
  expect((await servico.entrar(EMAIL, SENHA)).ok).toBe(true);
}

beforeEach(() => {
  chrome = instalarChromeFalso();
  agora = new Date('2026-12-02T15:00:00Z').getTime();
  crm = criarCrmFalso(
    [
      task({ id: 1, title: 'Ana Souza', phone: '84999990000', reminderDate: new Date(agora - 3 * DIA) }),
      task({ id: 2, title: 'Bia Lima', phone: '84988880000', reminderDate: new Date(agora + 5 * DIA) }),
      task({ id: 3, title: 'Caio Convertido', phone: '84977770000', reminderDate: new Date(agora - 2 * DIA), convertedAt: new Date(agora - DIA) }),
      task({ id: 4, title: 'Sem telefone', phone: null, reminderDate: new Date(agora + DIA) }),
      task({ id: 5, title: 'Concluída', phone: '84966660000', reminderDate: new Date(agora - DIA), status: 'completed' }),
    ],
    () => agora,
  );
  crm.triagemIa = { responder: () => ({ ok: true, triagem: triagemBoa, restantesHoje: 199 }) };
  servico = new ServicoCrm(new RepositorioLocal(), crm.transporte, () => agora, async () => '');
});

describe('zapCrm.situacaoLembretes: uma consulta', () => {
  it('sem login: nenhuma chamada de rede e o motivo é "sem login"', async () => {
    const r = await servico.situacaoLembretes();
    expect(r).toMatchObject({ ok: false, situacao: 'sem-login' });
    expect(crm.requisicoes).toHaveLength(0);
  });

  it('com login: UMA chamada traz futuros e vencidos (pendentes, com telefone; vencido só não convertido)', async () => {
    await entrar();
    const r = await servico.situacaoLembretes();
    expect(crm.chamadas(SITUACAO)).toHaveLength(1);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.valor.em).toBe(agora);
    expect(r.valor.truncado).toBe(false);
    expect(r.valor.itens.map((i) => [i.taskId, i.situacao]).sort()).toEqual([[1, 'vencido'], [2, 'futuro']]);
    expect(r.valor.itens[0]).toMatchObject({ titulo: 'Ana Souza', telefone: '84999990000', venceEm: agora - 3 * DIA });
  });

  it('cada pedido é uma chamada (não há cache escondido nem timer: quem decide quando é o painel)', async () => {
    await entrar();
    await servico.situacaoLembretes();
    await servico.situacaoLembretes();
    expect(crm.chamadas(SITUACAO)).toHaveLength(2);
  });

  it('lista cortada pelo servidor: avisa', async () => {
    await entrar();
    crm.agendamentosTruncados = true;
    const r = await servico.situacaoLembretes();
    expect(r.ok && r.valor.truncado).toBe(true);
  });

  it('servidor antigo (sem a consulta) e sem rede: falha em português, sem lançar', async () => {
    await entrar();
    crm.semSituacaoLembretes = true;
    const antigo = await servico.situacaoLembretes();
    expect(antigo).toMatchObject({ ok: false, situacao: 'falhou' });
    expect(!antigo.ok && antigo.motivo).toMatch(/ainda não tem esta consulta/);
    crm.semSituacaoLembretes = false;
    crm.semRede = true;
    expect(await servico.situacaoLembretes()).toMatchObject({ ok: false, situacao: 'falhou' });
  });

  it('resposta fora do contrato vira falha, não dado', async () => {
    const { snapshotDoServidor } = await import('../src/shared/servico-triagem');
    expect(snapshotDoServidor({ itens: 'x' }, 1)).toBeNull();
    expect(snapshotDoServidor({ itens: [{ taskId: 'a' }, null, { taskId: 1, titulo: 'a', reminderDate: 'lixo', situacao: 'futuro' }] }, 1)?.itens).toEqual([]);
  });
});

describe('zapIa.triarConversa', () => {
  const pedido = { mensagens: [{ de: 'cliente' as const, texto: 'Quero 10 sacos' }], primeiroNome: 'Ana', fase: 'negociando' as const, diasSemConversa: 2 };

  it('sem login: erro de sessão e nenhuma chamada', async () => {
    expect(await servico.triarConversa(pedido)).toMatchObject({ ok: false, motivo: 'sessao' });
    expect(crm.requisicoes).toHaveLength(0);
  });

  it('manda só o que deve: últimas 12, texto limpo de CPF/CNPJ/telefone/e-mail/PIX, só o primeiro nome, e as Orientações do dono', async () => {
    await entrar();
    chrome.dados.set(CHAVE_ORIENTACOES, 'Trate por você.');
    const cru = Array.from({ length: 14 }, (_, i) => ({ de: (i % 2 ? 'nos' : 'cliente') as 'nos' | 'cliente', texto: `msg ${i} cpf 123.456.789-09 cnpj 12.345.678/0001-95 tel (84) 99999-8888 mail ana@exemplo.com pix 123e4567-e89b-12d3-a456-426614174000` }));
    const r = await servico.triarConversa({ ...pedido, mensagens: cru, primeiroNome: 'Ana Souza' });
    expect(r).toMatchObject({ ok: true, valor: { precisaContatoAgora: 'sim', acaoSugerida: 'lembrete', dataSugeridaLembrete: '2026-12-10' } });
    const [c] = crm.chamadas(TRIAR);
    const entrada = c.entrada as { mensagens: unknown[]; primeiroNome?: string; fase?: string; diasSemConversa?: number; orientacoes?: string };
    expect(c.metodo).toBe('POST');
    expect(entrada.mensagens).toHaveLength(12);
    for (const vazado of ['123.456.789-09', '12.345.678/0001-95', '99999-8888', 'ana@exemplo.com', '123e4567', 'Souza']) expect(JSON.stringify(entrada)).not.toContain(vazado);
    expect(entrada).toMatchObject({ primeiroNome: 'Ana', fase: 'negociando', diasSemConversa: 2, orientacoes: 'Trate por você.' });
  });

  it('sem orientações e sem nome, os campos nem vão', async () => {
    await entrar();
    await servico.triarConversa({ mensagens: pedido.mensagens, primeiroNome: '84999998888' });
    expect(Object.keys(crm.chamadas(TRIAR)[0].entrada as object)).toEqual(['mensagens']);
  });

  it('limite diário e IA fora do ar (resposta ok:false do servidor) viram mensagem em português', async () => {
    await entrar();
    crm.triagemIa!.responder = () => ({ ok: false, codigo: 'limite_diario', mensagem: 'x' });
    expect(await servico.triarConversa(pedido)).toMatchObject({ ok: false, motivo: 'limite', erro: { mensagem: TEXTOS_TRIAGEM_IA.limite } });
    crm.triagemIa!.responder = () => ({ ok: false, codigo: 'ia_indisponivel', mensagem: 'x' });
    expect(await servico.triarConversa(pedido)).toMatchObject({ ok: false, motivo: 'indisponivel', erro: { mensagem: TEXTOS_TRIAGEM_IA.indisponivel } });
  });

  it('servidor antigo (sem a análise), 429 e sem rede', async () => {
    await entrar();
    crm.triagemIa = null;
    expect(await servico.triarConversa(pedido)).toMatchObject({ ok: false, erro: { mensagem: TEXTOS_TRIAGEM_IA.desatualizado } });
    crm.triagemIa = { responder: () => ({ erro: { status: 429, codigo: 'TOO_MANY_REQUESTS', mensagem: 'x' } }) };
    expect(await servico.triarConversa(pedido)).toMatchObject({ ok: false, motivo: 'limite' });
    crm.triagemIa = { responder: () => ({ ok: true, triagem: triagemBoa }) };
    crm.semRede = true;
    expect(await servico.triarConversa(pedido)).toMatchObject({ ok: false, motivo: 'rede' });
  });

  it('o que a IA devolve passa pela trava do cliente: texto com link/alegação vira o texto padrão; formato quebrado é erro', async () => {
    await entrar();
    crm.triagemIa!.responder = () => ({ ok: true, triagem: { ...triagemBoa, intencao: 'Quer sal 100% natural em www.x.com.br', acaoSugerida: 'responder' } });
    const r = await servico.triarConversa(pedido);
    expect(r.ok && r.valor.intencao).toMatch(/Leia a conversa/);
    crm.triagemIa!.responder = () => ({ ok: true, triagem: { precisaContatoAgora: 'talvez' } });
    expect(await servico.triarConversa(pedido)).toMatchObject({ ok: false, erro: { mensagem: TEXTOS_TRIAGEM_IA.generico } });
  });
});
