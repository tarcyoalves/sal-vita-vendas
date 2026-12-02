import { beforeEach, describe, expect, it, vi } from 'vitest';

// Sugestão de resposta com IA do Vita Zap. LLM e banco são mockados: nada de rede, nada de Neon. Dados fictícios.
const mocks = vi.hoisted(() => {
  process.env.JWT_SECRET = 'teste-jwt-secret-apenas-para-vitest-0123456789';
  return { completeWithFallback: vi.fn(), valor: undefined as string | undefined, gravado: [] as unknown[] };
});
vi.mock('../server/lib/llm', () => ({ completeWithFallback: mocks.completeWithFallback }));
vi.mock('../server/db', () => ({
  db: {
    select: () => ({ from: () => ({ where: async () => (mocks.valor === undefined ? [] : [{ value: mocks.valor }]) }) }),
    insert: () => ({
      values: (v: { value: string }) => ({
        onConflictDoUpdate: async () => {
          mocks.gravado.push(v.value);
          mocks.valor = v.value;
        },
      }),
    }),
  },
  sql: vi.fn(),
}));

import { zapIaRouter } from '../server/routers/zapIa';
import {
  LIMITE_DIARIO_SUGESTOES_RESPOSTA,
  MAX_SUGESTAO,
  extrairCandidatas,
  filtrarSugestoes,
  gerarSugestoesResposta,
  mascararDadosSensiveis,
  montarPromptResposta,
  respostaInputSchema,
  sugestaoRespostaLigada,
  sugestaoRespostaSegura,
} from '../server/lib/zapIaResposta';

let seq = 5000;
const como = (role: string, id = ++seq) =>
  zapIaRouter.createCaller({ user: { id, email: 'a@b.c', name: 'A', role, mustChangePassword: false }, req: { headers: {} }, res: {} } as never);
const atendente = (id?: number) => como('user', id);
const admin = () => como('admin');

const msgs = [
  { de: 'nos' as const, texto: 'Oi Maria, tudo bem? Como estão de sal por aí?' },
  { de: 'cliente' as const, texto: 'Oi! Quanto custa o saco de 25 kg? Preciso de 10 sacos.' },
];
const ia = (...s: string[]) => ({ text: JSON.stringify({ sugestoes: s }), provider: 'groq-teste' });

beforeEach(() => {
  mocks.completeWithFallback.mockReset();
  mocks.valor = 'true';
  mocks.gravado.length = 0;
});

describe('máscara de dados pessoais (servidor)', () => {
  it.each([
    ['meu cpf é 123.456.789-09 ok', '123.456.789-09', '[CPF]'],
    ['cpf 12345678909 aqui', '12345678909', '[CPF]'],
    ['cnpj 12.345.678/0001-95 da empresa', '12.345.678/0001-95', '[CNPJ]'],
    ['cnpj 12345678000195', '12345678000195', '[CNPJ]'],
    ['fale comigo no (84) 99999-8888 ou +55 84 98888-7777', '99999-8888', '[número]'],
    ['maria.teste@exemplo.com.br', 'maria.teste@exemplo.com.br', '[e-mail]'],
    ['pix 123e4567-e89b-12d3-a456-426614174000', '123e4567-e89b-12d3-a456-426614174000', '[chave pix]'],
    ['chave pix: fulano.teste@exemplo.com', 'fulano.teste@exemplo.com', '[e-mail]'],
    ['pix chave: 84999998888', '84999998888', '[CPF]'],
    ['protocolo 123456789012345', '123456789012345', '[número]'],
  ])('mascara %s', (entrada, vazado, marca) => {
    const saida = mascararDadosSensiveis(entrada);
    expect(saida).not.toContain(vazado);
    expect(saida).toContain(marca);
  });

  it('mantém números curtos que a IA precisa (quantidade, kg, valor)', () => {
    const t = 'Quero 10 sacos de 25 kg, uns 1500 kg no mês, pago no pix amanhã';
    expect(mascararDadosSensiveis(t)).toBe(t);
  });

  it('o prompt enviado ao provedor não contém nenhum dado mascarado (mensagens, nome, estilo e orientações)', async () => {
    mocks.completeWithFallback.mockResolvedValue(ia('Oi Maria, já te passo o valor. Qual a sua cidade?'));
    await gerarSugestoesResposta({
      mensagens: [
        { de: 'cliente', texto: 'Meu cpf 123.456.789-09, cnpj 12.345.678/0001-95, tel (84) 99999-8888, mail maria@exemplo.com' },
        { de: 'cliente', texto: 'Pix: 123e4567-e89b-12d3-a456-426614174000' },
      ],
      primeiroNome: 'Maria 84999998888',
      estilo: 'Escreva curto. Fale comigo em dono@exemplo.com',
      orientacoes: 'Nunca cite o cpf 987.654.321-00',
    });
    const enviado = JSON.stringify(mocks.completeWithFallback.mock.calls[0][0]);
    for (const vazado of ['123.456.789-09', '12.345.678/0001-95', '99999-8888', 'maria@exemplo.com', '123e4567', 'dono@exemplo.com', '987.654.321-00', '84999998888']) {
      expect(enviado).not.toContain(vazado);
    }
  });
});

describe('nome do contato', () => {
  it('contato salvo só com o telefone vai sem nome (nunca "número" no lugar do nome)', async () => {
    mocks.completeWithFallback.mockResolvedValue(ia('Oi, qual a cidade?'));
    for (const nome of ['84999998888', '+55 84 99999-8888', 'maria@exemplo.com']) {
      mocks.completeWithFallback.mockClear();
      await gerarSugestoesResposta({ mensagens: msgs, primeiroNome: nome });
      const usuario = mocks.completeWithFallback.mock.calls[0][0][1].content as string;
      expect(usuario).toContain('primeiro_nome: (sem nome)');
      expect(usuario).not.toMatch(/número|exemplo|99999/i);
    }
  });
  it('nome normal continua: só o primeiro nome', async () => {
    mocks.completeWithFallback.mockResolvedValue(ia('Oi, qual a cidade?'));
    await gerarSugestoesResposta({ mensagens: msgs, primeiroNome: 'Maria Souza' });
    expect(mocks.completeWithFallback.mock.calls[0][0][1].content).toContain('primeiro_nome: Maria\n');
  });
});

describe('trava de termos proibidos e regras extras', () => {
  const conversa = 'Quanto custa o saco de 25 kg? Preciso de 10 sacos.';
  it.each([
    'Nosso sal é sem aditivos!',
    'Tem iodo natural, ótimo para a saúde.',
    'Temos +80 minerais no sal.',
    'Hidrata e dá energia.',
    'Olha o site www.salvita.com.br',
    'O saco sai por R$ 40.',
    'Fazemos 15% de desconto.',
    'Entrego em 3 dias.',
    'Tem desconto para você.',
    'Sem químicos, 100% puro.',
    'Oi [número], tudo bem?',
    '',
    'x'.repeat(MAX_SUGESTAO + 1),
  ])('reprova: %s', (t) => {
    expect(sugestaoRespostaSegura(t, conversa)).toBe(false);
  });

  it('aprova texto neutro e número que está na conversa', () => {
    expect(sugestaoRespostaSegura('Oi Maria! Anotei os 10 sacos. Para qual cidade seria a entrega?', conversa)).toBe(true);
    expect(sugestaoRespostaSegura('Combinado, em 10 dias então.', 'Preciso em 10 dias, pode ser?')).toBe(true);
  });

  it('descarta as reprovadas, tira repetidas e limita a 2', () => {
    const f = filtrarSugestoes(['Sem aditivos!', 'Oi, qual a cidade?', 'oi, qual a cidade?', 'Posso confirmar a quantidade com você?', 'Fale mais um pouco?'], conversa);
    expect(f).toEqual(['Oi, qual a cidade?', 'Posso confirmar a quantidade com você?']);
  });

  it('extrai de JSON, de JSON com cerca e de texto solto', () => {
    expect(extrairCandidatas('```json\n{"sugestoes":["a b","c d"]}\n```')).toEqual(['a b', 'c d']);
    expect(extrairCandidatas('"Oi, tudo bem?"')).toEqual(['Oi, tudo bem?']);
    expect(extrairCandidatas('{"outra":1}')).toEqual([]);
  });

  it('o prompt de sistema traz as regras de conformidade da marca', () => {
    const p = montarPromptResposta([{ de: 'cliente', texto: 'oi' }], 'Maria', '');
    expect(p[0].content).toMatch(/sem aditivos/);
    expect(p[0].content).toMatch(/iodo natural/);
    expect(p[0].content).toMatch(/\+80 minerais/);
    expect(p[0].content).toMatch(/alegação de saúde/);
    expect(p[0].content).toMatch(/NÃO invente/);
  });
});

describe('zapIa.sugerirResposta', () => {
  it('desligado (sem linha no banco) recusa e nem chama a IA', async () => {
    mocks.valor = undefined;
    await expect(atendente().sugerirResposta({ mensagens: msgs })).rejects.toMatchObject({ code: 'FORBIDDEN', message: expect.stringContaining('desligada pelo administrador') });
    expect(mocks.completeWithFallback).not.toHaveBeenCalled();
  });

  it('valor diferente de "true" também é desligado', async () => {
    for (const v of ['false', '', '1', 'TRUE']) {
      mocks.valor = v;
      await expect(atendente().sugerirResposta({ mensagens: msgs })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    }
    expect(sugestaoRespostaLigada('true')).toBe(true);
    expect(sugestaoRespostaLigada(undefined)).toBe(false);
  });

  it('ligado: devolve 1 a 2 sugestões seguras, sem ferramentas', async () => {
    mocks.completeWithFallback.mockResolvedValue(ia('Oi Maria! Anotei os 10 sacos. Qual a cidade da entrega?', 'Sem aditivos, viu?', 'Posso confirmar o valor e te retorno já já?'));
    const r = await atendente().sugerirResposta({ mensagens: msgs, primeiroNome: 'Maria Souza', estilo: 'curto e cordial', orientacoes: 'Trate por você' });
    expect(r.sugestoes).toEqual(['Oi Maria! Anotei os 10 sacos. Qual a cidade da entrega?', 'Posso confirmar o valor e te retorno já já?']);
    const [prompt, opcoes] = mocks.completeWithFallback.mock.calls[0];
    expect(JSON.stringify(opcoes)).not.toMatch(/tools|functions/);
    expect(opcoes.timeoutMs).toBeLessThanOrEqual(25_000);
    expect(prompt[0].content).toContain('Trate por você');
  });

  it('se todas reprovam, devolve erro claro', async () => {
    mocks.completeWithFallback.mockResolvedValue(ia('Nosso sal é natural e puro.', 'Custa R$ 30.'));
    await expect(atendente().sugerirResposta({ mensagens: msgs })).rejects.toMatchObject({ code: 'UNPROCESSABLE_CONTENT', message: expect.stringContaining('A IA não gerou uma sugestão segura') });
  });

  it('IA fora do ar vira SERVICE_UNAVAILABLE com a mensagem padrão', async () => {
    mocks.completeWithFallback.mockRejectedValue(new Error('todos os provedores falharam'));
    await expect(atendente().sugerirResposta({ mensagens: msgs })).rejects.toMatchObject({
      code: 'SERVICE_UNAVAILABLE',
      message: 'A IA está indisponível agora. Tente de novo mais tarde; nada foi enviado.',
    });
  });

  it('prazo total estourado vira SERVICE_UNAVAILABLE', async () => {
    mocks.completeWithFallback.mockReturnValue(new Promise(() => {}));
    await expect(gerarSugestoesResposta({ mensagens: msgs }, 20)).rejects.toMatchObject({ name: 'IaIndisponivel' });
  });

  it(`limite diário de ${LIMITE_DIARIO_SUGESTOES_RESPOSTA} pedidos por usuário`, async () => {
    mocks.completeWithFallback.mockResolvedValue(ia('Oi, qual a cidade?'));
    const eu = atendente();
    for (let i = 0; i < LIMITE_DIARIO_SUGESTOES_RESPOSTA; i++) await eu.sugerirResposta({ mensagens: msgs });
    await expect(eu.sugerirResposta({ mensagens: msgs })).rejects.toMatchObject({ code: 'TOO_MANY_REQUESTS' });
    // Outro usuário não é afetado.
    await expect(atendente().sugerirResposta({ mensagens: msgs })).resolves.toBeTruthy();
  });

  it('o registro de consumo não contém conteúdo da conversa', async () => {
    const log = vi.spyOn(console, 'info').mockImplementation(() => {});
    mocks.completeWithFallback.mockResolvedValue(ia('Oi, qual a cidade?'));
    await atendente().sugerirResposta({ mensagens: msgs, primeiroNome: 'Maria' });
    const linha = String(log.mock.calls[0]?.[0]);
    expect(linha).toMatch(/usuario=\d+ dia=\d{4}-\d{2}-\d{2} enviado=\d+ sugestoes=1 provedor=groq-teste/);
    expect(linha).not.toMatch(/Maria|saco|custa/i);
    log.mockRestore();
  });

  it('exige login', async () => {
    const anonimo = zapIaRouter.createCaller({ user: null, req: { headers: {} }, res: {} } as never);
    await expect(anonimo.sugerirResposta({ mensagens: msgs })).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await expect(anonimo.estadoSugestaoResposta()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });
});

describe('limites de entrada', () => {
  const ok = { mensagens: msgs };
  it('aceita o máximo permitido', () => {
    const doze = Array.from({ length: 12 }, () => ({ de: 'cliente' as const, texto: 'x'.repeat(600) }));
    expect(respostaInputSchema.safeParse({ mensagens: doze, primeiroNome: 'a'.repeat(40), orientacoes: 'o'.repeat(1500), estilo: 'e'.repeat(600) }).success).toBe(true);
  });
  it.each([
    ['sem mensagens', { mensagens: [] }],
    ['13 mensagens', { mensagens: Array.from({ length: 13 }, () => ({ de: 'cliente', texto: 'x' })) }],
    ['texto de 601', { mensagens: [{ de: 'cliente', texto: 'x'.repeat(601) }] }],
    ['autor inválido', { mensagens: [{ de: 'eu', texto: 'x' }] }],
    ['nome de 41', { ...ok, primeiroNome: 'a'.repeat(41) }],
    ['orientações de 1501', { ...ok, orientacoes: 'o'.repeat(1501) }],
    ['estilo de 601', { ...ok, estilo: 'e'.repeat(601) }],
  ])('recusa %s', (_t, entrada) => {
    expect(respostaInputSchema.safeParse(entrada).success).toBe(false);
  });
});

describe('interruptor do admin', () => {
  it('padrão desligado; qualquer logado consulta; só admin altera', async () => {
    mocks.valor = undefined;
    expect(await atendente().estadoSugestaoResposta()).toEqual({ ligado: false });
    await expect(atendente().definirSugestaoResposta({ ligado: true })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(mocks.gravado).toEqual([]);
    await expect(como('manager').definirSugestaoResposta({ ligado: true })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(await admin().definirSugestaoResposta({ ligado: true })).toEqual({ ligado: true });
    expect(await atendente().estadoSugestaoResposta()).toEqual({ ligado: true });
    await admin().definirSugestaoResposta({ ligado: false });
    expect(await atendente().estadoSugestaoResposta()).toEqual({ ligado: false });
    expect(mocks.gravado).toEqual(['true', 'false']);
  });
});
