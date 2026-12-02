import { beforeEach, describe, expect, it, vi } from 'vitest';

// Triagem de uma conversa com IA (Vita Zap 0.7.75). LLM mockado: nada de rede. Dados fictícios.
const mocks = vi.hoisted(() => {
  process.env.JWT_SECRET = 'teste-jwt-secret-apenas-para-vitest-0123456789';
  return { completeWithFallback: vi.fn() };
});
vi.mock('../server/lib/llm', () => ({ completeWithFallback: mocks.completeWithFallback }));
vi.mock('../server/db', () => ({ db: {}, sql: vi.fn() }));

import { zapIaRouter } from '../server/routers/zapIa';
import { LIMITE_DIARIO_TRIAGENS, normalizarTriagem, somarDias, triagemInputSchema, triarConversa } from '../server/lib/zapIaTriagem';

let seq = 9000;
const atendente = (id = ++seq) =>
  zapIaRouter.createCaller({ user: { id, email: 'a@b.c', name: 'A', role: 'user', mustChangePassword: false }, req: { headers: {} }, res: {} } as never);
const msgs = [
  { de: 'nos' as const, texto: 'Oi Maria, o orçamento segue.' },
  { de: 'cliente' as const, texto: 'Oi! Pode entregar 10 sacos em Mossoró? Meu CPF 123.456.789-09, tel (84) 99999-0000, maria@loja.com' },
];
const ia = (o: Record<string, unknown>) => ({ text: JSON.stringify(o), provider: 'groq-teste' });
const base = { intencao: 'Quer 10 sacos entregues em Mossoró.', precisaContatoAgora: 'sim', motivo: 'Pergunta sem resposta.', acaoSugerida: 'responder', diasLembrete: null, faseSugerida: null };

beforeEach(() => {
  mocks.completeWithFallback.mockReset();
  vi.spyOn(console, 'info').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('zapIa.triarConversa', () => {
  it('devolve a triagem validada e consome 1 do limite', async () => {
    mocks.completeWithFallback.mockResolvedValue(ia(base));
    const r = await atendente().triarConversa({ mensagens: msgs, primeiroNome: 'Maria Souza', fase: 'orcamento', diasSemConversa: 2 });
    expect(r).toMatchObject({ ok: true, triagem: { precisaContatoAgora: 'sim', acaoSugerida: 'responder' }, restantesHoje: LIMITE_DIARIO_TRIAGENS - 1 });
  });

  it('mascara CPF, telefone e e-mail ANTES do provedor e usa só o primeiro nome', async () => {
    mocks.completeWithFallback.mockResolvedValue(ia(base));
    await atendente().triarConversa({ mensagens: msgs, primeiroNome: 'Maria Souza', orientacoes: 'Fale com tel 84 98888-7777' });
    const enviado = JSON.stringify(mocks.completeWithFallback.mock.calls[0][0]);
    expect(enviado).not.toMatch(/123\.456|99999|98888|maria@loja/);
    expect(enviado).toContain('primeiro_nome: Maria');
    expect(enviado).not.toContain('Souza');
  });

  it('nunca loga o conteúdo da conversa', async () => {
    mocks.completeWithFallback.mockResolvedValue(ia(base));
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    await atendente().triarConversa({ mensagens: msgs });
    expect(JSON.stringify(info.mock.calls)).not.toMatch(/sacos|Mossoró|Maria/);
  });

  it('IA fora do ar ou resposta inválida: ok=false com mensagem em português, sem vazar nada', async () => {
    mocks.completeWithFallback.mockRejectedValueOnce(new Error('boom com 84999990000'));
    const a = await atendente().triarConversa({ mensagens: msgs });
    expect(a).toMatchObject({ ok: false, codigo: 'ia_indisponivel' });
    expect(JSON.stringify(a)).not.toContain('84999990000');
    mocks.completeWithFallback.mockResolvedValueOnce({ text: 'não sei', provider: 'x' });
    expect(await atendente().triarConversa({ mensagens: msgs })).toMatchObject({ ok: false, codigo: 'ia_indisponivel' });
  });

  it('limite diário por usuário', async () => {
    mocks.completeWithFallback.mockResolvedValue(ia(base));
    const u = atendente(777001);
    for (let i = 0; i < LIMITE_DIARIO_TRIAGENS; i += 1) await u.triarConversa({ mensagens: msgs });
    expect(await u.triarConversa({ mensagens: msgs })).toMatchObject({ ok: false, codigo: 'limite_diario' });
  });

  it('rejeita mais de 12 mensagens e fase desconhecida', () => {
    expect(triagemInputSchema.safeParse({ mensagens: Array.from({ length: 13 }, () => msgs[0]) }).success).toBe(false);
    expect(triagemInputSchema.safeParse({ mensagens: msgs, fase: 'xyz' }).success).toBe(false);
  });

  it('prazo total de 25 s: provedor pendurado vira IaIndisponivel', async () => {
    mocks.completeWithFallback.mockReturnValue(new Promise(() => {}));
    await expect(triarConversa({ mensagens: msgs }, '2026-12-02', 20)).rejects.toThrow();
  });
});

describe('normalizarTriagem', () => {
  const m = msgs;
  const n = (o: Record<string, unknown>, mm = m) => normalizarTriagem({ ...base, ...o } as never, mm, '2026-12-02');

  it('lembrete: data = hoje + dias (limitado a 1..120; padrão 7)', () => {
    expect(n({ acaoSugerida: 'lembrete', diasLembrete: 10 }).dataSugeridaLembrete).toBe('2026-12-12');
    expect(n({ acaoSugerida: 'lembrete', diasLembrete: 9999 }).dataSugeridaLembrete).toBe(somarDias('2026-12-02', 120));
    expect(n({ acaoSugerida: 'lembrete', diasLembrete: null }).dataSugeridaLembrete).toBe('2026-12-09');
    expect(n({ acaoSugerida: 'responder' }).dataSugeridaLembrete).toBeUndefined();
  });

  it('fase sem etapa válida vira "nada"', () => {
    expect(n({ acaoSugerida: 'fase', faseSugerida: 'negociando' })).toMatchObject({ acaoSugerida: 'fase', faseSugerida: 'negociando' });
    expect(n({ acaoSugerida: 'fase', faseSugerida: null }).acaoSugerida).toBe('nada');
  });

  it('pedido de sair na última fala do cliente vence a IA', () => {
    const r = n({ acaoSugerida: 'responder' }, [{ de: 'cliente', texto: 'Por favor, me tira da lista, não quero mais receber mensagem' }]);
    expect(r).toMatchObject({ acaoSugerida: 'nao_enviar', precisaContatoAgora: 'nao' });
  });

  it('cliente falou por último e a IA disse "não": vira "talvez"', () => {
    expect(n({ precisaContatoAgora: 'nao', acaoSugerida: 'nada' }).precisaContatoAgora).toBe('talvez');
  });

  it('texto com alegação proibida, link ou preço vira o texto padrão', () => {
    const r = n({ intencao: 'Quer sal 100% natural, veja https://x.com', motivo: 'Pediu desconto de R$ 5' });
    expect(r.intencao).toMatch(/Leia a conversa/);
    expect(r.motivo).toMatch(/confira a conversa/);
  });
});
