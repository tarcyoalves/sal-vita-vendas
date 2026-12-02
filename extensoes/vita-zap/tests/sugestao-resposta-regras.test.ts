// 0.7.74: regras PURAS da sugestão de resposta com IA (dados fictícios): limpeza de dados pessoais (igual à do servidor), pedido, limite de
// "Outra", cache do estado do admin, tradução dos erros, configuração local, registro de usos e backup.

import { describe, expect, it } from 'vitest';
import {
  ESPERA_APOS_FALHA_MS,
  JANELA_OUTRA_MS,
  MAX_OUTRAS,
  MAX_USOS,
  TEXTOS,
  VALIDADE_ESTADO_ADMIN_MS,
  VALIDADE_USOS_MS,
  configSugestaoIaPadrao,
  estadoAdminValeSemRede,
  limparDadosPessoais,
  mesclarConfigSugestaoIa,
  montarPedido,
  normalizarConfigSugestaoIa,
  normalizarEstadoAdmin,
  podePedirOutra,
  primeiroNomeDe,
  registrarUso,
  resumirUsos,
  temMensagemDoCliente,
  traduzirErro,
  type UsoSugestao,
} from '../src/shared/sugestao-resposta';
import { configSugestoesPadrao, mesclarSugestoes, normalizarConfigSugestoes } from '../src/shared/sugestoes';

const T0 = new Date('2026-12-02T15:00:00Z').getTime();

describe('limpeza de dados pessoais (cliente)', () => {
  const casos: Array<[string, string, string]> = [
    ['meu cpf é 123.456.789-09 ok', '123.456.789-09', '[CPF]'],
    ['cpf 12345678909', '12345678909', '[CPF]'],
    ['cnpj 12.345.678/0001-95 da empresa', '12.345.678/0001-95', '[CNPJ]'],
    ['cnpj 12345678000195', '12345678000195', '[CNPJ]'],
    ['tel (84) 99999-8888 ou +55 84 98888-7777', '99999-8888', '[número]'],
    ['maria.teste@exemplo.com.br', 'maria.teste@exemplo.com.br', '[e-mail]'],
    ['pix 123e4567-e89b-12d3-a456-426614174000', '123e4567-e89b-12d3-a456-426614174000', '[chave pix]'],
    ['chave pix: fulano.teste@exemplo.com', 'fulano.teste@exemplo.com', '[e-mail]'],
    ['protocolo 123456789012345', '123456789012345', '[número]'],
  ];
  it.each(casos)('mascara %s', (entrada, vazado, marca) => {
    const saida = limparDadosPessoais(entrada);
    expect(saida).not.toContain(vazado);
    expect(saida).toContain(marca);
  });

  it('mantém número curto (quantidade, kg, valor falado)', () => {
    const t = 'Quero 10 sacos de 25 kg, uns 1500 kg no mês, pago no pix amanhã';
    expect(limparDadosPessoais(t)).toBe(t);
  });

  it('saídas exatas (as mesmas do servidor, server/lib/zapIaResposta.ts: as seis expressões e a ordem são idênticas)', () => {
    const esperado: Array<[string, string]> = [
      ['meu cpf é 123.456.789-09 ok', 'meu cpf é [CPF] ok'],
      ['cnpj 12.345.678/0001-95 da empresa', 'cnpj [CNPJ] da empresa'],
      ['tel (84) 99999-8888 ou +55 84 98888-7777', 'tel [número] ou [número]'],
      ['chave pix: fulano.teste@exemplo.com e 123e4567-e89b-12d3-a456-426614174000', 'chave pix: [e-mail] e [chave pix]'],
      ['Oi, tudo bem? Meu e-mail é a.b@c.com e meu cel 84 9 9999 8888', 'Oi, tudo bem? Meu e-mail é [e-mail] e meu cel [número]'],
      ['Quero 10 sacos de 25 kg', 'Quero 10 sacos de 25 kg'],
    ];
    for (const [entrada, saida] of esperado) expect(limparDadosPessoais(entrada)).toBe(saida);
  });

  it('primeiroNomeDe: só o primeiro nome, nada de número', () => {
    expect(primeiroNomeDe('Ana Souza Cliente')).toBe('Ana');
    expect(primeiroNomeDe('+55 84 99999-0000')).toBe('');
    expect(primeiroNomeDe('84999990000')).toBe('');
    expect(primeiroNomeDe('')).toBe('');
  });
});

describe('montarPedido', () => {
  it('leva só as últimas 12, troca "eu" por "nos", limpa e corta em 600', () => {
    const lidas = Array.from({ length: 15 }, (_, i) => ({ de: (i % 2 === 0 ? 'cliente' : 'eu') as 'cliente' | 'eu', texto: `msg ${i} cpf 123.456.789-09` }));
    lidas.push({ de: 'cliente', texto: 'x'.repeat(900) });
    const p = montarPedido(lidas, 'Ana Souza', 'Escreva curto, fale comigo no dono@exemplo.com');
    expect(p.mensagens).toHaveLength(12);
    expect(p.mensagens.at(-1)!.texto.length).toBeLessThanOrEqual(600);
    expect(JSON.stringify(p)).not.toContain('123.456.789-09');
    expect(JSON.stringify(p)).not.toContain('dono@exemplo.com');
    expect(new Set(p.mensagens.map((m) => m.de))).toEqual(new Set(['cliente', 'nos']));
    expect(p.mensagens.some((m) => (m.de as string) === 'eu')).toBe(false);
    expect(p.primeiroNome).toBe('Ana');
    expect(p.estilo).toContain('[e-mail]');
  });

  it('mensagem sem texto (foto, áudio) vira "[mídia]" e sem nome/estilo os campos nem existem', () => {
    const p = montarPedido([{ de: 'cliente', texto: '   ' }], '', '');
    expect(p).toEqual({ mensagens: [{ de: 'cliente', texto: '[mídia]' }] });
  });

  it('só pede à IA quando há mensagem do cliente com texto', () => {
    expect(temMensagemDoCliente([{ de: 'eu', texto: 'Oi' }])).toBe(false);
    expect(temMensagemDoCliente([{ de: 'cliente', texto: '  ' }])).toBe(false);
    expect(temMensagemDoCliente([{ de: 'eu', texto: 'Oi' }, { de: 'cliente', texto: 'Quanto custa?' }])).toBe(true);
  });
});

describe('"Outra": no máximo 3 por conversa a cada 10 minutos', () => {
  it('conta só as da janela', () => {
    expect(MAX_OUTRAS).toBe(3);
    expect(podePedirOutra([], T0)).toBe(true);
    expect(podePedirOutra([T0 - 1000, T0 - 2000], T0)).toBe(true);
    expect(podePedirOutra([T0 - 1000, T0 - 2000, T0 - 3000], T0)).toBe(false);
    // as antigas saem da conta
    expect(podePedirOutra([T0 - JANELA_OUTRA_MS - 1, T0 - 2000, T0 - 3000], T0)).toBe(true);
  });
});

describe('estado "o admin ligou?"', () => {
  it('vale 1 hora; depois de falha espera 10 min; sem nada guardado consulta', () => {
    expect(estadoAdminValeSemRede(null, T0)).toBe('consultar');
    expect(estadoAdminValeSemRede({ ligado: true, em: T0 - 1000, tentativaEm: T0 - 1000 }, T0)).toBe('usar');
    expect(estadoAdminValeSemRede({ ligado: true, em: T0 - VALIDADE_ESTADO_ADMIN_MS - 1, tentativaEm: T0 - VALIDADE_ESTADO_ADMIN_MS - 1 }, T0)).toBe('consultar');
    expect(estadoAdminValeSemRede({ ligado: false, em: 0, tentativaEm: T0 - 1000 }, T0)).toBe('esperar');
    expect(estadoAdminValeSemRede({ ligado: false, em: 0, tentativaEm: T0 - ESPERA_APOS_FALHA_MS - 1 }, T0)).toBe('consultar');
  });
  it('aceita só o formato certo', () => {
    expect(normalizarEstadoAdmin({ ligado: true, em: 5, tentativaEm: 6 })).toEqual({ ligado: true, em: 5, tentativaEm: 6 });
    expect(normalizarEstadoAdmin({ ligado: 'sim' })).toBeNull();
    expect(normalizarEstadoAdmin(null)).toBeNull();
  });
});

describe('tradução dos erros', () => {
  it.each([
    [{ tipo: 'proibido', mensagem: 'A sugestão de resposta com IA está desligada pelo administrador.', status: 403 }, 'desligada', TEXTOS.desligadaPeloAdmin],
    [{ tipo: 'servidor', mensagem: 'O CRM respondeu com erro (503): A IA está indisponível agora.', status: 503 }, 'indisponivel', TEXTOS.indisponivel],
    [{ tipo: 'limite', mensagem: 'Limite diário de uso da IA atingido para o seu usuário. Volta a liberar amanhã.', status: 429 }, 'limite', TEXTOS.limiteDiario],
    [{ tipo: 'servidor', mensagem: 'A IA não gerou uma sugestão segura. Escreva a resposta você mesmo; nada foi enviado.', status: 422 }, 'insegura', TEXTOS.insegura],
    [{ tipo: 'nao-autenticado', mensagem: 'Sessão não reconhecida' }, 'sessao', TEXTOS.semLogin],
    [{ tipo: 'rede', mensagem: 'Sem conexão com o CRM.' }, 'rede', 'Sem conexão com o CRM.'],
    [{ tipo: 'servidor', mensagem: 'qualquer outra coisa', status: 500 }, 'outro', TEXTOS.generico],
  ] as const)('%j', (erro, motivo, texto) => {
    expect(traduzirErro(erro)).toEqual({ motivo, mensagem: texto });
  });
  it('429 genérico (muitas tentativas) não diz que o limite diário acabou', () => {
    expect(traduzirErro({ tipo: 'limite', mensagem: 'Muitas tentativas. Tente novamente em 15 minutos.', status: 429 }).mensagem).toBe('Muitos pedidos seguidos. Espere alguns minutos.');
  });
  it('o aviso fixo do cartão é exatamente o combinado', () => {
    expect(TEXTOS.aviso).toBe('Sugestão da IA: revise antes de enviar.');
  });
});

describe('configuração local e registro de usos', () => {
  const uso = (em: number, resultado: 'usou' | 'descartou' = 'usou', contato = 'ana souza'): UsoSugestao => ({ em, contato, resultado });

  it('padrão: desligada e sem usos; lixo vira o padrão', () => {
    expect(configSugestaoIaPadrao()).toEqual({ ligada: false, usos: [] });
    expect(normalizarConfigSugestaoIa(undefined)).toEqual({ ligada: false, usos: [] });
    expect(normalizarConfigSugestaoIa('x')).toEqual({ ligada: false, usos: [] });
    expect(normalizarConfigSugestaoIa({ ligada: 'sim', usos: [{ em: 'ontem' }, null, { em: 1, contato: '', resultado: 'usou' }, { em: 1, contato: 'a', resultado: 'talvez' }] })).toEqual({ ligada: false, usos: [] });
  });

  it('registra usou/descartou com data e contato, poda 90 dias e limita a 300', () => {
    let c = configSugestaoIaPadrao();
    c = registrarUso(c, uso(T0 - 2 * VALIDADE_USOS_MS), T0 - 2 * VALIDADE_USOS_MS);
    c = registrarUso(c, uso(T0 - 1000, 'descartou'), T0);
    expect(c.usos).toEqual([uso(T0 - 1000, 'descartou')]);
    for (let i = 0; i < MAX_USOS + 20; i++) c = registrarUso(c, uso(T0 - i, 'usou', `c${i}`), T0);
    expect(c.usos).toHaveLength(MAX_USOS);
  });

  it('resumo dos últimos 30 dias', () => {
    const c = { ligada: true, usos: [uso(T0 - 1000, 'usou'), uso(T0 - 2000, 'descartou'), uso(T0 - 3000, 'descartou'), uso(T0 - 40 * 24 * 3_600_000, 'usou')] };
    expect(resumirUsos(c, T0)).toEqual({ total: 3, usadas: 1, descartadas: 2 });
  });

  it('entra no formato das sugestões (backup): sobrevive à normalização, backup antigo continua valendo', () => {
    const cfg = { ...configSugestoesPadrao(), sugestaoIa: { ligada: true, usos: [uso(T0)] } };
    expect(normalizarConfigSugestoes(JSON.parse(JSON.stringify(cfg))).sugestaoIa).toEqual({ ligada: true, usos: [uso(T0)] });
    // sem o campo (backup/armazenamento antigo): nada aparece
    expect('sugestaoIa' in normalizarConfigSugestoes(configSugestoesPadrao())).toBe(false);
    expect('sugestaoIa' in normalizarConfigSugestoes({ ligadas: true })).toBe(false);
  });

  it('restaurar em "mesclar" mantém a opção de agora e junta os usos sem repetir; "substituir" vale o backup', () => {
    const atual = { ...configSugestoesPadrao(), sugestaoIa: { ligada: true, usos: [uso(1), uso(2)] } };
    const vindo = { ...configSugestoesPadrao(), sugestaoIa: { ligada: false, usos: [uso(2), uso(3)] } };
    expect(mesclarSugestoes(atual, vindo, 'mesclar').sugestaoIa).toEqual({ ligada: true, usos: [uso(1), uso(2), uso(3)] });
    expect(mesclarSugestoes(atual, vindo, 'substituir').sugestaoIa).toEqual({ ligada: false, usos: [uso(2), uso(3)] });
    expect(mesclarSugestoes(configSugestoesPadrao(), configSugestoesPadrao(), 'mesclar').sugestaoIa).toBeUndefined();
    expect(mesclarConfigSugestaoIa(configSugestaoIaPadrao(), configSugestaoIaPadrao())).toEqual(configSugestaoIaPadrao());
  });
});
