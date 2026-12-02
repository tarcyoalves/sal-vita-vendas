// 0.7.73: relatório da campanha por contato (funções puras; dados fictícios). Cada situação, o resumo e a taxa de resposta OBSERVADA,
// o filtro e a busca, e o CSV (BOM, separador ";", aspas, ponto e vírgula e quebra de linha dentro do texto, telefone só se conhecido).

import { describe, expect, it } from 'vitest';
import type { Campanha, ItemCampanha, StatusItem } from '../src/shared/campanha';
import type { Envio } from '../src/shared/exportar';
import type { Followup } from '../src/shared/followup';
import { FILTROS_PADRAO } from '../src/shared/filtros';
import {
  csvDoRelatorio,
  descricaoDaLinha,
  filtrarRelatorio,
  formatarDataHoraBr,
  LEGENDA_RELATORIO,
  leituraDoFollowup,
  montarRelatorio,
  resumirRelatorio,
  ROTULO_SITUACAO,
  type FontesRelatorio,
} from '../src/shared/relatorio-campanha';

const ENVIADO_EM = '2026-11-10T13:30:00.000Z'; // 10:30 em Fortaleza
const OBSERVADO_EM = '2026-11-14T15:05:00.000Z'; // 12:05 em Fortaleza

function item(nome: string, status: StatusItem, extra: Partial<ItemCampanha> = {}): ItemCampanha {
  return { chave: nome.toLowerCase().replace(/\s+/g, '-'), nome, primeiroNome: nome.split(' ')[0], modelo: 'Oi {primeiroNome}', status, motivo: null, atualizadoEm: status === 'enviado' ? ENVIADO_EM : null, ...extra };
}

function campanha(itens: ItemCampanha[], extra: Partial<Campanha> = {}): Campanha {
  return { id: 'c1', nome: 'Campanha de novembro', criadaEm: ENVIADO_EM, aprovadaEm: ENVIADO_EM, termoBusca: 'CLIENTE', filtros: FILTROS_PADRAO, modelos: ['Oi {primeiroNome}'], status: 'concluida', motivoPausa: null, itens, problemasSeguidos: 0, ultimoEnvioEm: null, intervaloAtualSeg: null, ...extra };
}

const envio = (c: Campanha, i: ItemCampanha, extra: Partial<Envio> = {}): Envio => ({ id: `${c.id}:${i.chave}`, campanhaId: c.id, chave: i.chave, nome: i.nome, enviadoEm: ENVIADO_EM, textoConfere: true, ...extra });

function followup(c: Campanha, i: ItemCampanha, extra: Partial<Followup> = {}): Followup {
  return { id: `${c.id}:${i.chave}`, campanhaId: c.id, chave: i.chave, nome: i.nome, primeiroNome: i.primeiroNome, mensagemCampanha: 'Oi', enviadoEm: ENVIADO_EM, estado: 'monitorando', motivo: null, verificadoEm: null, cobrancas: [], cobrancaModelo: null, cobrancaOrigem: null, atualizadoEm: ENVIADO_EM, ...extra };
}

const SEM_FONTES: FontesRelatorio = { envios: [], followups: [], resultadosTexto: [] };

describe('situação de cada contato', () => {
  it('pendente = "Preparado (não enviado)"; aguardando o CRM também (nada saiu)', () => {
    const c = campanha([item('Ana Cliente', 'pendente'), item('Bia Cliente', 'aguardando_crm', { motivo: 'o CRM não respondeu' })]);
    const [a, b] = montarRelatorio(c, SEM_FONTES);
    expect(a).toMatchObject({ situacao: 'preparado', enviadoEm: null });
    expect(ROTULO_SITUACAO[a.situacao]).toBe('Preparado (não enviado)');
    expect(b).toMatchObject({ situacao: 'preparado', motivo: 'o CRM não respondeu' });
  });

  it('enviado: data/hora, e como saiu (manual, automático, ou "forma não registrada" em campanha antiga)', () => {
    const c = campanha([item('Ana Cliente', 'enviado'), item('Bia Cliente', 'enviado'), item('Caio Cliente', 'enviado')]);
    const linhas = montarRelatorio(c, { ...SEM_FONTES, envios: [envio(c, c.itens[0], { modo: 'manual' }), envio(c, c.itens[1], { modo: 'automatico' }), envio(c, c.itens[2])] });
    expect(linhas.map((l) => [l.situacao, l.forma, l.enviadoEm])).toEqual([
      ['enviado', 'manual', ENVIADO_EM],
      ['enviado', 'automatico', ENVIADO_EM],
      ['enviado', null, ENVIADO_EM],
    ]);
    expect(formatarDataHoraBr(ENVIADO_EM)).toBe('10/11/2026 10:30');
  });

  it('sem registro de envio, a hora vem da marca do item', () => {
    const c = campanha([item('Ana Cliente', 'enviado')]);
    expect(montarRelatorio(c, SEM_FONTES)[0].enviadoEm).toBe(ENVIADO_EM);
  });

  it('respondeu: quando a extensão OBSERVOU a resposta (classificação do follow-up) e mostra a data da observação, não a do cliente', () => {
    const c = campanha([item('Ana Cliente', 'enviado')]);
    const f = followup(c, c.itens[0], { estado: 'precisa', classe: 'pediu_preco', verificadoEm: OBSERVADO_EM });
    const [l] = montarRelatorio(c, { ...SEM_FONTES, envios: [envio(c, c.itens[0])], followups: [f] });
    expect(l).toMatchObject({ situacao: 'respondeu', respondeuEm: OBSERVADO_EM });
  });

  it('respondeu também pelo "resultado por texto" (o follow-up já viu resposta em até 7 dias)', () => {
    const c = campanha([item('Ana Cliente', 'enviado')]);
    const [l] = montarRelatorio(c, { ...SEM_FONTES, resultadosTexto: [{ id: 'c1:ana-cliente', hash: 'h', chave: 'ana-cliente', enviadoEm: ENVIADO_EM, respondeuEm: OBSERVADO_EM }] });
    expect(l).toMatchObject({ situacao: 'respondeu', respondeuEm: OBSERVADO_EM });
  });

  it('cliente escreveu e você já respondeu: conta como resposta observada', () => {
    const c = campanha([item('Ana Cliente', 'enviado')]);
    const f = followup(c, c.itens[0], { estado: 'resolvido', motivo: 'você já respondeu depois do cliente', verificadoEm: OBSERVADO_EM });
    expect(montarRelatorio(c, { ...SEM_FONTES, followups: [f] })[0].situacao).toBe('respondeu');
  });

  it('sem resposta observada: a leitura olhou e não viu resposta (com a data em que olhou)', () => {
    const c = campanha([item('Ana Cliente', 'enviado'), item('Bia Cliente', 'enviado'), item('Caio Cliente', 'enviado')]);
    const fs = [
      followup(c, c.itens[0], { estado: 'cobranca', verificadoEm: OBSERVADO_EM }),
      followup(c, c.itens[1], { estado: 'monitorando', motivo: 'sem resposta há 3+ dia(s); cobrança automática desligada', verificadoEm: OBSERVADO_EM }),
      followup(c, c.itens[2], { estado: 'resolvido', motivo: 'sem resposta depois de 2 cobranças', verificadoEm: OBSERVADO_EM, cobrancas: [{ em: ENVIADO_EM, texto: 'x' }, { em: OBSERVADO_EM, texto: 'y' }] }),
    ];
    const linhas = montarRelatorio(c, { ...SEM_FONTES, followups: fs });
    expect(linhas.map((l) => l.situacao)).toEqual(['sem_resposta', 'sem_resposta', 'sem_resposta']);
    expect(linhas[0].observadoEm).toBe(OBSERVADO_EM);
    expect(descricaoDaLinha(linhas[0])).toBe('Sem resposta observada · olhado em 14/11/2026 12:05');
  });

  it('dúvida NÃO vira "sem resposta" nem "respondeu": leitura em dúvida, nunca lida, ou lida antes do disparo ficam "Enviado"', () => {
    const c = campanha([item('Ana Cliente', 'enviado'), item('Bia Cliente', 'enviado'), item('Caio Cliente', 'enviado')]);
    const fs = [
      followup(c, c.itens[0], { estado: 'revisar', motivo: 'não achei a mensagem do disparo na conversa', verificadoEm: OBSERVADO_EM }),
      followup(c, c.itens[1], { estado: 'monitorando', verificadoEm: null }),
      followup(c, c.itens[2], { estado: 'cobranca', verificadoEm: '2026-11-01T10:00:00.000Z' }),
    ];
    expect(montarRelatorio(c, { ...SEM_FONTES, followups: fs }).map((l) => l.situacao)).toEqual(['enviado', 'enviado', 'enviado']);
  });

  it('a IA que disse "sem resposta" não vale como resposta; item de reativação é ignorado', () => {
    const c = campanha([item('Ana Cliente', 'enviado')]);
    expect(leituraDoFollowup(followup(c, c.itens[0], { estado: 'revisar', classe: 'sem_resposta', verificadoEm: OBSERVADO_EM }))).toEqual({ respondeuEm: null, semRespostaEm: null });
    expect(leituraDoFollowup(followup(c, c.itens[0], { origem: 'reativacao', classe: 'interessado', verificadoEm: OBSERVADO_EM }))).toEqual({ respondeuEm: null, semRespostaEm: null });
    expect(leituraDoFollowup(undefined)).toEqual({ respondeuEm: null, semRespostaEm: null });
  });

  it('pulado/fora com o motivo (pulado, não é cliente, não enviar mais)', () => {
    const c = campanha([item('Ana Cliente', 'pulado', { motivo: 'você pulou' }), item('Bia Cliente', 'nao_cliente'), item('Caio Cliente', 'nao_enviar', { motivo: 'pediu para sair' })]);
    const linhas = montarRelatorio(c, SEM_FONTES);
    expect(linhas.map((l) => [l.situacao, l.motivo])).toEqual([
      ['pulado', 'você pulou'],
      ['pulado', 'marcado como "não é cliente"'],
      ['pulado', 'pediu para sair'],
    ]);
    expect(ROTULO_SITUACAO.pulado).toBe('Pulado/Fora');
  });

  it('revisar (e problema) com o motivo', () => {
    const c = campanha([item('Ana Cliente', 'revisar', { motivo: 'sem confirmação do envio' }), item('Bia Cliente', 'problema', { motivo: 'conversa não abriu' })]);
    const linhas = montarRelatorio(c, SEM_FONTES);
    expect(linhas.map((l) => [l.situacao, l.motivo])).toEqual([
      ['revisar', 'sem confirmação do envio'],
      ['revisar', 'problema: conversa não abriu'],
    ]);
  });

  it('anexos: "Anexo enviado N de M" (item pendente com o texto já enviado conta como enviado)', () => {
    const anexos = [1, 2, 3].map((n) => ({ id: `a${n}`, nome: `f${n}.pdf`, tipo: 'application/pdf', tamanho: 10, hash: `h${n}` }));
    const c = campanha([item('Ana Cliente', 'pendente', { progresso: { textoEnviado: true, anexosEnviados: 1 } }), item('Bia Cliente', 'enviado', { progresso: { textoEnviado: true, anexosEnviados: 3 } }), item('Caio Cliente', 'pendente')], { anexos });
    const linhas = montarRelatorio(c, SEM_FONTES);
    expect(linhas.map((l) => [l.situacao, l.anexos])).toEqual([
      ['enviado', { enviados: 1, total: 3 }],
      ['enviado', { enviados: 3, total: 3 }],
      ['preparado', null],
    ]);
    expect(descricaoDaLinha(linhas[0])).toBe('Enviado · Anexo enviado 1 de 3');
  });

  it('só usa envios e acompanhamentos DESTA campanha', () => {
    const c = campanha([item('Ana Cliente', 'enviado')]);
    const outra = { ...envio(c, c.itens[0], { modo: 'automatico' }), id: 'c2:ana-cliente', campanhaId: 'c2' };
    expect(montarRelatorio(c, { ...SEM_FONTES, envios: [outra] })[0].forma).toBeNull();
  });
});

describe('resumo e taxa de resposta observada', () => {
  it('totais por situação e taxa = respondeu / enviados (enviado + respondeu + sem resposta)', () => {
    const c = campanha([
      item('A Cliente', 'enviado'), item('B Cliente', 'enviado'), item('C Cliente', 'enviado'), item('D Cliente', 'enviado'),
      item('E Cliente', 'pendente'), item('F Cliente', 'pulado'), item('G Cliente', 'revisar'),
    ]);
    const fs = [
      followup(c, c.itens[0], { estado: 'precisa', classe: 'interessado', verificadoEm: OBSERVADO_EM }),
      followup(c, c.itens[1], { estado: 'cobranca', verificadoEm: OBSERVADO_EM }),
    ];
    const r = resumirRelatorio(montarRelatorio(c, { ...SEM_FONTES, followups: fs }));
    expect(r.porSituacao).toEqual({ preparado: 1, enviado: 2, respondeu: 1, sem_resposta: 1, pulado: 1, revisar: 1 });
    expect(r).toMatchObject({ total: 7, enviados: 4, respondeu: 1, taxaRespostaObservada: 25 });
  });

  it('nada enviado: taxa null (a tela não inventa 0%)', () => {
    expect(resumirRelatorio(montarRelatorio(campanha([item('A Cliente', 'pendente')]), SEM_FONTES)).taxaRespostaObservada).toBeNull();
  });

  it('a legenda fixa não promete "lido" nem "entregue"', () => {
    expect(LEGENDA_RELATORIO).toBe("A extensão só mostra o que conseguiu observar no WhatsApp Web. 'Sem resposta observada' não garante que o cliente não respondeu.");
    for (const r of Object.values(ROTULO_SITUACAO)) expect(r).not.toMatch(/lid[oa]|entregu/i);
  });
});

describe('filtro e busca', () => {
  const c = campanha([item('Ana Souza Cliente', 'enviado'), item('Álvaro Cliente', 'pulado'), item('Bia Cliente', 'pendente')]);
  const linhas = montarRelatorio(c, SEM_FONTES);

  it('por situação', () => {
    expect(filtrarRelatorio(linhas, 'pulado', '').map((l) => l.nome)).toEqual(['Álvaro Cliente']);
    expect(filtrarRelatorio(linhas, 'todas', '')).toHaveLength(3);
    expect(filtrarRelatorio(linhas, null, '')).toHaveLength(3);
  });

  it('por nome, sem diferenciar acento nem maiúscula', () => {
    expect(filtrarRelatorio(linhas, 'todas', 'ALVARO').map((l) => l.nome)).toEqual(['Álvaro Cliente']);
    expect(filtrarRelatorio(linhas, 'todas', 'souza').map((l) => l.nome)).toEqual(['Ana Souza Cliente']);
    expect(filtrarRelatorio(linhas, 'enviado', 'bia')).toEqual([]);
  });
});

describe('CSV', () => {
  const c = campanha([
    item('Ana "Doce" Cliente', 'enviado', { motivo: 'texto; com ponto e vírgula' }),
    item('Bia Cliente', 'pulado', { motivo: 'linha 1\nlinha 2' }),
    item('Caio Cliente', 'pendente'),
  ]);
  const linhas = montarRelatorio(c, { ...SEM_FONTES, envios: [envio(c, c.itens[0], { modo: 'manual' })] });

  it('UTF-8 com BOM, separador ponto e vírgula, colunas fixas e quebra de linha CRLF', () => {
    const csv = csvDoRelatorio(linhas);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    const [cab, ...resto] = csv.slice(1).split('\r\n');
    expect(cab).toBe('nome;situação;enviado em;respondeu em;motivo');
    expect(resto.at(-1)).toBe('');
  });

  it('escapa aspas, ponto e vírgula e quebra de linha dentro da célula', () => {
    const csv = csvDoRelatorio(linhas);
    expect(csv).toContain('"Ana ""Doce"" Cliente";Enviado;10/11/2026 10:30 (manual);;"texto; com ponto e vírgula"');
    expect(csv).toContain('"linha 1\nlinha 2"');
    expect(csv).toContain('Caio Cliente;Preparado (não enviado);;;');
  });

  it('sem telefone quando a extensão não o conhece; com a coluna "telefone" só se alguém tem', () => {
    expect(csvDoRelatorio(linhas)).not.toMatch(/telefone/);
    const comTel = montarRelatorio(c, { ...SEM_FONTES, telefones: new Map([['bia-cliente', '5584999990000']]) });
    const csv = csvDoRelatorio(comTel);
    expect(csv).toContain(';telefone\r\n');
    expect(csv).toContain('5584999990000');
    expect(csv.split('\r\n')[1].endsWith(';')).toBe(true); // quem não tem telefone fica com a célula vazia
  });

  it('célula que o Excel leria como fórmula é neutralizada', () => {
    const csv = csvDoRelatorio(montarRelatorio(campanha([item('=SOMA(1;2) Cliente', 'pendente')]), SEM_FONTES));
    expect(csv).toContain(`"'=SOMA(1;2) Cliente"`);
  });

  it('inclui a data em que a extensão observou a resposta', () => {
    const f = followup(c, c.itens[0], { estado: 'precisa', classe: 'interessado', verificadoEm: OBSERVADO_EM });
    const csv = csvDoRelatorio(montarRelatorio(c, { ...SEM_FONTES, followups: [f] }));
    expect(csv).toContain(';Respondeu;');
    expect(csv).toContain(';14/11/2026 12:05;');
  });
});
