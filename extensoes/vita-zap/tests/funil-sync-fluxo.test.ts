// 0.7.72: o funil sincronizado de ponta a ponta no NÚCLEO (sem tela): contatos no chrome.storage falso, ServicoCrm real e CRM FALSO que segue o contrato do
// router zapFunil (identidade telefone + hash do nome, um responsável por contato, atendente só vê o que é dele). Dados fictícios.
// Cobre: mover online; offline -> pendente -> reenvio em lote; recusa reverte e mostra o motivo; primeira sincronização com mescla; saiu do funil;
// transferir (sucesso, FORBIDDEN, destino inválido); histórico; atendentes em cache; limite de 1 listagem por 10 min; troca de usuário; backup.

import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { abrirBanco, exportarTudo, importarTudo, lerEstadoFunil, salvarEstadoFunil, type Banco } from '../src/shared/banco';
import { lerBackup } from '../src/shared/exportar';
import type { Contato, DadosCrm, Fase } from '../src/shared/crm-tipos';
import { hashDoNome } from '../src/shared/equipe';
import { filtrarPorResponsavel, montarFunil, refDoCartao, repositorioFunilComCrm, repositorioFunilLocal, cartoesDe, atendentesDosCartoes } from '../src/shared/funil';
import { ESTADO_FUNIL_VAZIO, VALIDADE_ATENDENTES_MS, VALIDADE_LISTAGEM_MS } from '../src/shared/funil-remoto';
import { subirPendentes, historicoDoContato, listarAtendentes, moverContatoRemoto, repoDoFunil, sincronizarFunil, transferirContato, type DepsFunil, type ResultadoEnvio } from '../src/shared/funil-sync';
import { criarRepositorioCRM } from '../src/shared/repositorio-crm';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import { ServicoCrm } from '../src/shared/servico-crm';
import { instalarChromeFalso, type ChromeFalso } from './ajuda/chrome-falso';
import { BASE, criarCrmFalso, EMAIL, SENHA, type CrmFalso } from './ajuda/crm-falso';
import { contato, contatosGravados, gravadoPorNome, porId } from './ajuda/fabrica';

const T0 = Date.parse('2026-12-02T15:00:00.000Z');
const MIN = 60_000;
const EU = { userId: 7, nome: 'Ana', meu: true };

let chrome: ChromeFalso;
let crm: CrmFalso;
let repo: ReturnType<typeof criarRepositorioCRM>;
let servico: ServicoCrm;
let db: Banco;
let agora = T0;
let n = 0;

async function preparar(contatos: Contato[] = [], opcoes: { papel?: string; entrar?: boolean } = {}): Promise<void> {
  agora = T0;
  (globalThis as unknown as { indexedDB: IDBFactory }).indexedDB = new IDBFactory();
  db = await abrirBanco(`funil-sync-${(n += 1)}`);
  chrome = instalarChromeFalso({ 'vz.contatos': porId(...contatos) });
  crm = criarCrmFalso([], () => agora);
  crm.papel = opcoes.papel ?? 'user';
  const local = new RepositorioLocal(() => agora);
  servico = new ServicoCrm(local, crm.transporte, () => agora);
  repo = criarRepositorioCRM(local, servico, () => agora);
  await servico.definirUrl(BASE);
  if (opcoes.entrar !== false) expect((await servico.entrar(EMAIL, SENHA)).ok).toBe(true);
  crm.requisicoes.length = 0;
}

const dep = (): DepsFunil => ({ repo: repoDoFunil(repo) as NonNullable<ReturnType<typeof repoDoFunil>>, agora: () => agora });
const dadosLocais = (): Promise<DadosCrm> => repo.carregar(['contatos']);
const salvos = () => crm.chamadas('zapFunil.salvar');
const listagens = () => crm.chamadas('zapFunil.listar');
const itensDoSalvar = (i: number) => (salvos()[i].entrada as { itens: Array<{ nomeHash: string; fase: Fase | null }> }).itens;
const linhaDoServidor = (nome: string) => crm.funil.linhas.find((l) => l.nomeHash === hashDoNome(nome));
const noServidor = (nome: string, fase: Fase | null, responsavelUserId: number | null) =>
  crm.funil.linhas.push({ telefone: null, nomeHash: hashDoNome(nome), nome, fase, faseDesde: new Date(T0 - 5 * 86_400_000), atualizadoEm: new Date(T0 - 86_400_000), responsavelUserId });

function funilSincronizado() {
  const envios: Array<Promise<ResultadoEnvio>> = [];
  const funil = repositorioFunilComCrm<ResultadoEnvio>(repositorioFunilLocal(repo), () => subirPendentes(dep()), (p) => envios.push(p));
  return { funil, esperar: async () => Promise.all(envios.splice(0)) };
}

const conhecido = (nome: string, fase: Fase, extra: Partial<Contato> = {}) => contato(nome, { fase, faseDesde: '2026-11-20T10:00:00.000Z', responsavel: EU, ...extra });

describe('mover e tirar de etapa', () => {
  it('online: grava local NA HORA e envia o salvar; o CRM guarda, o contato fica confirmado e sem pendência', async () => {
    const ana = conhecido('Ana', 'novo');
    await preparar([ana]);
    noServidor('Ana', 'novo', 7);
    const { funil, esperar } = funilSincronizado();

    const m = await funil.mover(refDoCartao({ id: ana.id, nome: 'Ana' }), 'negociando');
    expect(m).not.toBeNull();
    expect(gravadoPorNome(chrome, 'Ana')?.fase).toBe('negociando'); // local já mudou
    expect(gravadoPorNome(chrome, 'Ana')?.pendenteFunil).toBeDefined(); // e está marcado como pendente até o CRM confirmar
    const [r] = await esperar();
    expect(r).toMatchObject({ ok: true, enviados: 1, recusados: [] });
    expect(salvos()).toHaveLength(1);
    expect(itensDoSalvar(0)).toEqual([expect.objectContaining({ nomeHash: hashDoNome('Ana'), fase: 'negociando' })]);
    expect(linhaDoServidor('Ana')?.fase).toBe('negociando');
    expect(gravadoPorNome(chrome, 'Ana')?.pendenteFunil).toBeUndefined();
    expect(gravadoPorNome(chrome, 'Ana')?.responsavel).toEqual(EU);
  });

  it('tirar do funil envia fase nula; o contato fica livre (sem responsável) e sem fase', async () => {
    const ana = conhecido('Ana', 'novo');
    await preparar([ana]);
    noServidor('Ana', 'novo', 7);
    const { funil, esperar } = funilSincronizado();
    await funil.tirar(refDoCartao({ id: ana.id, nome: 'Ana' }));
    await esperar();
    expect(itensDoSalvar(0)[0].fase).toBeNull();
    expect(linhaDoServidor('Ana')?.fase).toBeNull();
    const c = gravadoPorNome(chrome, 'Ana');
    expect(c?.fase).toBeUndefined();
    expect(c?.responsavel).toBeUndefined();
    expect(c?.pendenteFunil).toBeUndefined();
  });

  it('desfazer volta a etapa e a data de entrada e também avisa o CRM', async () => {
    const ana = conhecido('Ana', 'novo');
    await preparar([ana]);
    noServidor('Ana', 'novo', 7);
    const { funil, esperar } = funilSincronizado();
    const m = await funil.mover(refDoCartao({ id: ana.id, nome: 'Ana' }), 'fechado');
    await esperar();
    await funil.desfazer(m!);
    await esperar();
    expect(gravadoPorNome(chrome, 'Ana')).toMatchObject({ fase: 'novo', faseDesde: '2026-11-20T10:00:00.000Z' });
    expect(linhaDoServidor('Ana')?.fase).toBe('novo');
    expect(salvos()).toHaveLength(2);
  });

  it('offline: a marcação local fica, vira "pendente de envio" e sobe de uma vez (em lote) na próxima ação do usuário', async () => {
    const a = conhecido('Ana', 'novo');
    const b = conhecido('Bia', 'novo');
    const c = conhecido('Caio', 'novo');
    await preparar([a, b, c]);
    for (const nome of ['Ana', 'Bia', 'Caio']) noServidor(nome, 'novo', 7);
    crm.semRede = true;
    const { funil, esperar } = funilSincronizado();
    for (const x of [a, b, c]) await funil.mover(refDoCartao({ id: x.id, nome: x.nome }), 'orcamento');
    const resultados = await esperar();
    expect(resultados.every((r) => !r.ok)).toBe(true);
    expect(resultados[0].motivo).toMatch(/Sem conexão com o CRM/);
    expect((await dadosLocais()).contatos[a.id]).toMatchObject({ fase: 'orcamento' });
    expect(contatosGravados(chrome).filter((x) => x.pendenteFunil)).toHaveLength(3);

    crm.semRede = false;
    crm.requisicoes.length = 0;
    const r = await subirPendentes(dep());
    expect(r).toMatchObject({ ok: true, enviados: 3 });
    expect(salvos()).toHaveLength(1); // UM lote com os três
    expect(itensDoSalvar(0)).toHaveLength(3);
    expect(contatosGravados(chrome).some((x) => x.pendenteFunil)).toBe(false);
    expect(crm.funil.linhas.every((l) => l.fase === 'orcamento')).toBe(true);
  });

  it('contato que o CRM ainda não conhece (primeira marcação) também fica pendente offline e sobe depois, sem perder nada', async () => {
    const ana = contato('Ana');
    await preparar([ana]);
    crm.semRede = true;
    const { funil, esperar } = funilSincronizado();
    await funil.mover(refDoCartao({ id: ana.id, nome: 'Ana' }), 'negociando');
    expect((await esperar())[0].ok).toBe(false);
    expect(gravadoPorNome(chrome, 'Ana')?.fase).toBe('negociando');
    crm.semRede = false;
    expect(await subirPendentes(dep())).toMatchObject({ ok: true, enviados: 1 });
    expect(linhaDoServidor('Ana')).toMatchObject({ fase: 'negociando', responsavelUserId: 7 });
    expect(gravadoPorNome(chrome, 'Ana')?.responsavel).toEqual(EU);
  });

  it('servidor antigo (sem zapFunil): mensagem clara em português e a marcação local continua pendente', async () => {
    const ana = contato('Ana', { fase: 'novo' });
    await preparar([ana]);
    crm.funil.semProcedure = true;
    const r = await subirPendentes(dep());
    expect(r.ok).toBe(false);
    expect(r.motivo).toMatch(/ainda não tem o funil da equipe/);
    expect(gravadoPorNome(chrome, 'Ana')?.fase).toBe('novo');
  });

  it('sem login: não chama o CRM e nada se perde', async () => {
    const ana = contato('Ana', { fase: 'novo' });
    await preparar([ana], { entrar: false });
    const r = await subirPendentes(dep());
    expect(r).toMatchObject({ ok: false, tipo: 'sem-login' });
    expect(crm.requisicoes).toHaveLength(0);
    expect(gravadoPorNome(chrome, 'Ana')?.fase).toBe('novo');
  });
});

describe('o CRM recusa', () => {
  it('"já é acompanhado por Bruno": reverte a marcação local, guarda o motivo e passa a mostrar o outro responsável', async () => {
    const ana = contato('Ana');
    await preparar([ana]);
    noServidor('Ana', 'negociando', 8);
    const { funil, esperar } = funilSincronizado();
    await funil.mover(refDoCartao({ id: ana.id, nome: 'Ana' }), 'fechado');
    expect(gravadoPorNome(chrome, 'Ana')?.fase).toBe('fechado');
    const [r] = await esperar();
    expect(r.recusados).toEqual([{ contatoId: ana.id, nome: 'Ana', motivo: 'Já é acompanhado por Bruno.' }]);
    expect(r.precisaListar).toBe(false);
    const c = gravadoPorNome(chrome, 'Ana');
    expect(c?.fase).toBeUndefined();
    expect(c?.recusaFunil?.motivo).toBe('Já é acompanhado por Bruno.');
    expect(c?.responsavel).toEqual({ userId: 8, nome: 'Bruno', meu: false });
    expect(linhaDoServidor('Ana')).toMatchObject({ fase: 'negociando', responsavelUserId: 8 }); // o servidor não foi sobrescrito
  });

  it('recusa de contato que já tinha etapa: volta para a etapa e a data de antes', async () => {
    const ana = conhecido('Ana', 'novo');
    await preparar([ana]);
    noServidor('Ana', 'negociando', 8); // outro atendente assumiu sem a extensão saber
    const { funil, esperar } = funilSincronizado();
    await funil.mover(refDoCartao({ id: ana.id, nome: 'Ana' }), 'perdido');
    await esperar();
    expect(gravadoPorNome(chrome, 'Ana')).toMatchObject({ fase: 'novo', faseDesde: '2026-11-20T10:00:00.000Z' });
    expect(gravadoPorNome(chrome, 'Ana')?.pendenteFunil).toBeUndefined();
  });

  it('corrida ("atualize a lista"): reverte e avisa que vale recarregar a lista', async () => {
    const ana = contato('Ana');
    await preparar([ana]);
    crm.funil.corridaNoProximoSalvar = 'este contato acabou de ser marcado por outra pessoa; atualize a lista';
    const { funil, esperar } = funilSincronizado();
    await funil.mover(refDoCartao({ id: ana.id, nome: 'Ana' }), 'novo');
    const [r] = await esperar();
    expect(r.precisaListar).toBe(true);
    expect(r.recusados[0].motivo).toBe('Este contato acabou de ser marcado por outra pessoa; atualize a lista.');
    expect(gravadoPorNome(chrome, 'Ana')?.fase).toBeUndefined();
  });
});

describe('primeira sincronização e mescla', () => {
  it('envia as fases que só existiam aqui, recebe os recusados, lista e mescla: servidor vence; contato novo vira cartão; resumo em texto', async () => {
    const a = contato('Ana', { fase: 'novo', faseDesde: '2026-11-01T00:00:00.000Z' });
    const b = contato('Bia', { fase: 'negociando' }); // o servidor diz que é do Bruno
    const c = contato('Caio', { fase: 'orcamento' });
    await preparar([a, b, c]);
    noServidor('Bia', 'fechado', 8);
    noServidor('Remota LTDA', 'fechado', 7); // minha, mas só o CRM conhece
    noServidor('Mercado do Bruno', 'novo', 8); // de outro: o atendente nunca vê
    const r = await sincronizarFunil({ ...dep(), db }, { motivo: 'abrir' });
    expect(r.tipo).toBe('ok');
    if (r.tipo !== 'ok') return;
    expect(r.consultou).toBe(true);
    expect(r.resumo).toEqual({ enviados: 2, recusados: 1, vieram: 1 });
    expect(r.texto).toBe('2 enviados ao CRM, 1 já era de outro atendente, 1 veio do CRM');
    expect(r.recusados.map((x) => x.nome)).toEqual(['Bia']);

    expect(salvos()).toHaveLength(1);
    expect(listagens()).toHaveLength(1);
    expect(crm.requisicoes.map((q) => q.url.pathname.replace('/api/trpc/', '')).filter((p) => p.startsWith('zapFunil'))).toEqual(['zapFunil.salvar', 'zapFunil.listar']);

    const locais = await dadosLocais();
    const porNome = (nome: string) => Object.values(locais.contatos).find((x) => x.nome === nome);
    expect(porNome('Ana')).toMatchObject({ fase: 'novo', responsavel: EU });
    expect(porNome('Caio')).toMatchObject({ fase: 'orcamento', responsavel: EU });
    expect(porNome('Bia')?.fase).toBeUndefined(); // revertida: é do Bruno
    expect(porNome('Remota LTDA')).toMatchObject({ fase: 'fechado', responsavel: EU, faseDesde: '2026-11-27T15:00:00.000Z' });
    expect(porNome('Mercado do Bruno')).toBeUndefined();

    const estado = await lerEstadoFunil(db);
    expect(estado).toMatchObject({ usuarioId: 7, sincronizadoEm: new Date(agora).toISOString(), listouEm: new Date(agora).toISOString(), ultimoErro: null });
    expect(estado.ultimoResumo?.texto).toBe(r.texto);
  });

  it('o servidor vence em fase e data de entrada (a data local velha não prevalece)', async () => {
    const a = conhecido('Ana', 'novo');
    await preparar([a]);
    crm.funil.linhas.push({ telefone: null, nomeHash: hashDoNome('Ana'), nome: 'Ana', fase: 'fechado', faseDesde: new Date('2026-12-01T09:00:00.000Z'), atualizadoEm: new Date(T0), responsavelUserId: 7 });
    await sincronizarFunil({ ...dep(), db }, { motivo: 'botao' });
    expect(gravadoPorNome(chrome, 'Ana')).toMatchObject({ fase: 'fechado', faseDesde: '2026-12-01T09:00:00.000Z' });
  });

  it('casa pelo telefone quando os dois têm e pelo hash do nome quando um não tem; o mesmo nome com outro telefone NÃO é o mesmo contato', async () => {
    const comTel = contato('Padaria Sol', { telefone: '558433330000' });
    const semTel = contato('Mercado Mar');
    const outra = contato('Padaria Sol', { id: 'id-outra', telefone: '558499990000' });
    await preparar([comTel, semTel, outra]);
    crm.funil.linhas.push({ telefone: '558433330000', nomeHash: hashDoNome('Padaria Sol'), nome: 'Padaria Sol', fase: 'negociando', faseDesde: new Date(T0), atualizadoEm: new Date(T0), responsavelUserId: 7 });
    noServidor('Mercado Mar', 'novo', 7);
    await sincronizarFunil({ ...dep(), db }, { motivo: 'botao' });
    const locais = Object.values((await dadosLocais()).contatos);
    expect(locais.find((x) => x.id === comTel.id)?.fase).toBe('negociando');
    expect(locais.find((x) => x.id === semTel.id)?.fase).toBe('novo');
    expect(locais.find((x) => x.id === 'id-outra')?.fase).toBeUndefined();
    expect(locais).toHaveLength(3); // ninguém foi duplicado
  });

  it('saiu do funil no servidor (fase nula): a extensão remove a fase na próxima conferência', async () => {
    const a = conhecido('Ana', 'novo');
    const b = conhecido('Bia', 'novo');
    await preparar([a, b]);
    noServidor('Ana', 'novo', 7);
    noServidor('Bia', null, 7); // o gestor tirou do funil
    await sincronizarFunil({ ...dep(), db }, { motivo: 'botao' });
    expect(gravadoPorNome(chrome, 'Ana')?.fase).toBe('novo');
    expect(gravadoPorNome(chrome, 'Bia')?.fase).toBeUndefined();
    expect(gravadoPorNome(chrome, 'Bia')?.responsavel).toBeUndefined();
  });

  it('o que o usuário mudou e ainda não subiu não é sobrescrito pelo servidor; lista cortada não apaga ninguém', async () => {
    const a = conhecido('Ana', 'novo');
    const b = conhecido('Bia', 'novo');
    await preparar([a, b]);
    noServidor('Ana', 'novo', 7);
    crm.funil.truncado = true;
    await sincronizarFunil({ ...dep(), db }, { motivo: 'botao' });
    expect(gravadoPorNome(chrome, 'Bia')?.fase).toBe('novo'); // lista cortada: ausência não prova nada
    crm.funil.truncado = false;
    crm.semRede = true;
    const { funil, esperar } = funilSincronizado();
    await funil.mover(refDoCartao({ id: a.id, nome: 'Ana' }), 'perdido');
    await esperar();
    crm.semRede = false;
    // a ação do usuário reenvia o pendente ANTES de listar, então o servidor passa a concordar
    const r = await sincronizarFunil({ ...dep(), db }, { motivo: 'abrir' });
    expect(r.tipo).toBe('ok');
    expect(gravadoPorNome(chrome, 'Ana')?.fase).toBe('perdido');
    expect(linhaDoServidor('Ana')?.fase).toBe('perdido');
  });

  it('sem login: nada vai ao CRM, o quadro local segue', async () => {
    await preparar([contato('Ana', { fase: 'novo' })], { entrar: false });
    expect(await sincronizarFunil({ ...dep(), db }, { motivo: 'abrir' })).toEqual({ tipo: 'sem-login' });
    expect(crm.requisicoes).toHaveLength(0);
  });

  it('CRM fora do ar ao abrir: relata indisponível, guarda o erro e mantém as pendências', async () => {
    await preparar([contato('Ana', { fase: 'novo' })]);
    crm.semRede = true;
    const r = await sincronizarFunil({ ...dep(), db }, { motivo: 'abrir' });
    expect(r).toMatchObject({ tipo: 'indisponivel' });
    expect((await lerEstadoFunil(db)).ultimoErro?.motivo).toMatch(/Sem conexão/);
    expect((await lerEstadoFunil(db)).pendentes).toEqual([expect.objectContaining({ nome: 'Ana', fase: 'novo' })]);
    expect(gravadoPorNome(chrome, 'Ana')?.fase).toBe('novo');
  });

  it('outro usuário entrou neste computador: o que o CRM sabia do anterior é esquecido e as fases locais sobem como novas', async () => {
    const a = conhecido('Ana', 'novo', { responsavel: { userId: 99, nome: 'Antigo', meu: true } });
    await preparar([a]);
    await salvarEstadoFunil(db, { ...ESTADO_FUNIL_VAZIO, usuarioId: 99, sincronizadoEm: new Date(T0).toISOString() });
    await sincronizarFunil({ ...dep(), db }, { motivo: 'botao' });
    expect(gravadoPorNome(chrome, 'Ana')?.responsavel).toEqual(EU);
    expect(linhaDoServidor('Ana')).toMatchObject({ fase: 'novo', responsavelUserId: 7 });
    expect((await lerEstadoFunil(db)).usuarioId).toBe(7);
  });
});

describe('consumo: só por ação do usuário, no máximo 1 listagem a cada 10 minutos ao abrir', () => {
  it('abrir de novo dentro de 10 min NÃO lista; passados 10 min lista; "Atualizar do CRM" sempre lista; sem pendência não há chamada nenhuma', async () => {
    await preparar([contato('Ana', { fase: 'novo' })]);
    await sincronizarFunil({ ...dep(), db }, { motivo: 'abrir' });
    expect(listagens()).toHaveLength(1);
    crm.requisicoes.length = 0;

    agora += 5 * MIN;
    const r2 = await sincronizarFunil({ ...dep(), db }, { motivo: 'abrir' });
    expect(r2).toMatchObject({ tipo: 'ok', consultou: false });
    expect(crm.requisicoes).toHaveLength(0); // nem salvar nem listar

    agora += VALIDADE_LISTAGEM_MS;
    await sincronizarFunil({ ...dep(), db }, { motivo: 'abrir' });
    expect(listagens()).toHaveLength(1);

    await sincronizarFunil({ ...dep(), db }, { motivo: 'botao' });
    expect(listagens()).toHaveLength(2);
  });

  it('nenhuma chamada ao CRM acontece sozinha: sem ação do usuário o número de requisições não muda com o passar do tempo', async () => {
    await preparar([contato('Ana', { fase: 'novo' })]);
    await sincronizarFunil({ ...dep(), db }, { motivo: 'abrir' });
    const antes = crm.requisicoes.length;
    agora += 3 * 60 * MIN;
    await new Promise((r) => setTimeout(r, 30));
    expect(crm.requisicoes.length).toBe(antes);
  });

  it('os atendentes (seletor da transferência) ficam em cache por 1 hora', async () => {
    await preparar();
    const a = await listarAtendentes(dep());
    expect(a).toMatchObject({ ok: true });
    expect(a.ok && a.itens.map((x) => x.nome)).toEqual(['Ana', 'Bruno', 'Carla Gerente']); // a inativa não aparece
    await listarAtendentes(dep());
    expect(crm.chamadas('zapFunil.atendentes')).toHaveLength(1);
    agora += VALIDADE_ATENDENTES_MS + MIN;
    await listarAtendentes(dep());
    expect(crm.chamadas('zapFunil.atendentes')).toHaveLength(2);
  });
});

describe('transferir', () => {
  const bruno = { id: 8, nome: 'Bruno' };

  it('sucesso: o CRM troca o responsável; para o atendente o contato SAI do quadro (fica com o novo responsável) e a ação vai ao histórico', async () => {
    const ana = conhecido('Ana', 'negociando');
    await preparar([ana]);
    noServidor('Ana', 'negociando', 7);
    const r = await transferirContato(dep(), { contatoId: ana.id, nome: 'Ana' }, bruno, 'cliente é da região dele', false);
    expect(r).toMatchObject({ ok: true, saiuDoQuadro: true });
    expect(r.ok && r.mensagem).toBe('Ana agora é acompanhado por Bruno. Ele saiu do seu quadro e ficou com o novo responsável.');
    expect(linhaDoServidor('Ana')?.responsavelUserId).toBe(8);
    const c = gravadoPorNome(chrome, 'Ana');
    expect(c?.fase).toBeUndefined();
    expect(c?.responsavel).toEqual({ userId: 8, nome: 'Bruno', meu: false });
    const h = await historicoDoContato(dep(), { nome: 'Ana' });
    expect(h).toEqual({ ok: true, itens: [] }); // o atendente já não vê o histórico: o contato não é mais dele
    expect(crm.funil.historico.at(-1)).toMatchObject({ tipo: 'transferencia', obs: 'cliente é da região dele', paraUserId: 8 });
  });

  it('gestor: transfere e continua vendo o contato (a fase fica; o responsável passa a ser o outro)', async () => {
    const ana = conhecido('Ana', 'negociando', { responsavel: { userId: 8, nome: 'Bruno', meu: false } });
    await preparar([ana], { papel: 'manager' });
    noServidor('Ana', 'negociando', 8);
    const r = await transferirContato(dep(), { contatoId: ana.id, nome: 'Ana' }, { id: 7, nome: 'Ana (eu)' }, '', true);
    expect(r).toMatchObject({ ok: true, saiuDoQuadro: false });
    expect(gravadoPorNome(chrome, 'Ana')).toMatchObject({ fase: 'negociando', responsavel: { userId: 7, meu: true } });
  });

  it('antes de transferir, a etapa que o CRM ainda não conhece é enviada', async () => {
    const ana = contato('Ana', { fase: 'novo' });
    await preparar([ana]);
    const r = await transferirContato(dep(), { contatoId: ana.id, nome: 'Ana' }, bruno, '', false);
    expect(r.ok).toBe(true);
    expect(crm.requisicoes.map((q) => q.url.pathname.replace('/api/trpc/', '')).filter((p) => p.startsWith('zapFunil'))).toEqual(['zapFunil.salvar', 'zapFunil.transferir']);
    expect(linhaDoServidor('Ana')?.responsavelUserId).toBe(8);
  });

  it('FORBIDDEN: quem não é o responsável nem gestor recebe a frase do servidor em português e nada muda', async () => {
    const ana = conhecido('Ana', 'negociando'); // a extensão acha que é dela, mas o servidor já passou para o Bruno
    await preparar([ana]);
    noServidor('Ana', 'negociando', 8);
    const r = await transferirContato(dep(), { contatoId: ana.id, nome: 'Ana' }, { id: 9, nome: 'Carla Gerente' }, '', false);
    expect(r).toEqual({ ok: false, motivo: 'Só o responsável pelo contato ou um gestor pode transferi-lo.' });
    expect(gravadoPorNome(chrome, 'Ana')?.fase).toBe('negociando');
    expect(linhaDoServidor('Ana')?.responsavelUserId).toBe(8);
  });

  it('destino inválido (atendente inativo) e "já é dessa pessoa": mensagens do servidor em português', async () => {
    const ana = conhecido('Ana', 'negociando');
    await preparar([ana]);
    noServidor('Ana', 'negociando', 7);
    expect(await transferirContato(dep(), { contatoId: ana.id, nome: 'Ana' }, { id: 10, nome: 'Dani Inativa' }, '', false)).toEqual({ ok: false, motivo: 'Destino inválido: escolha um atendente ativo.' });
    expect(await transferirContato(dep(), { contatoId: ana.id, nome: 'Ana' }, { id: 7, nome: 'Ana' }, '', false)).toEqual({ ok: false, motivo: 'Este contato já é acompanhado por essa pessoa.' });
    expect(linhaDoServidor('Ana')?.responsavelUserId).toBe(7);
  });

  it('contato que o CRM não conhece como do funil: NOT_FOUND com a frase do servidor', async () => {
    await preparar([]);
    const r = await transferirContato(dep(), { nome: 'Fantasma', ref: { telefone: null, nomeHash: hashDoNome('Fantasma') } }, bruno, '', false);
    expect(r).toEqual({ ok: false, motivo: 'Contato não encontrado no funil.' });
  });

  it('a observação é cortada em 200 caracteres no fio', async () => {
    const ana = conhecido('Ana', 'negociando');
    await preparar([ana]);
    noServidor('Ana', 'negociando', 7);
    await transferirContato(dep(), { contatoId: ana.id, nome: 'Ana' }, bruno, 'x'.repeat(300), false);
    expect(((crm.chamadas('zapFunil.transferir')[0].entrada as { obs: string }).obs)).toHaveLength(200);
  });
});

describe('histórico', () => {
  it('lista mudanças de etapa e transferências, do mais novo ao mais velho, com quem fez; só vai ao CRM quando pedido', async () => {
    const ana = conhecido('Ana', 'novo');
    await preparar([ana], { papel: 'admin' });
    noServidor('Ana', 'novo', 7);
    const { funil, esperar } = funilSincronizado();
    await funil.mover(refDoCartao({ id: ana.id, nome: 'Ana' }), 'negociando');
    await esperar();
    agora += MIN;
    await transferirContato(dep(), { contatoId: ana.id, nome: 'Ana' }, { id: 8, nome: 'Bruno' }, 'férias', true);
    expect(crm.chamadas('zapFunil.historico')).toHaveLength(0);
    const h = await historicoDoContato(dep(), { nome: 'Ana' });
    expect(crm.chamadas('zapFunil.historico')).toHaveLength(1);
    expect(h.ok).toBe(true);
    if (!h.ok) return;
    expect(h.itens.map((e) => [e.tipo, e.fasePara, e.paraNome, e.obs, e.autorNome])).toEqual([
      ['transferencia', 'negociando', 'Bruno', 'férias', 'Ana'],
      ['fase', 'negociando', 'Ana', null, 'Ana'],
    ]);
    expect(h.itens[0].quando).toBeGreaterThan(h.itens[1].quando);
  });

  it('falha do CRM: motivo em português, sem lançar', async () => {
    await preparar([]);
    crm.semRede = true;
    const h = await historicoDoContato(dep(), { nome: 'Ana' });
    expect(h).toEqual({ ok: false, motivo: expect.stringMatching(/Sem conexão/) });
  });
});

describe('filtro Meus / Todos / por atendente', () => {
  it('Meus: o que é meu ou que só existe aqui; Todos: inclui os de outros atendentes (gestor); por atendente: só daquele', async () => {
    const meu = conhecido('Meu Cliente', 'novo');
    const soAqui = contato('So Aqui', { fase: 'novo' });
    const doBruno = conhecido('Do Bruno', 'novo', { responsavel: { userId: 8, nome: 'Bruno', meu: false } });
    const outros = [{ telefone: null, nomeHash: hashDoNome('Remoto Da Carla'), nome: 'Remoto Da Carla', fase: 'negociando' as const, faseDesde: null, responsavelUserId: 9, responsavelNome: 'Carla Gerente', meu: false }];
    const colunas = montarFunil({ dados: { ...(await (async () => ({ contatos: porId(meu, soAqui, doBruno), conversas: {}, etiquetas: [], lembretes: [], respostas: [], config: {} as DadosCrm['config'] }))()) }, naoEnviar: [], outros }, new Date(T0));
    const todos = cartoesDe(colunas);
    const nomes = (l: ReturnType<typeof cartoesDe>) => l.map((c) => c.nome).sort();
    expect(nomes(filtrarPorResponsavel(todos, 'meus', 7))).toEqual(['Meu Cliente', 'So Aqui']);
    expect(nomes(filtrarPorResponsavel(todos, 'todos', 7))).toEqual(['Do Bruno', 'Meu Cliente', 'Remoto Da Carla', 'So Aqui']);
    expect(nomes(filtrarPorResponsavel(todos, 'u:8', 7))).toEqual(['Do Bruno']);
    expect(nomes(filtrarPorResponsavel(todos, 'u:9', 7))).toEqual(['Remoto Da Carla']);
    expect(nomes(filtrarPorResponsavel(todos, 'u:7', 7))).toEqual(['Meu Cliente', 'So Aqui']);
    expect(atendentesDosCartoes(todos).map((a) => a.nome)).toEqual(['Ana', 'Bruno', 'Carla Gerente']);
    const remoto = todos.find((c) => c.origem === 'remoto');
    expect(remoto?.ref?.nomeHash).toBe(hashDoNome('Remoto Da Carla'));
  });

  it('gestor move um contato de outro atendente direto no CRM, sem criar contato local; a recusa vem em português', async () => {
    await preparar([], { papel: 'manager' });
    noServidor('Mercado do Bruno', 'novo', 8);
    const item = { telefone: null, nomeHash: hashDoNome('Mercado do Bruno'), nome: 'Mercado do Bruno', fase: 'novo' as const, faseDesde: null, responsavelUserId: 8, responsavelNome: 'Bruno', meu: false };
    const r = await moverContatoRemoto(dep(), item, 'fechado');
    expect(r.ok && r.item).toMatchObject({ fase: 'fechado', responsavelNome: 'Bruno', meu: false });
    expect(linhaDoServidor('Mercado do Bruno')).toMatchObject({ fase: 'fechado', responsavelUserId: 8 }); // o responsável continua o mesmo
    expect(contatosGravados(chrome)).toHaveLength(0);
    const tirar = await moverContatoRemoto(dep(), item, null);
    expect(tirar).toEqual({ ok: true, item: null });
  });

  it('o atendente (não gestor) não consegue mexer em contato de outro: o CRM recusa com o nome', async () => {
    await preparar([]);
    noServidor('Mercado do Bruno', 'novo', 8);
    const item = { telefone: null, nomeHash: hashDoNome('Mercado do Bruno'), nome: 'Mercado do Bruno', fase: 'novo' as const, faseDesde: null, responsavelUserId: 8, responsavelNome: 'Bruno', meu: false };
    expect(await moverContatoRemoto(dep(), item, 'fechado')).toEqual({ ok: false, motivo: 'Já é acompanhado por Bruno.' });
  });
});

describe('backup: carimbo e pendências ida e volta', () => {
  it('o backup completo leva carimbo e pendências (nunca as listas do CRM); restaurar devolve; backup antigo sem o campo continua valendo', async () => {
    await preparar([conhecido('Ana', 'novo')]);
    const pend = { contatoId: 'c1', nome: 'Ana', telefone: '558499990000', fase: 'fechado' as const, faseDesde: '2026-12-01T10:00:00.000Z', desde: T0 };
    await salvarEstadoFunil(db, { ...ESTADO_FUNIL_VAZIO, usuarioId: 7, sincronizadoEm: '2026-12-02T14:00:00.000Z', listouEm: '2026-12-02T14:00:00.000Z', pendentes: [pend], outros: [{ telefone: null, nomeHash: 'a'.repeat(16), nome: 'Outro', fase: 'novo', faseDesde: null, responsavelUserId: 8, responsavelNome: 'Bruno', meu: false }] });
    const arquivo = JSON.stringify(await exportarTudo(db, new Date(T0), '0.7.72'));
    expect(JSON.parse(arquivo).lojas.funilSync).toEqual({ sincronizadoEm: '2026-12-02T14:00:00.000Z', listouEm: '2026-12-02T14:00:00.000Z', pendentes: [pend] });
    expect(arquivo).not.toContain('Bruno'); // a lista de outros atendentes é cache do CRM: não vai no backup

    const lido = lerBackup(arquivo);
    expect(lido.ok && lido.backup.funilSync).toMatchObject({ sincronizadoEm: '2026-12-02T14:00:00.000Z', pendentes: [pend] });

    const outro = await abrirBanco(`funil-sync-restaura-${(n += 1)}`);
    if (!lido.ok) throw new Error('backup ilegível');
    await importarTudo(outro, lido.backup, 'substituir');
    const restaurado = await lerEstadoFunil(outro);
    expect(restaurado.sincronizadoEm).toBe('2026-12-02T14:00:00.000Z');
    expect(restaurado.pendentes).toEqual([pend]);
    expect(restaurado.listouEm).toBeNull(); // a próxima abertura da aba confere o CRM

    const antigo = JSON.parse(arquivo);
    delete antigo.lojas.funilSync;
    const semCampo = lerBackup(JSON.stringify(antigo));
    expect(semCampo.ok).toBe(true);
    const ainda = await abrirBanco(`funil-sync-antigo-${(n += 1)}`);
    await salvarEstadoFunil(ainda, { ...ESTADO_FUNIL_VAZIO, sincronizadoEm: '2026-12-01T00:00:00.000Z' });
    if (semCampo.ok) await importarTudo(ainda, semCampo.backup, 'mesclar');
    expect((await lerEstadoFunil(ainda)).sincronizadoEm).toBe('2026-12-01T00:00:00.000Z'); // backup antigo não toca nesse dado
  });

  it('o backup do CRM (JSON do CRM) leva a pendência e o responsável de cada contato', async () => {
    const c = conhecido('Ana', 'novo', { pendenteFunil: { fase: 'novo', antes: { fase: 'perdido' }, desde: T0 } });
    await preparar([c]);
    const json = await repo.exportarJson();
    await preparar([]);
    const r = await repo.importar(json, 'substituir');
    expect(r.ok).toBe(true);
    expect(gravadoPorNome(chrome, 'Ana')).toMatchObject({ responsavel: EU, pendenteFunil: { fase: 'novo', antes: { fase: 'perdido' } } });
  });
});
