// 0.7.68: "Não enviar mais" com prazo (pausa de 30/60/90 dias ou até uma data) × definitivo. Nomes fictícios.
// Pausa vale só neste computador (nunca sobe ao CRM); definitivo da equipe vence a pausa local; antigo sem prazo = definitivo.

import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  abrirBanco,
  exportarTudo,
  importarTudo,
  listarNaoEnviar,
  listarNaoEnviarDefinitivos,
  listarNaoEnviarTodos,
  marcarNaoEnviar,
  salvarNaoEnviar,
  type Banco,
} from '../src/shared/banco';
import {
  bloqueiosParaFiltro,
  editarNaoEnviar,
  ehDefinitivo,
  erroDaEscolha,
  ESCOLHA_DEFINITIVA,
  fimDoDia,
  motivoDoBloqueio,
  novoNaoEnviar,
  passaNoFiltroPrazo,
  pausaVencida,
  rotuloDoPrazo,
} from '../src/shared/bloqueio';
import type { ContatoVarrido } from '../src/shared/contatos';
import { lerBackup, type NaoEnviar } from '../src/shared/exportar';
import { pendentesDeSincronia } from '../src/shared/equipe';
import { aplicarFiltros, FILTROS_PADRAO, type ContextoFiltro } from '../src/shared/filtros';
import { chaveContato } from '../src/shared/nomes';
import { ServicoCrm } from '../src/shared/servico-crm';
import { desmarcarNaEquipe, sincronizarOptOuts, zerarEstadoDaEquipe, type DependenciasEquipe } from '../src/sidepanel/sincronia-equipe';
import { BASE, criarArmazemMemoria, criarCrmFalso, EMAIL, SENHA } from './ajuda/crm-falso';

const AGORA = new Date('2026-12-15T15:00:00.000Z'); // 12:00 em Fortaleza
let n = 0;
let db: Banco;
beforeEach(async () => {
  db = await abrirBanco(`prazo-${Date.now()}-${(n += 1)}`);
});

const contato = (nome: string): ContatoVarrido => ({ chave: chaveContato(nome), nome, rotuloData: '10/11/2026', ultimaConversa: '2026-11-10', revisarData: null, soNumero: false, pareceGrupo: false, temConversa: true, ultimaDeMim: true, duplicado: false, varridoEm: AGORA.toISOString() });
const registro = (nome: string, extra: Partial<NaoEnviar> = {}): NaoEnviar => ({ chave: chaveContato(nome), nome, desde: '2026-12-01T12:00:00.000Z', motivo: 'não enviar mais', origem: 'manual', ...extra });
const ctxEm = (lista: NaoEnviar[], agora: Date): ContextoFiltro => ({ agora, ultimoEnvioPorChave: new Map(), ...bloqueiosParaFiltro(lista, agora) });
const decisao = (nome: string, lista: NaoEnviar[], agora: Date) => aplicarFiltros([contato(nome)], FILTROS_PADRAO, ctxEm(lista, agora))[0].decisao;
const dias = (d: number) => new Date(AGORA.getTime() + d * 86_400_000);

describe('prazo: o que bloqueia e quando vence', () => {
  it('fim do dia no fuso de Fortaleza (23:59:59.999 = 02:59:59.999Z do dia seguinte)', () => {
    expect(fimDoDia('2027-01-15')).toBe('2027-01-16T02:59:59.999Z');
  });

  it('pausa de 30 dias: bloqueia até o fim do dia do 30º dia e libera no dia seguinte, sem ação de ninguém', () => {
    const r = novoNaoEnviar({ chave: 'ana cliente', nome: 'Ana Cliente', motivo: 'não enviar mais', origem: 'manual' }, { prazo: { tipo: 'dias', dias: 30 } }, AGORA);
    expect(r.ate).toBe('2027-01-15T02:59:59.999Z'); // 15/12 + 30 dias = 14/01/2027, até o fim desse dia
    expect(r.prazoDias).toBe(30);
    expect(decisao('Ana Cliente', [r], AGORA).situacao).toBe('excluido');
    expect(decisao('Ana Cliente', [r], new Date('2027-01-15T02:59:00.000Z')).situacao).toBe('excluido'); // 23:59 do último dia
    expect(decisao('Ana Cliente', [r], new Date('2027-01-15T03:00:00.000Z')).situacao).toBe('incluido'); // virou o dia: avaliado normalmente
    expect(pausaVencida(r, new Date('2027-01-15T03:00:00.000Z'))).toBe(true);
  });

  it('60 e 90 dias e "até uma data"', () => {
    expect(novoNaoEnviar({ chave: 'a', nome: 'A', motivo: 'm', origem: 'manual' }, { prazo: { tipo: 'dias', dias: 60 } }, AGORA).ate).toBe(fimDoDia('2027-02-13'));
    expect(novoNaoEnviar({ chave: 'a', nome: 'A', motivo: 'm', origem: 'manual' }, { prazo: { tipo: 'dias', dias: 90 } }, AGORA).ate).toBe(fimDoDia('2027-03-15'));
    const d = novoNaoEnviar({ chave: 'a', nome: 'A', motivo: 'm', origem: 'manual' }, { prazo: { tipo: 'data', data: '2027-03-01' } }, AGORA);
    expect(d).toMatchObject({ ate: fimDoDia('2027-03-01') });
    expect(d.prazoDias).toBeUndefined();
  });

  it('data inválida ou que já passou é recusada; hoje vale', () => {
    expect(erroDaEscolha({ prazo: { tipo: 'data', data: '' } }, AGORA)).toMatch(/válida/);
    expect(erroDaEscolha({ prazo: { tipo: 'data', data: '2026-12-14' } }, AGORA)).toMatch(/já passou/);
    expect(erroDaEscolha({ prazo: { tipo: 'data', data: '2026-12-15' } }, AGORA)).toBeNull();
    expect(erroDaEscolha({ prazo: { tipo: 'dias', dias: 30 } }, AGORA)).toBeNull();
  });

  it('definitivo não vence nunca', () => {
    const r = novoNaoEnviar({ chave: chaveContato('Bia Cliente'), nome: 'Bia Cliente', motivo: 'm', origem: 'manual' }, ESCOLHA_DEFINITIVA, AGORA);
    expect(ehDefinitivo(r)).toBe(true);
    expect(r.ate).toBeUndefined();
    expect(decisao('Bia Cliente', [r], new Date('2099-01-01T00:00:00.000Z')).situacao).toBe('excluido');
  });

  it('registro antigo (sem prazo) continua definitivo, com o motivo "definitivo"', () => {
    const antigo = registro('Caio Cliente');
    expect(ehDefinitivo(antigo)).toBe(true);
    expect(decisao('Caio Cliente', [antigo], dias(3650))).toEqual({ situacao: 'excluido', motivo: 'marcado "Não enviar mais" (definitivo)' });
  });

  it('prazo ilegível falha fechado (vale como definitivo)', () => {
    expect(pausaVencida(registro('Dora', { ate: 'lixo' }), dias(9999))).toBe(false);
  });

  it('pedido de saída pela IA é SEMPRE definitivo, qualquer que seja a escolha recebida', () => {
    const r = novoNaoEnviar({ chave: 'eli', nome: 'Eli', motivo: 'pediu para sair (lido pela IA)', origem: 'ia' }, { prazo: { tipo: 'dias', dias: 30 }, obs: 'x' }, AGORA);
    expect(r.ate).toBeUndefined();
    expect(r.prazoDias).toBeUndefined();
  });
});

describe('motivo na prévia', () => {
  it('pausa: "não enviar até DD/MM/AAAA (pausa de 30 dias) — obs: ..."', () => {
    const r = novoNaoEnviar({ chave: chaveContato('Fabi Cliente'), nome: 'Fabi Cliente', motivo: 'm', origem: 'manual' }, { prazo: { tipo: 'dias', dias: 30 }, obs: '  pediu   para falar em janeiro ' }, AGORA);
    expect(decisao('Fabi Cliente', [r], AGORA).motivo).toBe('não enviar até 14/01/2027 (pausa de 30 dias) — obs: "pediu para falar em janeiro"');
  });

  it('definitivo com observação, e "quem marcou" quando o dado existe', () => {
    const r = registro('Gil Cliente', { obs: 'brigou com o gerente', por: 'Marina' });
    expect(decisao('Gil Cliente', [r], AGORA).motivo).toBe('marcado "Não enviar mais" (definitivo) — obs: "brigou com o gerente" · marcado por Marina');
    expect(motivoDoBloqueio({ ate: undefined })).toBe('marcado "Não enviar mais" (definitivo)');
  });

  it('pausa até uma data', () => {
    expect(motivoDoBloqueio({ ate: fimDoDia('2027-03-01') })).toBe('não enviar até 01/03/2027 (pausa até a data escolhida)');
  });

  it('a observação é cortada em 200 caracteres', () => {
    const r = novoNaoEnviar({ chave: 'a', nome: 'A', motivo: 'm', origem: 'manual' }, { prazo: { tipo: 'definitivo' }, obs: 'x'.repeat(500) }, AGORA);
    expect(r.obs).toHaveLength(200);
  });
});

describe('banco: o que bloqueia, o que a equipe vê', () => {
  it('listarNaoEnviar devolve definitivos e pausas VIGENTES; os vencidos só aparecem na lista completa', async () => {
    await marcarNaoEnviar(db, registro('Ana'), { semAvisar: true });
    await marcarNaoEnviar(db, registro('Bia', { ate: fimDoDia('2027-01-10'), prazoDias: 30 }), { semAvisar: true });
    await marcarNaoEnviar(db, registro('Caio', { ate: fimDoDia('2026-12-01') }), { semAvisar: true });
    expect((await listarNaoEnviar(db, AGORA)).map((x) => x.nome).sort()).toEqual(['Ana', 'Bia']);
    expect((await listarNaoEnviar(db, new Date('2027-02-01T12:00:00Z'))).map((x) => x.nome)).toEqual(['Ana']);
    expect((await listarNaoEnviarTodos(db)).map((x) => x.nome).sort()).toEqual(['Ana', 'Bia', 'Caio']);
    expect((await listarNaoEnviarDefinitivos(db)).map((x) => x.nome)).toEqual(['Ana']);
    const todos = await listarNaoEnviarTodos(db);
    expect(todos.filter((x) => passaNoFiltroPrazo(x, 'vencidos', AGORA)).map((x) => x.nome)).toEqual(['Caio']);
    expect(todos.filter((x) => passaNoFiltroPrazo(x, 'com_prazo', AGORA)).map((x) => x.nome)).toEqual(['Bia']);
    expect(todos.filter((x) => passaNoFiltroPrazo(x, 'definitivos', AGORA)).map((x) => x.nome)).toEqual(['Ana']);
    expect(rotuloDoPrazo(todos.find((x) => x.nome === 'Caio')!, AGORA)).toBe('venceu em 01/12/2026');
  });

  it('a pausa não conta como "pendente de sincronização" (nunca sobe ao CRM)', () => {
    expect(pendentesDeSincronia([registro('A'), registro('B', { ate: fimDoDia('2027-01-10') }), registro('C', { crm: true })])).toBe(1);
  });

  it('um definitivo (IA, equipe, "Nunca mais") substitui a pausa; uma pausa nunca substitui um definitivo; pausa sobre pausa vale a mais longa', async () => {
    await marcarNaoEnviar(db, registro('Ana', { ate: fimDoDia('2027-01-10') }), { semAvisar: true });
    await marcarNaoEnviar(db, registro('Ana', { ate: fimDoDia('2027-01-05') }), { semAvisar: true });
    expect((await listarNaoEnviarTodos(db))[0].ate).toBe(fimDoDia('2027-01-10'));
    await marcarNaoEnviar(db, registro('Ana', { ate: fimDoDia('2027-03-10') }), { semAvisar: true });
    expect((await listarNaoEnviarTodos(db))[0].ate).toBe(fimDoDia('2027-03-10'));
    await marcarNaoEnviar(db, registro('Ana', { motivo: 'pediu para sair (lido pela IA)', origem: 'ia' }), { semAvisar: true });
    expect(ehDefinitivo((await listarNaoEnviarTodos(db))[0])).toBe(true);
    await marcarNaoEnviar(db, registro('Ana', { ate: fimDoDia('2030-01-01') }), { semAvisar: true });
    expect(ehDefinitivo((await listarNaoEnviarTodos(db))[0])).toBe(true);
  });
});

describe('edição de prazo e observação', () => {
  it('definitivo → prazo AFROUXA (a tela pede confirmação); prazo → definitivo e prazo → outro prazo não', () => {
    const def = registro('Ana', { crm: true, obs: 'antiga' });
    const a = editarNaoEnviar(def, { prazo: { tipo: 'dias', dias: 30 }, obs: 'nova' }, AGORA);
    expect(a.afrouxa).toBe(true);
    expect(a.novo).toMatchObject({ prazoDias: 30, obs: 'nova' });
    expect(a.novo.crm).toBeUndefined(); // a pausa nunca é "confirmada no CRM"
    const p = registro('Bia', { ate: fimDoDia('2027-01-10'), prazoDias: 30, crm: undefined });
    const b = editarNaoEnviar(p, ESCOLHA_DEFINITIVA, AGORA);
    expect(b.afrouxa).toBe(false);
    expect(ehDefinitivo(b.novo)).toBe(true);
    expect(b.novo.prazoDias).toBeUndefined();
    expect(editarNaoEnviar(p, { prazo: { tipo: 'dias', dias: 90 } }, AGORA).afrouxa).toBe(false);
    expect(editarNaoEnviar(def, { prazo: { tipo: 'definitivo' }, obs: 'só a observação' }, AGORA)).toMatchObject({ afrouxa: false, novo: { obs: 'só a observação', crm: true } });
  });

  it('salvar uma pausa no banco substitui o definitivo local (só a edição explícita afrouxa)', async () => {
    await marcarNaoEnviar(db, registro('Ana'), { semAvisar: true });
    await salvarNaoEnviar(db, editarNaoEnviar(registro('Ana'), { prazo: { tipo: 'dias', dias: 30 } }, AGORA).novo);
    expect((await listarNaoEnviarTodos(db))[0].prazoDias).toBe(30);
  });
});

describe('backup ida e volta (compatível com backup antigo)', () => {
  it('prazo, observação e quem marcou atravessam o backup; sem os campos continua válido e definitivo', async () => {
    await marcarNaoEnviar(db, registro('Ana', { ate: fimDoDia('2027-01-10'), prazoDias: 30, obs: 'volta em janeiro', por: 'Marina' }), { semAvisar: true });
    await marcarNaoEnviar(db, registro('Bia'), { semAvisar: true });
    const texto = JSON.stringify(await exportarTudo(db, AGORA, '0.7.68'));
    const lido = lerBackup(texto);
    expect(lido.ok).toBe(true);
    if (!lido.ok) return;
    const destino = await abrirBanco(`prazo-destino-${(n += 1)}`);
    await importarTudo(destino, lido.backup, 'mesclar');
    const todos = new Map((await listarNaoEnviarTodos(destino)).map((x) => [x.nome, x]));
    expect(todos.get('Ana')).toMatchObject({ ate: fimDoDia('2027-01-10'), prazoDias: 30, obs: 'volta em janeiro', por: 'Marina' });
    expect(ehDefinitivo(todos.get('Bia')!)).toBe(true);
    expect(lerBackup(JSON.stringify({ ...JSON.parse(texto), lojas: { ...JSON.parse(texto).lojas, naoEnviar: [{ chave: 'x', nome: 'X', desde: '2026-11-01T00:00:00.000Z', motivo: 'm' }] } })).ok).toBe(true);
  });

  it('restaurar um backup nunca afrouxa: o definitivo local vence a pausa do arquivo e a pausa mais longa vence a mais curta', async () => {
    const origem = await abrirBanco(`prazo-origem-${(n += 1)}`);
    await marcarNaoEnviar(origem, registro('Ana', { ate: fimDoDia('2027-01-10'), prazoDias: 30 }), { semAvisar: true });
    await marcarNaoEnviar(origem, registro('Bia', { ate: fimDoDia('2027-01-10') }), { semAvisar: true });
    const lido = lerBackup(JSON.stringify(await exportarTudo(origem, AGORA, '0.7.68')));
    if (!lido.ok) throw new Error('backup inválido');
    await marcarNaoEnviar(db, registro('Ana'), { semAvisar: true }); // definitivo local
    await marcarNaoEnviar(db, registro('Bia', { ate: fimDoDia('2027-06-01') }), { semAvisar: true });
    await importarTudo(db, lido.backup, 'substituir');
    const m = new Map((await listarNaoEnviarTodos(db)).map((x) => [x.nome, x]));
    expect(ehDefinitivo(m.get('Ana')!)).toBe(true);
    expect(m.get('Bia')?.ate).toBe(fimDoDia('2027-06-01'));
  });
});

describe('equipe (CRM): a pausa é local; o definitivo da equipe prevalece', () => {
  const agoraMs = AGORA.getTime();
  let crm: ReturnType<typeof criarCrmFalso>;
  let d: DependenciasEquipe;
  beforeEach(async () => {
    zerarEstadoDaEquipe();
    crm = criarCrmFalso([], () => agoraMs);
    const servico = new ServicoCrm(criarArmazemMemoria(), crm.transporte, () => agoraMs);
    await servico.definirUrl(BASE);
    await servico.entrar(EMAIL, SENHA);
    d = { db, repo: servico, telefoneDe: () => null, agora: () => AGORA };
  });

  it('a pausa NUNCA sobe ao CRM, não vira "pendente" e some só da lista local quando vence (sem ser apagada pela sincronização)', async () => {
    await marcarNaoEnviar(db, registro('Ana', { ate: fimDoDia('2027-01-10'), prazoDias: 30 }), { semAvisar: true });
    const r = await sincronizarOptOuts(d, { forcar: true });
    expect(r).toMatchObject({ ok: true, enviados: 0 });
    expect(crm.equipe.optOuts).toHaveLength(0);
    expect((await listarNaoEnviarTodos(db))[0].ate).toBeDefined();
    expect((await listarNaoEnviarTodos(db))[0].crm).toBeUndefined();
  });

  it('definitivo da equipe (marcado por outro atendente) substitui a pausa local e passa a bloquear', async () => {
    await marcarNaoEnviar(db, registro('Ana', { ate: fimDoDia('2027-01-10'), prazoDias: 30 }), { semAvisar: true });
    // Outro computador sobe o definitivo da Ana ao CRM.
    const outro = await abrirBanco(`prazo-outro-${(n += 1)}`);
    await marcarNaoEnviar(outro, registro('Ana'), { semAvisar: true });
    await sincronizarOptOuts({ ...d, db: outro }, { forcar: true });
    expect(crm.equipe.optOuts).toHaveLength(1);
    const r = await sincronizarOptOuts(d, { forcar: true });
    expect(r).toMatchObject({ ok: true, novos: 1 });
    const ana = (await listarNaoEnviarTodos(db))[0];
    expect(ehDefinitivo(ana)).toBe(true);
    expect(ana.crm).toBe(true);
    expect(decisao('Ana', await listarNaoEnviar(db, new Date('2030-01-01T00:00:00Z')), new Date('2030-01-01T00:00:00Z')).situacao).toBe('excluido');
  });

  it('tirar uma pausa da lista não consulta nem altera o CRM', async () => {
    await marcarNaoEnviar(db, registro('Ana', { ate: fimDoDia('2027-01-10') }), { semAvisar: true });
    crm.requisicoes.length = 0;
    const r = await desmarcarNaEquipe(d, chaveContato('Ana'));
    expect(r.ok).toBe(true);
    expect(crm.requisicoes).toHaveLength(0);
    expect(await listarNaoEnviarTodos(db)).toHaveLength(0);
  });
});
