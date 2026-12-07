// Lembrete sugerido pelo texto (0.7.82): o detector é puro e local. Hoje nos testes = segunda-feira, 07/12/2026, 12h em Fortaleza.
import { describe, expect, it } from 'vitest';
import { detectarRetorno, detectarRetornoNasMensagens, somarMeses } from '../src/shared/retorno-sugerido';

const AGORA = new Date('2026-12-07T15:00:00.000Z');
const data = (texto: string, base: Date = AGORA) => detectarRetorno(texto, base)?.data ?? null;

describe('pedidos de retorno com prazo (positivos, em português)', () => {
  const casos: Array<[string, string]> = [
    ['Me procura em dois meses', '2027-02-07'],
    ['me procura daqui 2 meses', '2027-02-07'],
    ['pode me procurar em 3 meses?', '2027-03-07'],
    ['Me liga daqui 30 dias', '2027-01-06'],
    ['me chama daqui a 15 dias', '2026-12-22'],
    ['me avisa em uma semana', '2026-12-14'],
    ['Me procura daqui a duas semanas', '2026-12-21'],
    ['volta a falar mês que vem', '2027-01-01'.replace('2027-01-01', '2027-01-01')],
    ['Pode me procurar no próximo mês', '2027-01-01'],
    ['me liga semana que vem', '2026-12-14'],
    ['Me chama na semana que vem, ok?', '2026-12-14'],
    ['me procura depois do dia 15', '2026-12-16'],
    ['pode me ligar a partir do dia 15', '2026-12-15'],
    ['me chama no dia 20', '2026-12-20'],
    ['me procura dia 5 que eu já recebo', '2027-01-05'],
    ['me procura em janeiro', '2027-01-01'],
    ['Me procura em fevereiro, por favor', '2027-02-01'],
    ['pode me procurar no começo de março', '2027-03-01'],
    ['me liga no meio de janeiro', '2027-01-15'],
    ['me procura no final de janeiro', '2027-01-25'],
    ['me liga amanhã', '2026-12-08'],
    ['me chama depois de amanhã', '2026-12-09'],
    ['me procura dia 15 de janeiro', '2027-01-15'],
    ['me liga depois do dia 10 de janeiro', '2027-01-11'],
    ['me procura em 20/01', '2027-01-20'],
    ['me liga na quarta', '2026-12-09'],
    ['pode me ligar na segunda', '2026-12-14'],
    ['me procura ano que vem', '2027-01-05'],
    ['vou te procurar em dois meses', '2027-02-07'],
    ['te ligo daqui 10 dias', '2026-12-17'],
    ['volta a falar comigo em março', '2027-03-01'],
    ['Pode voltar a falar comigo daqui 45 dias', '2027-01-21'],
    ['Me procura daqui um mês e meio', '2027-01-22'],
    ['me procura daqui vinte e cinco dias', '2027-01-01'],
    ['fala comigo semana que vem', '2026-12-14'],
    ['me avise em 60 dias', '2027-02-05'],
    ['entra em contato mês que vem', '2027-01-01'],
  ];
  it.each(casos)('%s', (texto, esperado) => expect(data(texto)).toBe(esperado));

  it('a data é calculada no fuso de Fortaleza (23h30 de domingo em Fortaleza ainda é domingo, embora já seja segunda em UTC)', () => {
    const domingoNoite = new Date('2026-12-07T02:30:00.000Z'); // domingo 06/12, 23h30 em Fortaleza
    expect(data('me liga amanhã', domingoNoite)).toBe('2026-12-07');
    expect(data('me liga semana que vem', domingoNoite)).toBe('2026-12-07'); // domingo: a "semana que vem" começa já amanhã (segunda)
  });

  it('mês e dia: 31 de janeiro + 1 mês cai em 28/02 (ano que não é bissexto)', () => {
    expect(somarMeses('2027-01-31', 1)).toBe('2027-02-28');
    expect(somarMeses('2026-12-07', 2)).toBe('2027-02-07');
    expect(somarMeses('2026-11-30', 3)).toBe('2027-02-28');
  });

  it('resposta curta que é só o prazo vale sem verbo', () => {
    expect(data('Semana que vem')).toBe('2026-12-14');
    expect(data('depois do dia 15')).toBe('2026-12-16');
    expect(data('Em janeiro.')).toBe('2027-01-01');
    expect(data('daqui 30 dias')).toBe('2027-01-06');
    expect(data('mês que vem')).toBe('2027-01-01');
    expect(data('Pode ser depois do dia 20')).toBe('2026-12-21');
  });

  it('devolve o trecho (curto) e a regra', () => {
    const r = detectarRetorno('Oi! Estou sem estoque agora. Me procura em dois meses, combinado?', AGORA);
    expect(r).toMatchObject({ data: '2027-02-07', regra: 'daqui-a' });
    expect(r?.trecho).toContain('Me procura em dois meses');
    expect(r?.trecho.length).toBeLessThanOrEqual(120);
  });

  it('o prazo é relativo ao dia em que a mensagem foi escrita (não ao dia de hoje)', () => {
    const mensagens = [{ de: 'cliente' as const, texto: 'me procura daqui 30 dias', quando: '2026-11-20T13:00:00.000Z' }];
    expect(detectarRetornoNasMensagens(mensagens, AGORA)?.data).toBe('2026-12-20');
  });

  it('se a data calculada já passou, não sugere', () => {
    const mensagens = [{ de: 'cliente' as const, texto: 'me procura daqui 10 dias', quando: '2026-11-01T13:00:00.000Z' }];
    expect(detectarRetornoNasMensagens(mensagens, AGORA)).toBeNull();
  });
});

describe('negativos: nada de sugestão', () => {
  const negativos = [
    'Semana que vem eu pago o boleto',
    'A entrega chega semana que vem',
    'Preciso de 30 sacos daqui a 10 dias',
    'Preciso do pedido em janeiro',
    'Me liga',
    'Me procura depois',
    'Me procura mais pra frente',
    'Quando eu puder eu te chamo',
    'Não me procura mais',
    'Não precisa me ligar em janeiro',
    'Pare de me ligar',
    'Nunca mais me procure',
    'Já falei com você em janeiro',
    'Liguei ontem e ninguém atendeu',
    'Comprei em dois meses o que precisava',
    'O gerente volta em janeiro',
    'Obrigado, bom dia',
    'Quanto custa o saco de 25 kg?',
    'Mande o boleto dia 15',
    'Vou pagar dia 10',
    '',
    '   ',
    'Me procura em 40 semanas',
    'daqui a 0 dias',
  ];
  it.each(negativos)('%j', (texto) => expect(data(texto)).toBeNull());

  it('o mês corrente sozinho não vale (pode ser agora ou ano que vem)', () => {
    expect(data('me procura em dezembro')).toBeNull();
    expect(data('me procura no final de dezembro')).toBe('2026-12-25');
  });

  it('só as mensagens do CLIENTE valem (o que eu escrevi não vira pedido do cliente)', () => {
    const minhas = [{ de: 'eu' as const, texto: 'Te procuro em dois meses', quando: null }];
    expect(detectarRetornoNasMensagens(minhas, AGORA)).toBeNull();
    const misto = [
      { de: 'cliente' as const, texto: 'me procura em janeiro', quando: null },
      { de: 'eu' as const, texto: 'Combinado!', quando: null },
    ];
    expect(detectarRetornoNasMensagens(misto, AGORA)?.data).toBe('2027-01-01');
  });

  it('com várias mensagens, vale a mais recente', () => {
    const mensagens = [
      { de: 'cliente' as const, texto: 'me procura em janeiro', quando: null },
      { de: 'cliente' as const, texto: 'na verdade, me procura em março', quando: null },
    ];
    expect(detectarRetornoNasMensagens(mensagens, AGORA)?.data).toBe('2027-03-01');
  });

  it('mensagens vazias ou mídia sem texto: nada', () => {
    expect(detectarRetornoNasMensagens([], AGORA)).toBeNull();
    expect(detectarRetornoNasMensagens([{ de: 'cliente', texto: '', quando: null }], AGORA)).toBeNull();
  });
});
