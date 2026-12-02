// 0.7.74: o ServicoCrm com a sugestão de resposta (CRM falso; dados fictícios): estado do admin com validade de 1 hora, só pergunta de
// novo no clique, sem login nem rede, pedido limpo (CPF/CNPJ/telefone/e-mail/PIX), Orientações e estilo do dono, e erros em português.

import { beforeEach, describe, expect, it } from 'vitest';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import { CHAVE_ORIENTACOES } from '../src/shared/orientacoes';
import { CHAVE_ESTADO_SUGESTAO, sugestaoSeguraNoCliente } from '../src/shared/servico-sugestao-resposta';
import { ServicoCrm } from '../src/shared/servico-crm';
import { ESPERA_APOS_FALHA_MS, TEXTOS, VALIDADE_ESTADO_ADMIN_MS } from '../src/shared/sugestao-resposta';
import { instalarChromeFalso } from './ajuda/chrome-falso';
import { BASE, criarCrmFalso, EMAIL, SENHA, type CrmFalso } from './ajuda/crm-falso';

let crm: CrmFalso;
let servico: ServicoCrm;
let agora = new Date('2026-12-02T15:00:00Z').getTime();
let estiloDoDono = '';
let chrome: ReturnType<typeof instalarChromeFalso>;

const ESTADO = 'zapIa.estadoSugestaoResposta';
const SUGERIR = 'zapIa.sugerirResposta';
const pedidoBasico = { mensagens: [{ de: 'cliente' as const, texto: 'Quanto custa o saco de 25 kg?' }], primeiroNome: 'Ana' };

async function entrar(): Promise<void> {
  await servico.definirUrl(BASE);
  expect((await servico.entrar(EMAIL, SENHA)).ok).toBe(true);
}

beforeEach(() => {
  chrome = instalarChromeFalso();
  agora = new Date('2026-12-02T15:00:00Z').getTime();
  estiloDoDono = '';
  crm = criarCrmFalso([], () => agora);
  crm.sugestaoResposta = { ligado: true, responder: () => ({ sugestoes: ['Oi, Ana! Qual a quantidade que você precisa?', 'Posso confirmar o valor e te retorno já já.'] }) };
  servico = new ServicoCrm(new RepositorioLocal(), crm.transporte, () => agora, async () => estiloDoDono);
});

describe('estado "o admin ligou?"', () => {
  it('sem login: erro de sessão e NENHUMA chamada de rede', async () => {
    const r = await servico.sugestaoRespostaEstado();
    expect(r).toMatchObject({ ok: false, motivo: 'sessao' });
    expect(crm.requisicoes).toHaveLength(0);
  });

  it('com login: consulta uma vez e usa o guardado por 1 hora; depois consulta de novo', async () => {
    await entrar();
    const antes = crm.chamadas(ESTADO).length;
    expect(await servico.sugestaoRespostaEstado()).toMatchObject({ ok: true, valor: { ligado: true } });
    expect(await servico.sugestaoRespostaEstado()).toMatchObject({ ok: true, valor: { ligado: true } });
    agora += VALIDADE_ESTADO_ADMIN_MS - 1000;
    await servico.sugestaoRespostaEstado();
    expect(crm.chamadas(ESTADO).length - antes).toBe(1);
    agora += 2000;
    crm.sugestaoResposta!.ligado = false;
    expect(await servico.sugestaoRespostaEstado()).toMatchObject({ ok: true, valor: { ligado: false } });
    expect(crm.chamadas(ESTADO).length - antes).toBe(2);
  });

  it('o clique (forcar) sempre consulta o servidor', async () => {
    await entrar();
    await servico.sugestaoRespostaEstado();
    crm.sugestaoResposta!.ligado = false;
    expect(await servico.sugestaoRespostaEstado({ forcar: true })).toMatchObject({ ok: true, valor: { ligado: false } });
    expect(crm.chamadas(ESTADO)).toHaveLength(2);
  });

  it('servidor sem a função (anterior): erro, não liga; depois da falha espera 10 min antes de tentar de novo (sem insistir)', async () => {
    crm.sugestaoResposta = null;
    await entrar();
    const r = await servico.sugestaoRespostaEstado();
    expect(r.ok).toBe(false);
    expect(crm.chamadas(ESTADO)).toHaveLength(1);
    expect(await servico.sugestaoRespostaEstado()).toMatchObject({ ok: false, motivo: 'rede' });
    expect(crm.chamadas(ESTADO)).toHaveLength(1);
    agora += ESPERA_APOS_FALHA_MS + 1000;
    await servico.sugestaoRespostaEstado();
    expect(crm.chamadas(ESTADO)).toHaveLength(2);
  });

  it('sem rede: erro em português e nada de ligado', async () => {
    await entrar();
    crm.semRede = true;
    const r = await servico.sugestaoRespostaEstado();
    expect(r).toMatchObject({ ok: false, motivo: 'rede' });
  });
});

describe('sugerir', () => {
  it('sem login: erro e nenhuma chamada', async () => {
    expect(await servico.sugerirResposta(pedidoBasico)).toMatchObject({ ok: false, motivo: 'sessao' });
    expect(crm.requisicoes).toHaveLength(0);
  });

  it('manda só o que deve: últimas 12, texto limpo de CPF/CNPJ/telefone/e-mail/PIX (mesmo que quem chamou não tenha limpado), nome, estilo do dono e Orientações', async () => {
    await entrar();
    estiloDoDono = 'Curto e cordial. Meu e-mail dono@exemplo.com';
    chrome.dados.set(CHAVE_ORIENTACOES, 'Trate por você. Nunca fale de preço.');
    const cru = Array.from({ length: 14 }, (_, i) => ({ de: (i % 2 ? 'nos' : 'cliente') as 'nos' | 'cliente', texto: `msg ${i} cpf 123.456.789-09 cnpj 12.345.678/0001-95 tel (84) 99999-8888 mail ana@exemplo.com pix 123e4567-e89b-12d3-a456-426614174000` }));
    const r = await servico.sugerirResposta({ mensagens: cru, primeiroNome: '84999998888' });
    expect(r).toMatchObject({ ok: true });
    const [chamada] = crm.chamadas(SUGERIR);
    const entrada = chamada.entrada as { mensagens: unknown[]; primeiroNome?: string; estilo?: string; orientacoes?: string };
    expect(entrada.mensagens).toHaveLength(12);
    const tudo = JSON.stringify(entrada);
    for (const vazado of ['123.456.789-09', '12.345.678/0001-95', '99999-8888', 'ana@exemplo.com', '123e4567', 'dono@exemplo.com', '84999998888']) expect(tudo).not.toContain(vazado);
    expect(entrada.primeiroNome).toBeUndefined();
    expect(entrada.orientacoes).toBe('Trate por você. Nunca fale de preço.');
    expect(entrada.estilo).toContain('Curto e cordial');
    expect(chamada.metodo).toBe('POST');
  });

  it('sem estilo e sem Orientações, os campos nem vão', async () => {
    await entrar();
    await servico.sugerirResposta(pedidoBasico);
    const entrada = crm.chamadas(SUGERIR)[0].entrada as Record<string, unknown>;
    expect(Object.keys(entrada).sort()).toEqual(['mensagens', 'primeiroNome']);
  });

  it('devolve até 2 sugestões; a de dentro do cliente que fere a trava (termo proibido, link, R$, %) é descartada', async () => {
    await entrar();
    crm.sugestaoResposta!.responder = () => ({ sugestoes: ['Nosso sal é natural e puro!', 'Custa R$ 30 o saco.', 'Veja em www.salvita.com.br', 'Oi, Ana! Qual a cidade?', 'Posso te ligar para confirmar?', 'Terceira boa que não entra.'] });
    const r = await servico.sugerirResposta(pedidoBasico);
    expect(r).toEqual({ ok: true, valor: { sugestoes: ['Oi, Ana! Qual a cidade?', 'Posso te ligar para confirmar?'] } });
  });

  it('se nada passar na trava do cliente: "A IA não gerou uma sugestão segura"', async () => {
    await entrar();
    crm.sugestaoResposta!.responder = () => ({ sugestoes: ['Sem aditivos, 100% natural.'] });
    expect(await servico.sugerirResposta(pedidoBasico)).toMatchObject({ ok: false, motivo: 'insegura', erro: { mensagem: TEXTOS.insegura } });
  });

  it('desligada pelo admin: erro claro e o estado guardado vira "desligado" (o botão some na hora)', async () => {
    await entrar();
    await servico.sugestaoRespostaEstado();
    crm.sugestaoResposta!.ligado = false;
    const r = await servico.sugerirResposta(pedidoBasico);
    expect(r).toMatchObject({ ok: false, motivo: 'desligada', erro: { mensagem: TEXTOS.desligadaPeloAdmin } });
    expect(await servico.sugestaoRespostaEstado()).toMatchObject({ ok: true, valor: { ligado: false } });
    expect(chrome.dados.get(CHAVE_ESTADO_SUGESTAO)).toMatchObject({ ligado: false });
  });

  it.each([
    [503, 'SERVICE_UNAVAILABLE', 'A IA está indisponível agora. Tente de novo mais tarde; nada foi enviado.', 'indisponivel', TEXTOS.indisponivel],
    [429, 'TOO_MANY_REQUESTS', 'Limite diário de uso da IA atingido para o seu usuário. Volta a liberar amanhã.', 'limite', TEXTOS.limiteDiario],
    [422, 'UNPROCESSABLE_CONTENT', 'A IA não gerou uma sugestão segura. Escreva a resposta você mesmo; nada foi enviado.', 'insegura', TEXTOS.insegura],
  ])('erro do servidor %i vira mensagem em português', async (status, codigo, mensagem, motivo, texto) => {
    await entrar();
    crm.sugestaoResposta!.responder = () => ({ erro: { status, codigo, mensagem } });
    expect(await servico.sugerirResposta(pedidoBasico)).toMatchObject({ ok: false, motivo, erro: { mensagem: texto } });
  });

  it('sem rede: mensagem de rede, sem inventar sugestão', async () => {
    await entrar();
    crm.semRede = true;
    expect(await servico.sugerirResposta(pedidoBasico)).toMatchObject({ ok: false, motivo: 'rede' });
  });

  it('sessão que caiu no meio: pede para entrar de novo', async () => {
    await entrar();
    crm.logado = false;
    expect(await servico.sugerirResposta(pedidoBasico)).toMatchObject({ ok: false, motivo: 'sessao', erro: { mensagem: TEXTOS.semLogin } });
  });
});

describe('trava do lado do cliente', () => {
  it.each(['Sem aditivos', 'Tem iodo natural', 'Temos +80 minerais', 'Hidrata e dá energia', 'veja salvita.com.br', 'R$ 20', '10% de desconto'])('reprova "%s"', (t) => {
    expect(sugestaoSeguraNoCliente(t)).toBe(false);
  });
  it('aprova texto neutro', () => {
    expect(sugestaoSeguraNoCliente('Oi, Ana! Qual a cidade da entrega?')).toBe(true);
  });
});
