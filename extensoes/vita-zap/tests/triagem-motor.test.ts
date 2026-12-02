// Triagem (0.7.75): o motor com WhatsApp falso, CRM/IA falsos e banco falso (fake-indexeddb). Dados fictícios.
// Camada 1: UMA consulta ao CRM por varredura e nada de IA nem de WhatsApp. Camada 2: limite de 30, Parar, trava, falhas, limpeza
// de dados, nada enviado, resultado guardado por 7 dias e aplicar a ação só no clique.

import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { abrirBanco, lerEstadoTriagem, listarNaoEnviar, salvarContatos, salvarEstadoTriagem, type Banco } from '../src/shared/banco';
import { ESCOLHA_DEFINITIVA } from '../src/shared/bloqueio';
import type { ContatoVarrido } from '../src/shared/contatos';
import type { Fase } from '../src/shared/crm-tipos';
import type { MensagemLida, PedidoConteudo, RespostaConteudo } from '../src/shared/mensagens';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import type { PedidoTriagemIa, ResultadoSituacaoLembretes, ResultadoTriagemIa } from '../src/shared/servico-triagem';
import { criarLembreteDaTriagem, instanteDaData, instanteDoAtalho, moverEtapaDaTriagem, naoEnviarDaTriagem } from '../src/shared/triagem-acoes';
import { CONFIG_TRIAGEM_PADRAO, doGrupo, type ItemTriagem } from '../src/shared/triagem';
import { lerTriagemIa, VALIDADE_IA_MS, type TriagemIa } from '../src/shared/triagem-estado';
import { repositorioFunilLocal } from '../src/shared/funil';
import { falhaAtualDaIa, iaFuncionou } from '../src/sidepanel/saude-painel';
import { atualizarCrmDaTriagem, montarTriagem, MotorTriagemIa } from '../src/sidepanel/triagem-motor';
import { instalarChromeFalso } from './ajuda/chrome-falso';

let n = 0;
const AGORA = new Date('2026-12-02T15:00:00Z');
const DIA = 86_400_000;
const dataHa = (d: number): string => new Date(AGORA.getTime() - d * DIA).toISOString().slice(0, 10);
const varrido = (nome: string, extra: Partial<ContatoVarrido> = {}): ContatoVarrido => ({
  chave: nome.toLowerCase(), nome, rotuloData: 'x', ultimaConversa: dataHa(1), revisarData: null, soNumero: false, pareceGrupo: false, temConversa: true, ultimaDeMim: false, duplicado: false, varridoEm: AGORA.toISOString(), ...extra,
});
const cli = (texto: string): MensagemLida => ({ de: 'cliente', texto, quando: null });
const eu = (texto: string): MensagemLida => ({ de: 'eu', texto, quando: null });
const BOA: TriagemIa = lerTriagemIa({ intencao: 'Quer 10 sacos.', precisaContatoAgora: 'sim', motivo: 'Pergunta sem resposta.', acaoSugerida: 'responder' }, '2026-12-02')!;

let db: Banco;
beforeEach(async () => {
  instalarChromeFalso();
  iaFuncionou();
  db = await abrirBanco(`triagem-${Date.now()}-${(n += 1)}`);
});

describe('camada 1: a única consulta ao CRM', () => {
  const ok = (itens = []): ResultadoSituacaoLembretes => ({ ok: true, valor: { em: AGORA.getTime(), truncado: false, itens } });

  it('guarda a lista com a data e faz UMA chamada', async () => {
    const situacaoLembretes = vi.fn(async () => ok());
    const e = await atualizarCrmDaTriagem(db, { situacaoLembretes }, AGORA);
    expect(situacaoLembretes).toHaveBeenCalledTimes(1);
    expect(e).toMatchObject({ situacaoCrm: 'ok', tentativaCrmEm: AGORA.getTime(), crm: { em: AGORA.getTime() } });
    expect(await lerEstadoTriagem(db)).toMatchObject({ situacaoCrm: 'ok' });
  });

  it('sem login: guarda "sem-login" e apaga a lista antiga; falha: mantém a lista antiga e guarda o motivo', async () => {
    await atualizarCrmDaTriagem(db, { situacaoLembretes: async () => ok() }, AGORA);
    const falhou = await atualizarCrmDaTriagem(db, { situacaoLembretes: async () => ({ ok: false, situacao: 'falhou', motivo: 'rede caiu' }) }, AGORA);
    expect(falhou).toMatchObject({ situacaoCrm: 'falhou', motivoCrm: 'rede caiu', crm: { em: AGORA.getTime() } });
    const sem = await atualizarCrmDaTriagem(db, { situacaoLembretes: async () => ({ ok: false, situacao: 'sem-login', motivo: 'sem login no CRM' }) }, AGORA);
    expect(sem).toMatchObject({ situacaoCrm: 'sem-login', crm: null });
    const lancou = await atualizarCrmDaTriagem(db, { situacaoLembretes: async () => { throw new Error('A extensão não respondeu'); } }, AGORA);
    expect(lancou).toMatchObject({ situacaoCrm: 'falhou', motivoCrm: 'A extensão não respondeu' });
  });

  it('montarTriagem só LÊ o que está guardado: nenhuma chamada ao CRM nem ao WhatsApp, e o resultado é o de `triar`', async () => {
    await salvarContatos(db, [varrido('Ana', { ultimaDeMim: false }), varrido('Bia', { ultimaDeMim: true })]);
    const repo = new RepositorioLocal();
    const m = await montarTriagem(db, repo, CONFIG_TRIAGEM_PADRAO, AGORA);
    expect(m.temContatos).toBe(true);
    expect(m.resultado.contagens).toMatchObject({ esperando: 1, emDia: 1 });
  });

  it('sem varredura guardada: não há o que triar', async () => {
    const m = await montarTriagem(db, new RepositorioLocal(), CONFIG_TRIAGEM_PADRAO, AGORA);
    expect(m.temContatos).toBe(false);
  });
});

// ── camada 2 ─────────────────────────────────────────────────────────────────

interface Cenario {
  conversas?: Record<string, MensagemLida[] | { codigo: Extract<RespostaConteudo, { ok: false }>['codigo']; erro: string }>;
  iaFalhaNaN?: { n: number; motivo: 'limite' | 'indisponivel' | 'sessao'; mensagem: string };
  parar?: () => boolean;
}

async function montarMotor(nomes: string[], c: Cenario = {}) {
  await salvarContatos(db, nomes.map((x) => varrido(x)));
  const pedidos: PedidoConteudo[] = [];
  const paraIa: PedidoTriagemIa[] = [];
  const esperas: number[] = [];
  let chamadasIa = 0;
  const pedir = async (p: PedidoConteudo): Promise<RespostaConteudo> => {
    pedidos.push(p);
    if (p.tipo !== 'lerConversa') return { ok: true };
    const conv = c.conversas?.[p.nome] ?? [cli('Quanto custa o saco? meu cpf 123.456.789-09, tel (84) 99999-8888, ana@exemplo.com')];
    if (!Array.isArray(conv)) return { ok: false, codigo: conv.codigo, erro: conv.erro };
    return { ok: true, mensagens: conv };
  };
  const ia = {
    async triarConversa(p: PedidoTriagemIa): Promise<ResultadoTriagemIa> {
      chamadasIa += 1;
      paraIa.push(p);
      if (c.iaFalhaNaN && chamadasIa === c.iaFalhaNaN.n) return { ok: false, motivo: c.iaFalhaNaN.motivo, erro: { tipo: 'limite', mensagem: c.iaFalhaNaN.mensagem } };
      return { ok: true, valor: BOA };
    },
  };
  let agora = AGORA.getTime();
  const motor = new MotorTriagemIa({ db, pedir, ia, agora: () => new Date(agora), aleatorio: () => 0.5, esperar: async (ms) => { esperas.push(ms); agora += ms; } });
  const itens = async (): Promise<ItemTriagem[]> => doGrupo((await montarTriagem(db, new RepositorioLocal(), CONFIG_TRIAGEM_PADRAO, new Date(agora))).resultado, 'esperando');
  return { motor, pedidos, paraIa, esperas, itens, avancar: (ms: number) => { agora += ms; } };
}

describe('camada 2: IA só sob pedido', () => {
  it('analisa e guarda o resultado por contato; só LÊ conversas (nenhum outro pedido ao WhatsApp)', async () => {
    const t = await montarMotor(['Ana', 'Bia']);
    const r = await t.motor.analisar(await t.itens());
    expect(r).toMatchObject({ planejados: 2, analisados: 2, semResultado: 0, parou: false, aviso: null });
    expect(new Set(t.pedidos.map((p) => p.tipo))).toEqual(new Set(['lerConversa']));
    const e = await lerEstadoTriagem(db);
    expect(Object.keys(e.ia).sort()).toEqual(['ana', 'bia']);
    expect(e.ia.ana).toMatchObject({ estado: 'aberto', ia: { precisaContatoAgora: 'sim', acaoSugerida: 'responder' } });
  });

  it('manda à IA só as últimas 12 mensagens, limpas de CPF/CNPJ/telefone/e-mail/PIX, e só o primeiro nome', async () => {
    const cru = Array.from({ length: 15 }, (_, i) => (i % 2 ? eu : cli)(`msg ${i} cpf 123.456.789-09 cnpj 12.345.678/0001-95 tel (84) 99999-8888 ana@exemplo.com pix 123e4567-e89b-12d3-a456-426614174000`));
    const t = await montarMotor(['Ana Souza'], { conversas: { 'Ana Souza': cru } });
    await t.motor.analisar(await t.itens());
    const p = t.paraIa[0];
    expect(p.mensagens).toHaveLength(12);
    for (const vazado of ['123.456.789-09', '12.345.678/0001-95', '99999-8888', 'ana@exemplo.com', '123e4567', 'Souza']) expect(JSON.stringify(p)).not.toContain(vazado);
    expect(p.primeiroNome).toBe('Ana');
    expect(p.mensagens.every((m) => m.de === 'cliente' || m.de === 'nos')).toBe(true);
    expect(p).toMatchObject({ diasSemConversa: 1 });
  });

  it('no máximo 30 por pedido; os outros ficam para o próximo e o próximo NÃO repete os já analisados', async () => {
    const nomes = Array.from({ length: 45 }, (_, i) => `Cliente ${String(i).padStart(2, '0')}`);
    const t = await montarMotor(nomes);
    const r1 = await t.motor.analisar(await t.itens());
    expect(r1).toMatchObject({ planejados: 30, analisados: 30, restantes: 15 });
    expect(t.paraIa).toHaveLength(30);
    const r2 = await t.motor.analisar(await t.itens());
    expect(r2).toMatchObject({ planejados: 15, analisados: 15, jaAnalisados: 30, restantes: 0 });
    expect(t.paraIa).toHaveLength(45);
    const r3 = await t.motor.analisar(await t.itens());
    expect(r3).toMatchObject({ planejados: 0, analisados: 0, jaAnalisados: 45 });
    expect(t.paraIa).toHaveLength(45);
  });

  it('pausa humana entre as leituras (1,5 a 4 s), e nenhuma depois da última', async () => {
    const t = await montarMotor(['Ana', 'Bia', 'Caio']);
    await t.motor.analisar(await t.itens());
    expect(t.esperas).toEqual([2750, 2750]);
  });

  it('Parar: para antes da próxima conversa e guarda o que já saiu', async () => {
    const t = await montarMotor(['Ana', 'Bia', 'Caio']);
    let feitos = 0;
    const r = await t.motor.analisar(await t.itens(), { aoProgredir: () => (feitos += 1), parar: () => feitos >= 1 });
    expect(r).toMatchObject({ analisados: 1, parou: true });
    expect(t.pedidos.filter((p) => p.tipo === 'lerConversa')).toHaveLength(1);
    expect(Object.keys((await lerEstadoTriagem(db)).ia)).toEqual(['ana']);
  });

  it('progresso "3 de 30": avisa cada contato com o total', async () => {
    const t = await montarMotor(['Ana', 'Bia', 'Caio']);
    const visto: string[] = [];
    await t.motor.analisar(await t.itens(), { aoProgredir: (f, tot, nome) => visto.push(`${f} de ${tot}: ${nome}`) });
    expect(visto).toEqual(['1 de 3: Ana', '2 de 3: Bia', '3 de 3: Caio']);
  });

  it('IA fora do ar / limite: PARA na hora, avisa em português, marca a saúde da IA e guarda o que já saiu', async () => {
    const t = await montarMotor(['Ana', 'Bia', 'Caio'], { iaFalhaNaN: { n: 2, motivo: 'limite', mensagem: 'Limite diário de análises da IA atingido.' } });
    const r = await t.motor.analisar(await t.itens());
    expect(r).toMatchObject({ analisados: 1, aviso: 'Limite diário de análises da IA atingido.' });
    expect(t.paraIa).toHaveLength(2);
    expect(Object.keys((await lerEstadoTriagem(db)).ia)).toEqual(['ana']);
    expect(falhaAtualDaIa()?.motivo).toMatch(/Limite diário/);
  });

  it('conversa que não deu para ler vira "não analisado" (sem IA) e a análise segue; erro geral do WhatsApp para tudo', async () => {
    const t = await montarMotor(['Ana', 'Bia', 'Caio'], { conversas: { Bia: { codigo: 'grupo', erro: 'é um grupo' } } });
    const r = await t.motor.analisar(await t.itens());
    expect(r).toMatchObject({ analisados: 2, semResultado: 1 });
    expect((await lerEstadoTriagem(db)).ia.bia).toMatchObject({ estado: 'erro', erro: expect.stringContaining('é um grupo') });
    expect(t.paraIa).toHaveLength(2);

  });

  it('erro geral do WhatsApp (não pronto, seletor, ocupado): a análise PARA e diz por quê', async () => {
    const t = await montarMotor(['Dora', 'Edu'], { conversas: { Dora: { codigo: 'nao_pronto', erro: 'WhatsApp Web não está pronto' } } });
    const r = await t.motor.analisar(await t.itens());
    expect(r).toMatchObject({ analisados: 0, aviso: 'WhatsApp Web não está pronto' });
    expect(t.paraIa).toHaveLength(0);
    expect(t.pedidos).toHaveLength(1);
  });

  it('conversa sem mensagens: nem chama a IA', async () => {
    const t = await montarMotor(['Ana'], { conversas: { Ana: [] } });
    const r = await t.motor.analisar(await t.itens());
    expect(r).toMatchObject({ analisados: 0, semResultado: 1 });
    expect(t.paraIa).toHaveLength(0);
  });

  it('resultado vale 7 dias: depois disso o contato volta a poder ser analisado; "refazer" analisa de novo antes', async () => {
    const t = await montarMotor(['Ana']);
    const itens = await t.itens();
    await t.motor.analisar(itens);
    expect(t.paraIa).toHaveLength(1);
    await t.motor.analisar(itens);
    expect(t.paraIa).toHaveLength(1);
    await t.motor.analisar(itens, { refazer: new Set(['ana']) });
    expect(t.paraIa).toHaveLength(2);
    t.avancar(VALIDADE_IA_MS + 1000);
    await t.motor.analisar(itens);
    expect(t.paraIa).toHaveLength(3);
  });

  it('marcar: "aplicado" e "ignorado" ficam guardados (e o ignorado não reaparece como sugestão)', async () => {
    const t = await montarMotor(['Ana', 'Bia']);
    await t.motor.analisar(await t.itens());
    await t.motor.marcar('ana', 'aplicado');
    await t.motor.marcar('bia', 'ignorado');
    await t.motor.marcar('naoexiste', 'ignorado');
    const e = await lerEstadoTriagem(db);
    expect([e.ia.ana.estado, e.ia.bia.estado]).toEqual(['aplicado', 'ignorado']);
    expect(e.ia.naoexiste).toBeUndefined();
  });
});

// ── ações (um clique cada) ───────────────────────────────────────────────────

describe('ações da linha', () => {
  const item = (extra: Partial<ItemTriagem> = {}): ItemTriagem => ({ chave: 'ana', nome: 'Ana', grupo: 'esperando', marcas: [], motivo: 'm', ultimaConversa: '2026-12-01', diasSemConversa: 1, ultimaDoCliente: true, ...extra });

  it('atalhos de lembrete: +1h, amanhã 9h, +3 dias, +7 dias (9h de Fortaleza)', () => {
    expect(instanteDoAtalho('uma_hora', AGORA)).toBe(AGORA.getTime() + 3_600_000);
    expect(new Date(instanteDoAtalho('amanha', AGORA)).toISOString()).toBe('2026-12-03T12:00:00.000Z');
    expect(new Date(instanteDoAtalho('tres_dias', AGORA)).toISOString()).toBe('2026-12-05T12:00:00.000Z');
    expect(new Date(instanteDoAtalho('sete_dias', AGORA)).toISOString()).toBe('2026-12-09T12:00:00.000Z');
    expect(new Date(instanteDaData('2026-12-10')).toISOString()).toBe('2026-12-10T12:00:00.000Z');
  });

  it('lembrete: com lead do CRM ligado por TELEFONE ou VÍNCULO, muda no CRM; por nome só ou sem lead, fica aqui', async () => {
    const reagendarTask = vi.fn(async () => ({ ok: true as const }));
    const criarLembrete = vi.fn(async () => ({ ok: true as const, lembrete: {} as never }));
    const repo = { reagendarTask, criarLembrete };
    const quando = AGORA.getTime() + DIA;
    expect(await criarLembreteDaTriagem(repo, item({ taskId: 7, como: 'telefone' }), quando, AGORA)).toEqual({ ok: true, onde: 'crm' });
    expect(await criarLembreteDaTriagem(repo, item({ taskId: 7, como: 'vinculo' }), quando, AGORA)).toEqual({ ok: true, onde: 'crm' });
    expect(reagendarTask).toHaveBeenCalledTimes(2);
    expect(reagendarTask).toHaveBeenCalledWith(7, quando);
    expect(await criarLembreteDaTriagem(repo, item({ taskId: 7, como: 'nome' }), quando, AGORA)).toEqual({ ok: true, onde: 'aqui' });
    expect(await criarLembreteDaTriagem(repo, item({ telefone: '5584999990000' }), quando, AGORA)).toEqual({ ok: true, onde: 'aqui' });
    expect(reagendarTask).toHaveBeenCalledTimes(2);
    expect(criarLembrete).toHaveBeenLastCalledWith({ ref: { nome: 'Ana', telefone: '5584999990000' }, venceEm: quando }, AGORA);
  });

  it('lembrete: erro do CRM ou da agenda local volta em texto, sem lançar', async () => {
    const r1 = await criarLembreteDaTriagem({ reagendarTask: async () => ({ ok: false, erro: { tipo: 'rede', mensagem: 'sem rede' } }), criarLembrete: vi.fn() }, item({ taskId: 1, como: 'telefone' }), 1, AGORA);
    expect(r1).toEqual({ ok: false, erro: 'sem rede' });
    const r2 = await criarLembreteDaTriagem({ reagendarTask: vi.fn(), criarLembrete: async () => ({ ok: false, erro: 'Esse horário já passou.' }) }, item(), 1, AGORA);
    expect(r2).toEqual({ ok: false, erro: 'Esse horário já passou.' });
  });

  it('lembrete local de verdade (repositório local): aparece na lista de lembretes do CRM local', async () => {
    const chrome = instalarChromeFalso();
    const repo = new RepositorioLocal();
    const r = await criarLembreteDaTriagem({ criarLembrete: (e, a) => repo.criarLembrete(e, a), reagendarTask: vi.fn() }, item(), instanteDoAtalho('amanha', new Date()), new Date());
    expect(r).toEqual({ ok: true, onde: 'aqui' });
    expect((await repo.listarLembretes()).map((l) => l.nome)).toEqual(['Ana']);
    expect(chrome.dados.size).toBeGreaterThan(0);
  });

  it('mover etapa: pelo repositório do funil (grava a fase e a data de entrada); mover para a mesma etapa não faz nada', async () => {
    instalarChromeFalso();
    const repo = new RepositorioLocal();
    const funil = repositorioFunilLocal(repo);
    const m = await moverEtapaDaTriagem(funil, item(), 'negociando' as Fase);
    expect(m).toMatchObject({ para: 'negociando' });
    const c = (await repo.listarContatos()).find((x) => x.nome === 'Ana');
    expect(c?.fase).toBe('negociando');
    expect(c?.faseDesde).toBeTruthy();
    expect(await moverEtapaDaTriagem(funil, item(), 'negociando')).toBeNull();
  });

  it('não enviar mais: grava o bloqueio escolhido (definitivo ou pausa) e some da triagem', async () => {
    await salvarContatos(db, [varrido('Ana'), varrido('Bia')]);
    await naoEnviarDaTriagem(db, item(), ESCOLHA_DEFINITIVA, AGORA);
    await naoEnviarDaTriagem(db, item({ chave: 'bia', nome: 'Bia' }), { prazo: { tipo: 'dias', dias: 30 } }, new Date());
    const lista = await listarNaoEnviar(db);
    expect(lista.map((x) => [x.chave, x.ate === undefined])).toEqual(expect.arrayContaining([['ana', true], ['bia', false]]));
    const m = await montarTriagem(db, new RepositorioLocal(), CONFIG_TRIAGEM_PADRAO, new Date());
    expect(m.resultado.contagens.naoEnviar).toBe(2);
    expect(m.resultado.contagens.esperando).toBe(0);
  });
});

describe('estado guardado', () => {
  it('salvar e ler de volta normaliza e poda', async () => {
    await salvarEstadoTriagem(db, { crm: null, situacaoCrm: 'sem-login', tentativaCrmEm: 5, ia: { velho: { chave: 'velho', nome: 'V', analisadoEm: 1, estado: 'aberto', ia: BOA } } });
    const e = await lerEstadoTriagem(db);
    expect(e.situacaoCrm).toBe('sem-login');
    expect(Object.keys(e.ia)).toEqual(['velho']); // a poda de 7 dias acontece ao analisar/atualizar, não ao ler
  });
});
