// 0.7.69: período configurável do follow-up (21/45/60/90), "Situação agora", mensagem de "nada para verificar" (uma por causa),
// lista de campanhas guardadas e o passo a passo. Funções puras + o motor com banco falso. Dados fictícios.

import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { abrirBanco, exportarTudo, importarTudo, lerConfigFollowup, listarFollowups, salvarCampanha, salvarConfigFollowup, registrarEnvio, type Banco } from '../src/shared/banco';
import type { Campanha, ItemCampanha } from '../src/shared/campanha';
import type { Envio } from '../src/shared/exportar';
import { lerBackup } from '../src/shared/exportar';
import { FILTROS_PADRAO } from '../src/shared/filtros';
import { CONFIG_FOLLOWUP_PADRAO, JANELA_DIAS, PERIODOS_FOLLOWUP, normalizarConfigFollowup, normalizarPeriodo, novosFollowups, type Followup } from '../src/shared/followup';
import { campanhasGuardadas, linhasDaSituacao, mensagemDeLeituraComProblema, mensagemDeNadaParaVerificar, passoAtual, situacaoAgora } from '../src/shared/situacao-followup';
import { MotorFollowup } from '../src/sidepanel/followup-motor';

// 17/11/2026 10:00 em Fortaleza (UTC-3)
const AGORA = new Date('2026-11-17T13:00:00.000Z');
const antes = (dias: number, horas = 0) => new Date(AGORA.getTime() - dias * 86_400_000 - horas * 3_600_000).toISOString();

const item = (chave: string, status: ItemCampanha['status'] = 'enviado'): ItemCampanha => ({
  chave,
  nome: `Cliente ${chave}`,
  primeiroNome: chave,
  modelo: 'Oi {primeiroNome}, tudo bem?',
  status,
  motivo: null,
  atualizadoEm: null,
});
const campanha = (id: string, itens: ItemCampanha[], extra: Partial<Campanha> = {}): Campanha => ({
  id,
  nome: `Campanha ${id}`,
  criadaEm: antes(5),
  aprovadaEm: antes(5),
  termoBusca: 'x',
  filtros: FILTROS_PADRAO,
  modelos: [],
  status: 'concluida',
  motivoPausa: null,
  itens,
  problemasSeguidos: 0,
  ultimoEnvioEm: null,
  intervaloAtualSeg: null,
  ...extra,
});
const envio = (campanhaId: string, chave: string, enviadoEm: string): Envio => ({ id: `${campanhaId}:${chave}`, campanhaId, chave, nome: chave, enviadoEm, textoConfere: true });
const followup = (parcial: Partial<Followup> = {}): Followup => ({
  id: 'A:ana',
  campanhaId: 'A',
  chave: 'ana',
  nome: 'Cliente ana',
  primeiroNome: 'ana',
  mensagemCampanha: 'Oi ana, tudo bem?',
  enviadoEm: antes(4),
  estado: 'monitorando',
  motivo: null,
  verificadoEm: null,
  cobrancas: [],
  cobrancaModelo: null,
  cobrancaOrigem: null,
  atualizadoEm: antes(4),
  ...parcial,
});
const CONFIG = { dias: 3, periodoDias: 21 };
const entrada = (campanhas: Campanha[], envios: Envio[] = [], followups: Followup[] = []) => ({ campanhas, envios, followups });

/** `n` disparos da campanha `id`, todos enviados há `dias` dias. */
function disparos(id: string, n: number, dias: number, prefixo = 'c'): { itens: ItemCampanha[]; envios: Envio[] } {
  const chaves = Array.from({ length: n }, (_, i) => `${prefixo}${i}`);
  return { itens: chaves.map((k) => item(k)), envios: chaves.map((k) => envio(id, k, antes(dias))) };
}

describe('período do follow-up (0.7.69)', () => {
  it('opções 21 / 45 / 60 / 90, padrão 21 (a constante antiga continua valendo)', () => {
    expect(PERIODOS_FOLLOWUP).toEqual([21, 45, 60, 90]);
    expect(JANELA_DIAS).toBe(21);
    expect(CONFIG_FOLLOWUP_PADRAO.periodoDias).toBe(21);
  });

  it('novosFollowups usa o período da configuração: 30 dias entra com 45, 60 dias só com 60+, 100 dias nunca', () => {
    const c = campanha('A', [item('a30'), item('a60'), item('a100')]);
    const envios = [envio('A', 'a30', antes(30)), envio('A', 'a60', antes(60)), envio('A', 'a100', antes(100))];
    const ids = (periodo?: number) => novosFollowups([c], envios, [], AGORA, periodo).map((f) => f.chave);
    expect(ids()).toEqual([]); // padrão 21
    expect(ids(21)).toEqual([]);
    expect(ids(45)).toEqual(['a30']);
    expect(ids(60)).toEqual(['a30', 'a60']);
    expect(ids(90)).toEqual(['a30', 'a60']);
  });

  it('o limite é inclusivo (exatamente 45 dias entra) e não recria quem já é acompanhado', () => {
    const c = campanha('A', [item('a45')]);
    const e = [envio('A', 'a45', antes(45))];
    const novos = novosFollowups([c], e, [], AGORA, 45);
    expect(novos).toHaveLength(1);
    expect(novosFollowups([c], e, novos, AGORA, 45)).toEqual([]);
    expect(novosFollowups([c], [envio('A', 'a45', antes(46))], [], AGORA, 45)).toEqual([]);
  });

  it('saneamento: só 21/45/60/90; qualquer outra coisa vira o mais próximo ou o padrão', () => {
    expect(normalizarPeriodo(45)).toBe(45);
    expect(normalizarPeriodo(30)).toBe(21);
    expect(normalizarPeriodo(55)).toBe(60);
    expect(normalizarPeriodo(1000)).toBe(90);
    expect(normalizarPeriodo(-5)).toBe(21);
    for (const x of ['90', null, undefined, Number.NaN, Number.POSITIVE_INFINITY]) expect(normalizarPeriodo(x), String(x)).toBe(21);
    expect(normalizarConfigFollowup({ periodoDias: 90 }).periodoDias).toBe(90);
    expect(normalizarConfigFollowup({ periodoDias: 7 }).periodoDias).toBe(21);
    expect(normalizarConfigFollowup({}).periodoDias).toBe(21); // config guardada antes da 0.7.69
    expect(normalizarConfigFollowup(null).periodoDias).toBe(21);
  });

  it('o motor, ao verificar com período maior, passa a acompanhar os disparos antigos (e nenhuma trava muda)', async () => {
    const db = await abrirBanco(`periodo-${Date.now()}-${Math.random()}`);
    const { itens, envios } = disparos('A', 3, 40);
    await salvarCampanha(db, campanha('A', itens));
    for (const e of envios) await registrarEnvio(db, { campanhaId: e.campanhaId, chave: e.chave, nome: e.nome, enviadoEm: e.enviadoEm, textoConfere: true });
    const motor = new MotorFollowup({ db, agora: () => AGORA } as never);
    expect(await motor.sincronizar(21)).toHaveLength(0);
    expect(await listarFollowups(db)).toHaveLength(0);
    expect(await motor.sincronizar(45)).toHaveLength(3);
    expect((await listarFollowups(db)).every((f) => f.estado === 'monitorando' && f.cobrancas.length === 0)).toBe(true);
    // sem argumento lê o período guardado na configuração
    const db2 = await abrirBanco(`periodo2-${Date.now()}-${Math.random()}`);
    await salvarCampanha(db2, campanha('A', itens));
    await salvarConfigFollowup(db2, { ...CONFIG_FOLLOWUP_PADRAO, periodoDias: 60 });
    const e0 = envios[0];
    await registrarEnvio(db2, { campanhaId: e0.campanhaId, chave: e0.chave, nome: e0.nome, enviadoEm: e0.enviadoEm, textoConfere: true });
    expect(await new MotorFollowup({ db: db2, agora: () => AGORA } as never).sincronizar()).toHaveLength(1);
  });

  it('backup ida e volta: o período vai no arquivo e volta igual; backup antigo (sem o campo) volta com 21', async () => {
    const origem: Banco = await abrirBanco(`backup-a-${Date.now()}-${Math.random()}`);
    await salvarConfigFollowup(origem, { ...CONFIG_FOLLOWUP_PADRAO, periodoDias: 60 });
    const arquivo = JSON.stringify(await exportarTudo(origem, AGORA, '0.7.69'));
    expect(JSON.parse(arquivo).lojas.followupConfig.periodoDias).toBe(60);
    const lido = lerBackup(arquivo);
    if (!lido.ok) throw new Error(lido.erro);
    const destino = await abrirBanco(`backup-b-${Date.now()}-${Math.random()}`);
    await importarTudo(destino, lido.backup, 'substituir');
    expect((await lerConfigFollowup(destino)).periodoDias).toBe(60);

    const antigo = JSON.parse(arquivo) as { lojas: { followupConfig: Record<string, unknown> } };
    delete antigo.lojas.followupConfig.periodoDias;
    const lido2 = lerBackup(JSON.stringify(antigo));
    if (!lido2.ok) throw new Error(lido2.erro);
    const destino2 = await abrirBanco(`backup-c-${Date.now()}-${Math.random()}`);
    await importarTudo(destino2, lido2.backup, 'substituir');
    expect((await lerConfigFollowup(destino2)).periodoDias).toBe(21);
  });
});

describe('situacaoAgora (o quadro "Situação agora")', () => {
  it('separa aguardando, prontos, antigos e "Precisa de você", com a data em que o primeiro fica pronto', () => {
    const c = campanha('A', [item('pronto'), item('espera'), item('velho')]);
    const envios = [envio('A', 'pronto', antes(4)), envio('A', 'espera', antes(1)), envio('A', 'velho', antes(30))];
    const precisa = followup({ id: 'B:x', chave: 'x', estado: 'precisa' });
    const s = situacaoAgora(entrada([c], envios, [precisa]), CONFIG, AGORA);
    expect(s).toMatchObject({ aguardando: 1, prontos: 1, verificadosRecentes: 0, foraDoPeriodo: 1, precisaDeVoce: 1, acompanhando: 2, disparos: 3 });
    expect(s.limiar).toEqual({ tipo: 'dias', dias: 3 });
    expect(s.primeiroPronto).toEqual({ data: '2026-11-19', hora: null }); // enviado 16/11 + 3 dias
  });

  it('contar o que o próximo "sincronizar" vai criar: o período maior tira o disparo de "antigos" e o põe no acompanhamento', () => {
    const c = campanha('A', [item('a30')]);
    const e = [envio('A', 'a30', antes(30))];
    expect(situacaoAgora(entrada([c], e), { dias: 3, periodoDias: 21 }, AGORA)).toMatchObject({ foraDoPeriodo: 1, prontos: 0, acompanhando: 0 });
    expect(situacaoAgora(entrada([c], e), { dias: 3, periodoDias: 45 }, AGORA)).toMatchObject({ foraDoPeriodo: 0, prontos: 1, acompanhando: 1 });
  });

  it('já verificado nas últimas 12 h não está "pronto" (o botão, que força, relê)', () => {
    const f = followup({ verificadoEm: antes(0, 3) });
    expect(situacaoAgora(entrada([], [], [f]), CONFIG, AGORA)).toMatchObject({ prontos: 0, verificadosRecentes: 1 });
    expect(situacaoAgora(entrada([], [], [f]), CONFIG, AGORA, { forcar: true })).toMatchObject({ prontos: 1, verificadosRecentes: 0 });
    expect(situacaoAgora(entrada([], [], [followup({ verificadoEm: antes(0, 13) })]), CONFIG, AGORA)).toMatchObject({ prontos: 1, verificadosRecentes: 0 });
  });

  it('com as regras do botão (2 horas) o "pronto" muda e a hora aparece', () => {
    const f = followup({ enviadoEm: new Date(AGORA.getTime() - 30 * 60_000).toISOString() }); // 09:30 em Fortaleza
    const s = situacaoAgora(entrada([], [], [f]), CONFIG, AGORA, { recentes: true, forcar: true });
    expect(s).toMatchObject({ aguardando: 1, prontos: 0, limiar: { tipo: 'horas', horas: 2 } });
    expect(s.primeiroPronto).toEqual({ data: '2026-11-17', hora: '11:30' });
    expect(situacaoAgora(entrada([], [], [f]), CONFIG, AGORA)).toMatchObject({ aguardando: 1 });
  });

  it('campanhas de cobrança e de reativação nunca entram na conta; revisar conta como "precisa de você"', () => {
    const cob = campanha('F', [item('z')], { tipo: 'followup' });
    const rea = campanha('R', [item('y')], { tipo: 'reativacao' });
    const s = situacaoAgora(entrada([cob, rea], [envio('F', 'z', antes(5)), envio('R', 'y', antes(5))], [followup({ estado: 'revisar' })]), CONFIG, AGORA);
    expect(s).toMatchObject({ disparos: 0, acompanhando: 0, foraDoPeriodo: 0, precisaDeVoce: 1 });
  });

  it('linhas do quadro em português simples, só as que têm número', () => {
    const c = campanha('A', [item('pronto'), item('espera'), item('velho')]);
    const envios = [envio('A', 'pronto', antes(4)), envio('A', 'espera', antes(1)), envio('A', 'velho', antes(30))];
    const linhas = linhasDaSituacao(situacaoAgora(entrada([c], envios), CONFIG, AGORA), AGORA);
    expect(linhas).toEqual([
      '1 disparo ainda não completou 3 dias (o primeiro fica pronto em 19/11).',
      '1 disparo pronto para verificar.',
      '1 disparo é antigo (mais de 21 dias): aumente o período se quiser acompanhá-los.',
    ]);
    expect(linhasDaSituacao(situacaoAgora(entrada([]), CONFIG, AGORA), AGORA)).toEqual(['Nenhum disparo para acompanhar agora.']);
  });
});

describe('mensagem quando a verificação não lê nada (nunca fica muda)', () => {
  const msg = (e: ReturnType<typeof entrada>, cfg = CONFIG, opcoes = {}) => mensagemDeNadaParaVerificar(situacaoAgora(e, cfg, AGORA, opcoes), AGORA);

  it('causa: disparos que ainda não completaram os dias + disparos antigos (o exemplo do dono)', () => {
    const novos = disparos('A', 6, 1, 'n');
    const velhos = disparos('B', 14, 40, 'v');
    const m = msg(entrada([campanha('A', novos.itens), campanha('B', velhos.itens)], [...novos.envios, ...velhos.envios]));
    expect(m).toBe('Nada para verificar agora: 6 disparos ainda não completaram 3 dias (o primeiro fica pronto em 19/11). 14 disparos são antigos (mais de 21 dias): aumente o período se quiser acompanhá-los.');
  });

  it('causa: nenhuma campanha guardada (explica de onde vem o follow-up e manda para o backup)', () => {
    const m = msg(entrada([]));
    expect(m).toMatch(/nenhuma campanha enviada pela aba 3\. Envio está guardada neste computador/);
    expect(m).toMatch(/mensagens mandadas à mão no WhatsApp não entram/);
    expect(m).toMatch(/restaure o backup na aba Dados/);
  });

  it('causa: já verificados há pouco (a leitura vale por 12 horas)', () => {
    const m = msg(entrada([], [], [followup({ verificadoEm: antes(0, 2) }), followup({ id: 'A:bia', chave: 'bia', verificadoEm: antes(0, 5) })]));
    expect(m).toBe('Nada para verificar agora: 2 já foram verificados nas últimas 12 horas (a leitura vale por 12 horas).');
  });

  it('causa: botão "Verificar agora" e disparos de menos de 2 horas', () => {
    const recente = followup({ enviadoEm: new Date(AGORA.getTime() - 30 * 60_000).toISOString() });
    expect(msg(entrada([], [], [recente]), CONFIG, { recentes: true, forcar: true })).toBe('Nada para verificar agora: 1 disparo foi enviado há menos de 2 horas (o primeiro fica pronto hoje às 11:30).');
    const dois = [recente, followup({ id: 'A:bia', chave: 'bia', enviadoEm: new Date(AGORA.getTime() - 60 * 60_000).toISOString() })];
    expect(msg(entrada([], [], dois), CONFIG, { recentes: true, forcar: true })).toMatch(/^Nada para verificar agora: 2 disparos foram enviados há menos de 2 horas \(o primeiro fica pronto hoje às 11:00\)\.$/);
  });

  it('causa: só há gente em "Precisa de você"; ou tudo já foi resolvido', () => {
    expect(msg(entrada([], [], [followup({ estado: 'precisa' })]))).toBe('Nada para verificar agora: 1 contato espera por você em "Precisa de você".');
    expect(msg(entrada([], [], [followup({ estado: 'precisa' }), followup({ id: 'A:b', chave: 'b', estado: 'revisar' })]))).toBe('Nada para verificar agora: 2 contatos esperam por você em "Precisa de você".');
    const c = campanha('A', [item('ana')]);
    expect(msg(entrada([c], [envio('A', 'ana', antes(5))], [followup({ estado: 'resolvido' })]))).toBe('Nada para verificar agora: todos os disparos acompanhados já foram verificados (veja a lista "Resolvido").');
  });

  it('causa: no período máximo (90) não adianta aumentar', () => {
    const v = disparos('B', 2, 120);
    expect(msg(entrada([campanha('B', v.itens)], v.envios), { dias: 3, periodoDias: 90 })).toBe('Nada para verificar agora: 2 disparos são antigos (mais de 90 dias): passaram do período máximo e não são acompanhados.');
  });

  it('WhatsApp ocupado, sem aba ou sem varredura: diz o problema e o que fazer', () => {
    const m = mensagemDeLeituraComProblema('Abra o WhatsApp Web (web.whatsapp.com) nesta janela do Chrome.');
    expect(m).toBe('Não consegui ler as conversas: Abra o WhatsApp Web (web.whatsapp.com) nesta janela do Chrome. Nada foi alterado. Abra o WhatsApp Web, deixe a lista de conversas aparecendo e clique de novo.');
  });
});

describe('passo a passo', () => {
  const base = (mudanca: object) => ({ ...situacaoAgora(entrada([]), CONFIG, AGORA), ...mudanca });
  it('1 enviar, 2 esperar, 3 verificar, 4 julgar (julgar tem prioridade)', () => {
    expect(passoAtual(base({}), 0)).toBe(1);
    expect(passoAtual(base({ aguardando: 2 }), 0)).toBe(2);
    expect(passoAtual(base({ verificadosRecentes: 1 }), 0)).toBe(2);
    expect(passoAtual(base({ aguardando: 2, prontos: 1 }), 0)).toBe(3);
    expect(passoAtual(base({ prontos: 1 }), 5)).toBe(4);
  });
});

describe('campanhas guardadas neste computador', () => {
  const lista = (campanhas: Campanha[], envios: Envio[], followups: Followup[] = [], cfg = CONFIG) => campanhasGuardadas(entrada(campanhas, envios, followups), cfg, AGORA);

  it('uma frase por situação: acompanhando, fora do período, sem envios, encerrada', () => {
    const acomp = disparos('A', 3, 4, 'a'); // 3 prontos
    const c1 = campanha('A', [...acomp.itens, item('esp')], { criadaEm: antes(2) });
    const e1 = [...acomp.envios, envio('A', 'esp', antes(1))];
    const velha = disparos('B', 2, 34, 'v');
    const c2 = campanha('B', velha.itens, { criadaEm: antes(34) });
    const c3 = campanha('C', [item('p', 'pendente')], { criadaEm: antes(10) });
    const c4 = campanha('D', [item('d')], { criadaEm: antes(8) });
    const resolvido = followup({ id: 'D:d', campanhaId: 'D', chave: 'd', estado: 'resolvido' });
    const r = lista([c2, c3, c1, c4], [...e1, ...velha.envios, envio('D', 'd', antes(8))], [resolvido]);
    expect(r.map((c) => c.id)).toEqual(['A', 'D', 'C', 'B']); // mais recentes primeiro
    const por = Object.fromEntries(r.map((c) => [c.id, c]));
    expect(por.A).toMatchObject({ situacao: 'acompanhando', enviados: 4, texto: 'acompanhando (1 aguardando 3 dias, 3 prontos)' });
    expect(por.B).toMatchObject({ situacao: 'fora_do_periodo', enviados: 2, texto: 'fora do período (enviada há 34 dias) — aumente o período para acompanhar' });
    expect(por.C).toMatchObject({ situacao: 'sem_envios', enviados: 0, texto: 'sem envios' });
    expect(por.D).toMatchObject({ situacao: 'encerrada', texto: 'encerrada (todos já verificados)' });
  });

  it('aumentar o período muda a frase da campanha antiga para "acompanhando"', () => {
    const velha = disparos('B', 2, 34, 'v');
    const c = campanha('B', velha.itens);
    expect(lista([c], velha.envios)[0].situacao).toBe('fora_do_periodo');
    expect(lista([c], velha.envios, [], { dias: 3, periodoDias: 45 })[0]).toMatchObject({ situacao: 'acompanhando', texto: 'acompanhando (0 aguardando 3 dias, 2 prontos)' });
  });

  it('mais velha que o período máximo: não promete o que não existe', () => {
    const velha = disparos('B', 1, 120, 'v');
    expect(lista([campanha('B', velha.itens)], velha.envios, [], { dias: 3, periodoDias: 90 })[0].texto).toBe('fora do período (enviada há 120 dias) — mesmo no período máximo (90 dias) ela não entra');
  });

  it('campanha com parte acompanhada e parte antiga mostra as duas coisas; só campanhas comuns aparecem', () => {
    const c = campanha('A', [item('novo'), item('velho')]);
    const e = [envio('A', 'novo', antes(4)), envio('A', 'velho', antes(40))];
    const cob = campanha('F', [item('z')], { tipo: 'followup' });
    const r = lista([c, cob], e);
    expect(r).toHaveLength(1);
    expect(r[0].texto).toBe('acompanhando (0 aguardando 3 dias, 1 pronto); 1 disparo fora do período');
  });

  it('item enviado sem nenhuma data guardada: diz que não dá para acompanhar', () => {
    expect(lista([campanha('A', [item('x')])], [])[0]).toMatchObject({ situacao: 'sem_data' });
  });
});
