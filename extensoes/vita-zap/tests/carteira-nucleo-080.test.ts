// 0.7.80: a Carteira do CRM de ponta a ponta no NÚCLEO (sem tela): contatos no chrome.storage falso, ServicoCrm real e CRM FALSO que espelha o contrato do
// router zapCarteira. Dados fictícios. Cobre: etiqueta de cliente (criar idempotente), envio só do que mudou, recusas, nova tentativa, pendência offline,
// puxar do CRM (admin mudou), "saiu da Carteira", fonte única da fase, 10 minutos, debounce de 3 s e troca de usuário.

import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashDoNome } from '../src/shared/equipe';
import type { Contato, Etiqueta } from '../src/shared/crm-tipos';
import { CHAVES_CRM } from '../src/shared/crm-remoto';
import { agendarEnvioCarteira, cancelarEnvioAgendado, contarPendentesDaCarteira, enviarCarteira, haEnvioAgendado, lerEstadoCarteira, puxarCarteira, repoDaCarteira, sincronizarCarteira, type DepsCarteira } from '../src/shared/carteira-sync';
import { repoDoFunil, subirPendentes } from '../src/shared/funil-sync';
import { criarRepositorioCRM } from '../src/shared/repositorio-crm';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import { ServicoCrm } from '../src/shared/servico-crm';
import { VALIDADE_PUXADA_MS } from '../src/shared/carteira-remoto';
import { instalarChromeFalso, type ChromeFalso } from './ajuda/chrome-falso';
import { adminEditar, type LinhaCarteira } from './ajuda/carteira-falsa';
import { BASE, criarCrmFalso, EMAIL, SENHA, type CrmFalso } from './ajuda/crm-falso';
import { contato, gravadoPorNome, porId } from './ajuda/fabrica';

const T0 = Date.parse('2026-12-03T15:00:00.000Z');
const MIN = 60_000;
const ETQ_QUENTE: Etiqueta = { id: 'e-quente', nome: 'Quente', cor: '#ef4444', crmId: 3 };
const ETQ_ATIVO: Etiqueta = { id: 'e-ativo', nome: 'Cliente Ativo', cor: '#16a34a', crmId: 1 };
const ETQ_INTERNA: Etiqueta = { id: 'e-interna', nome: 'Pessoal', cor: '#455a64' };

let chrome: ChromeFalso;
let crm: CrmFalso;
let repo: ReturnType<typeof criarRepositorioCRM>;
let servico: ServicoCrm;
let agora = T0;

async function preparar(contatos: Contato[] = [], opcoes: { entrar?: boolean; papel?: string; etiquetas?: Etiqueta[] } = {}): Promise<void> {
  agora = T0;
  chrome = instalarChromeFalso({ 'vz.contatos': porId(...contatos), 'vz.etiquetas': opcoes.etiquetas ?? [ETQ_QUENTE, ETQ_ATIVO, ETQ_INTERNA] });
  crm = criarCrmFalso([], () => agora);
  crm.papel = opcoes.papel ?? 'user';
  const local = new RepositorioLocal(() => agora);
  servico = new ServicoCrm(local, crm.transporte, () => agora);
  repo = criarRepositorioCRM(local, servico, () => agora);
  await servico.definirUrl(BASE);
  if (opcoes.entrar !== false) expect((await servico.entrar(EMAIL, SENHA)).ok).toBe(true);
  crm.requisicoes.length = 0;
}

const dep = (): DepsCarteira => ({ repo: repoDaCarteira(repo) as NonNullable<ReturnType<typeof repoDaCarteira>>, agora: () => agora });
const sincronizacoes = () => crm.chamadas('zapCarteira.sincronizar');
const listagens = () => crm.chamadas('zapCarteira.listar');
const linha = (nome: string): LinhaCarteira | undefined => crm.funil.linhas.find((l) => l.nomeHash === hashDoNome(nome)) as LinhaCarteira | undefined;
const local = (nome: string): Contato | undefined => gravadoPorNome(chrome, nome);
const itensEnviados = (i: number) => (sincronizacoes()[i]!.entrada as { itens: Array<Record<string, unknown>> }).itens;
const clienteComTudo = (nome: string, extra: Partial<Contato> = {}): Contato =>
  contato(nome, { etiquetas: ['e-quente', 'e-interna'], notas: [{ id: `nota-${nome}-1`, texto: 'Pediu preço de 25 kg', criadaEm: T0 - 3_600_000 }], telefone: '5584999990001', ...extra });

beforeEach(() => cancelarEnvioAgendado());
afterEach(() => {
  cancelarEnvioAgendado();
  vi.useRealTimers();
});

describe('etiqueta de cliente: criar no CRM (idempotente)', () => {
  it('cria uma vez e devolve a mesma depois; a nova nasce com origem vitazap e aparece no catálogo', async () => {
    await preparar();
    const a = await servico.carteiraCriarEtiqueta({ nome: 'Lote Natal', cor: '#0288d1' });
    expect(a).toMatchObject({ ok: true, etiqueta: { nome: 'Lote Natal', origem: 'vitazap', criada: true } });
    const b = await servico.carteiraCriarEtiqueta({ nome: 'lote  natal' });
    expect(b).toMatchObject({ ok: true, etiqueta: { criada: false } });
    expect(a.ok && b.ok && a.etiqueta.id === b.etiqueta.id).toBe(true);
    expect(crm.carteira.catalogo.filter((t) => t.name === 'Lote Natal')).toHaveLength(1);
  });

  it('sem login: não chama o CRM', async () => {
    await preparar([], { entrar: false });
    const r = await servico.carteiraCriarEtiqueta({ nome: 'Qualquer' });
    expect(r).toMatchObject({ ok: false, tipo: 'sem-login' });
    expect(crm.chamadas('zapCarteira.criarEtiqueta')).toHaveLength(0);
  });
});

describe('enviar à Carteira', () => {
  it('só etiqueta de CLIENTE vai (a interna não), com notas de id estável; a segunda vez não chama o CRM', async () => {
    await preparar([clienteComTudo('Ana')]);
    const r = await enviarCarteira(dep(), 'teste');
    expect(r).toMatchObject({ ok: true, enviados: 1 });
    expect(sincronizacoes()).toHaveLength(1);
    const item = itensEnviados(0)[0]!;
    expect(item).toMatchObject({ nomeHash: hashDoNome('Ana'), etiquetas: [3], uf: 'RN' });
    expect(item.notas).toEqual([expect.objectContaining({ id: 'nota-Ana-1', texto: 'Pediu preço de 25 kg' })]);
    expect(JSON.stringify(item)).not.toContain('Pessoal');
    expect(linha('Ana')?.etiquetas).toEqual([3]);
    expect(local('Ana')?.carteira?.enviado).toMatchObject({ etiquetas: [3], notas: { 'nota-Ana-1': 'Pediu preço de 25 kg' } });
    expect(await enviarCarteira(dep(), 'teste')).toMatchObject({ ok: true, enviados: 0 });
    expect(sincronizacoes()).toHaveLength(1); // nada pendente = nenhuma chamada
  });

  it('contato só com etiqueta INTERNA fica só aqui: nenhuma chamada e conta em "só aqui"', async () => {
    await preparar([contato('Beto', { etiquetas: ['e-interna'] })]);
    const r = await enviarCarteira(dep(), 'teste');
    expect(r).toMatchObject({ ok: true, enviados: 0, soAqui: 1 });
    expect(sincronizacoes()).toHaveLength(0);
    expect(linha('Beto')).toBeUndefined();
  });

  it('nota nova, nota editada e nota apagada: só o que mudou vai (notas e notasRemovidas)', async () => {
    const ana = clienteComTudo('Ana', { notas: [{ id: 'nota-a-0001', texto: 'Primeira', criadaEm: T0 - 5000 }, { id: 'nota-b-0002', texto: 'Segunda', criadaEm: T0 - 4000 }] });
    await preparar([ana]);
    await enviarCarteira(dep(), 'teste');
    await repo.adicionarNota({ contatoId: ana.id, nome: 'Ana' }, 'Terceira');
    await repo.editarNota({ contatoId: ana.id, nome: 'Ana' }, 'nota-a-0001', 'Primeira corrigida');
    await repo.excluirNota({ contatoId: ana.id, nome: 'Ana' }, 'nota-b-0002');
    cancelarEnvioAgendado();
    await enviarCarteira(dep(), 'teste');
    expect(sincronizacoes()).toHaveLength(2);
    const item = itensEnviados(1)[0]!;
    expect((item.notas as Array<{ texto: string }>).map((n) => n.texto).sort()).toEqual(['Primeira corrigida', 'Terceira']);
    expect(item.notasRemovidas).toEqual(['nota-b-0002']);
    expect(item.etiquetas).toBeUndefined(); // etiquetas não mudaram
    expect(linha('Ana')?.notas?.map((n) => n.texto).sort()).toEqual(['Primeira corrigida', 'Terceira']);
  });

  it('tirar a última etiqueta de cliente manda a lista vazia (o contato sai da Carteira)', async () => {
    const ana = clienteComTudo('Ana', { notas: [] });
    await preparar([ana]);
    await enviarCarteira(dep(), 'teste');
    await repo.alternarEtiqueta({ contatoId: ana.id, nome: 'Ana' }, 'e-quente');
    cancelarEnvioAgendado();
    await enviarCarteira(dep(), 'teste');
    expect(itensEnviados(1)[0]).toMatchObject({ etiquetas: [] });
    expect(linha('Ana')?.etiquetas).toEqual([]);
  });

  it('lotes de 200: 450 contatos viram 3 chamadas', async () => {
    const muitos = Array.from({ length: 450 }, (_, i) => contato(`Cliente ${i}`, { etiquetas: ['e-quente'] }));
    await preparar(muitos);
    const r = await enviarCarteira(dep(), 'teste');
    expect(r).toMatchObject({ ok: true, enviados: 450 });
    expect(sincronizacoes().map((c) => (c.entrada as { itens: unknown[] }).itens.length)).toEqual([200, 200, 50]);
  });

  it('sem rede: nada se perde; volta a rede e a pendência sobe', async () => {
    await preparar([clienteComTudo('Ana')]);
    crm.semRede = true;
    const falha = await enviarCarteira(dep(), 'teste');
    expect(falha.ok).toBe(false);
    expect(local('Ana')?.carteira?.enviado).toBeUndefined();
    expect(await contarPendentesDaCarteira(repo)).toBe(1);
    crm.semRede = false;
    expect(await enviarCarteira(dep(), 'teste')).toMatchObject({ ok: true, enviados: 1 });
    expect(await contarPendentesDaCarteira(repo)).toBe(0);
  });

  it('sem login: não chama o CRM', async () => {
    await preparar([clienteComTudo('Ana')], { entrar: false });
    const r = await enviarCarteira(dep(), 'teste');
    expect(r).toMatchObject({ ok: false, tipo: 'sem-login' });
    expect(crm.requisicoes.filter((q) => q.caminho.startsWith('zapCarteira'))).toHaveLength(0);
  });
});

describe('recusas', () => {
  it('"já é acompanhado por X": guarda o motivo e NÃO insiste; um contato de outro atendente já existe no CRM', async () => {
    await preparar([clienteComTudo('Ana')]);
    crm.funil.linhas.push({ telefone: null, nomeHash: hashDoNome('Ana'), nome: 'Ana', fase: 'novo', faseDesde: new Date(T0), atualizadoEm: new Date(T0), responsavelUserId: 8 });
    const r = await enviarCarteira(dep(), 'teste');
    expect(r.recusados).toEqual([expect.objectContaining({ nome: 'Ana', motivo: 'Já é acompanhado por Bruno.' })]);
    expect(local('Ana')?.carteira?.recusa).toMatchObject({ codigo: 'ja_acompanhado', motivo: 'Já é acompanhado por Bruno.', bloqueia: true });
    await repo.adicionarNota({ contatoId: local('Ana')!.id, nome: 'Ana' }, 'mais uma nota');
    cancelarEnvioAgendado();
    await enviarCarteira(dep(), 'teste');
    expect(sincronizacoes()).toHaveLength(1); // não insistiu, nem com conteúdo novo
  });

  it('etiqueta_inexistente: recarrega o catálogo e tenta UMA vez; se aceitar, fica confirmado', async () => {
    await preparar([clienteComTudo('Ana', { notas: [] })]);
    crm.carteira.recusarProximo = { codigo: 'etiqueta_inexistente' };
    const antes = crm.chamadas('tags.list').length;
    const r = await enviarCarteira(dep(), 'teste');
    expect(r).toMatchObject({ ok: true, enviados: 1, recusados: [] });
    expect(sincronizacoes()).toHaveLength(2);
    expect(crm.chamadas('tags.list').length).toBe(antes + 1);
    expect(local('Ana')?.carteira?.enviado?.etiquetas).toEqual([3]);
  });

  it('etiqueta_inexistente de novo: guarda a recusa e não tenta uma terceira vez', async () => {
    await preparar([clienteComTudo('Ana', { notas: [] })]);
    crm.carteira.etiquetaInexistenteVezes = 5;
    const r = await enviarCarteira(dep(), 'teste');
    expect(r.recusados).toHaveLength(1);
    expect(sincronizacoes()).toHaveLength(2);
    expect(local('Ana')?.carteira?.recusa).toMatchObject({ codigo: 'etiqueta_inexistente', bloqueia: false });
    await enviarCarteira(dep(), 'teste');
    expect(sincronizacoes()).toHaveLength(2); // mesmo conteúdo: não insiste
  });
});

describe('puxar do CRM (o que o admin mudou)', () => {
  async function comAnaNoCrm() {
    const ana = clienteComTudo('Ana', { notas: [{ id: 'nota-a-0001', texto: 'Combinado: entrega sexta', criadaEm: T0 - 4000 }] });
    await preparar([ana]);
    await enviarCarteira(dep(), 'teste');
    return ana;
  }

  it('etiqueta, nota nova e nota editada do admin entram; a etiqueta interna do contato continua', async () => {
    await comAnaNoCrm();
    agora += MIN;
    adminEditar(crm.funil, { nomeHash: hashDoNome('Ana') }, { etiquetas: [1, 3], notaAdicionar: { id: 'nota-adm-0001', texto: 'Ligar de manhã' }, notaEditar: { id: 'nota-a-0001', texto: 'Combinado: entrega quinta' } }, new Date(agora));
    const r = await puxarCarteira(dep(), { motivo: 'botao' });
    expect(r).toMatchObject({ ok: true, recebidos: 1 });
    expect(listagens().at(-1)!.entrada).toMatchObject({ somenteMeus: true });
    const c = local('Ana')!;
    expect(c.etiquetas.sort()).toEqual(['e-ativo', 'e-interna', 'e-quente']);
    expect(c.notas.map((n) => n.texto).sort()).toEqual(['Combinado: entrega quinta', 'Ligar de manhã']);
    expect(c.notas.find((n) => n.id === 'nota-adm-0001')?.autor).toBe('Admin Teste');
    expect(await contarPendentesDaCarteira(repo)).toBe(0); // veio do CRM: não há o que reenviar
  });

  it('o CRM tem etiqueta nova que a extensão não conhecia: cria a etiqueta local de cliente com o crmId e o nome do CRM', async () => {
    await comAnaNoCrm();
    crm.carteira.catalogo.push({ id: 9, name: 'Mercado Norte', color: '#8e24aa', origem: 'vitazap' });
    adminEditar(crm.funil, { nomeHash: hashDoNome('Ana') }, { etiquetas: [3, 9] }, new Date(agora + MIN));
    await puxarCarteira(dep(), { motivo: 'botao' });
    const etiquetas = (chrome.dados.get('vz.etiquetas') as Etiqueta[]);
    expect(etiquetas.find((e) => e.crmId === 9)).toMatchObject({ nome: 'Mercado Norte' });
  });

  it('o admin apagou uma nota: some aqui; o admin tirou a etiqueta: sai só a de cliente', async () => {
    await comAnaNoCrm();
    adminEditar(crm.funil, { nomeHash: hashDoNome('Ana') }, { etiquetas: [3], notaRemover: 'nota-a-0001' }, new Date(agora + MIN));
    await puxarCarteira(dep(), { motivo: 'botao' });
    const c = local('Ana')!;
    expect(c.etiquetas.sort()).toEqual(['e-interna', 'e-quente']);
    adminEditar(crm.funil, { nomeHash: hashDoNome('Ana') }, { etiquetas: [1] }, new Date(agora + 2 * MIN));
    await puxarCarteira(dep(), { motivo: 'botao' });
    expect(local('Ana')!.etiquetas.sort()).toEqual(['e-ativo', 'e-interna']); // trocou a de cliente; a interna ficou
    expect(c.notas).toEqual([]);
  });

  it('"saiu da Carteira": limpa etiqueta de cliente e fase, NUNCA a interna nem as notas', async () => {
    await comAnaNoCrm();
    await repo.definirFase({ contatoId: local('Ana')!.id, nome: 'Ana' }, 'negociando');
    cancelarEnvioAgendado();
    await enviarCarteira(dep(), 'teste');
    expect(linha('Ana')?.fase).toBe('negociando');
    agora += MIN;
    adminEditar(crm.funil, { nomeHash: hashDoNome('Ana') }, { naCarteira: false }, new Date(agora));
    await puxarCarteira(dep(), { motivo: 'botao' });
    const c = local('Ana')!;
    expect(c.etiquetas).toEqual(['e-interna']);
    expect(c.fase).toBeUndefined();
    expect(c.notas).toHaveLength(1);
    expect(await enviarCarteira(dep(), 'teste')).toMatchObject({ enviados: 0 }); // não reenvia o que o admin tirou
    expect(linha('Ana')?.etiquetas).toEqual([]);
  });

  it('o que o usuário mudou aqui e ainda não subiu NÃO é sobrescrito pelo CRM', async () => {
    const ana = await comAnaNoCrm();
    await repo.alternarEtiqueta({ contatoId: ana.id, nome: 'Ana' }, 'e-ativo'); // marcou agora, ainda não subiu
    cancelarEnvioAgendado();
    adminEditar(crm.funil, { nomeHash: hashDoNome('Ana') }, { etiquetas: [3, 2] }, new Date(agora + MIN));
    await puxarCarteira(dep(), { motivo: 'botao' });
    expect(local('Ana')!.etiquetas.sort()).toEqual(['e-ativo', 'e-interna', 'e-quente']);
    expect(await contarPendentesDaCarteira(repo)).toBe(1);
  });

  it('ao abrir o painel: no máximo 1 puxada a cada 10 minutos; o botão ignora o limite; o CRM só devolve o que mudou desde a última', async () => {
    await comAnaNoCrm();
    const abrir = () => puxarCarteira(dep(), { motivo: 'painel' });
    expect((await abrir()).pulado).toBeUndefined();
    expect(listagens()).toHaveLength(1);
    agora += 5 * MIN;
    expect(await abrir()).toMatchObject({ ok: true, pulado: true });
    expect(listagens()).toHaveLength(1);
    agora += 6 * MIN;
    await abrir();
    expect(listagens()).toHaveLength(2);
    expect(listagens()[1]!.entrada).toMatchObject({ desde: expect.any(Date) });
    await puxarCarteira(dep(), { motivo: 'botao' });
    expect(listagens()).toHaveLength(3);
    expect((await lerEstadoCarteira(repo)).puxouEm).toBe(agora);
    expect(VALIDADE_PUXADA_MS).toBe(10 * MIN);
  });
});

describe('a fase tem uma fonte só', () => {
  it('com a Carteira disponível, mover a fase grava pelo zapCarteira e o zapFunil não é chamado; sem a Carteira, o zapFunil continua valendo', async () => {
    const ana = clienteComTudo('Ana', { notas: [] });
    await preparar([ana]);
    await enviarCarteira(dep(), 'teste'); // a Carteira funciona: fica marcada como disponível
    expect(await servico.carteiraDisponivel()).toBe(true);
    await repo.definirFase({ contatoId: ana.id, nome: 'Ana' }, 'orcamento');
    cancelarEnvioAgendado();
    crm.requisicoes.length = 0;
    await enviarCarteira(dep(), 'teste');
    expect(crm.chamadas('zapFunil.salvar')).toHaveLength(0);
    expect(sincronizacoes().length).toBeGreaterThan(0);
    expect(linha('Ana')?.fase).toBe('orcamento');
    expect(local('Ana')?.responsavel).toMatchObject({ meu: true, nome: 'Ana' });
  });

  it('servidor sem a Carteira: marca como indisponível (24 h), usa o zapFunil e não repete a tentativa', async () => {
    const ana = clienteComTudo('Ana', { notas: [] });
    await preparar([ana]);
    crm.carteira.semProcedure = true;
    const r = await enviarCarteira(dep(), 'teste');
    expect(r).toMatchObject({ ok: false, tipo: 'nao-encontrado' });
    expect(await servico.carteiraDisponivel()).toBe(false);
    const antes = crm.requisicoes.length;
    await enviarCarteira(dep(), 'teste');
    expect(crm.requisicoes.length).toBe(antes); // nada de nova tentativa por 24 h
    await repo.definirFase({ contatoId: ana.id, nome: 'Ana' }, 'novo');
    cancelarEnvioAgendado();
    await subirPendentes({ repo: repoDoFunil(repo) as NonNullable<ReturnType<typeof repoDoFunil>>, agora: () => agora });
    expect(crm.chamadas('zapFunil.salvar').length).toBeGreaterThan(0);
    agora += 25 * 3_600_000;
    expect(await servico.carteiraDisponivel()).toBeNull(); // passou 1 dia: pode tentar de novo
  });

  it('puxar traz a fase que o admin mudou, pelo mesmo caminho do funil', async () => {
    const ana = clienteComTudo('Ana', { notas: [] });
    await preparar([ana]);
    await repo.definirFase({ contatoId: ana.id, nome: 'Ana' }, 'novo');
    cancelarEnvioAgendado();
    await enviarCarteira(dep(), 'teste');
    adminEditar(crm.funil, { nomeHash: hashDoNome('Ana') }, { fase: 'fechado' }, new Date(agora + MIN));
    await puxarCarteira(dep(), { motivo: 'botao' });
    expect(local('Ana')?.fase).toBe('fechado');
  });
});

describe('primeira sincronização e resumo', () => {
  it('envia o que já existia (cliente), conta os que ficaram só aqui e escreve o resumo em português', async () => {
    await preparar([clienteComTudo('Ana'), clienteComTudo('Bia', { telefone: '5584999990002' }), contato('Caio', { etiquetas: ['e-interna'] }), contato('Dora', { etiquetas: ['e-interna'] })]);
    const r = await sincronizarCarteira(dep(), { motivo: 'painel' });
    expect(r.texto).toBe('2 contatos enviados à Carteira do CRM, 2 ficaram só aqui (só etiquetas internas)');
    expect((await lerEstadoCarteira(repo)).ultimoResumo?.texto).toBe(r.texto);
    const segunda = await sincronizarCarteira(dep(), { motivo: 'botao' });
    expect(segunda.texto).toBe('A Carteira já estava igual ao CRM.');
  });

  it('janela do backup: só envia os pendentes (não puxa)', async () => {
    await preparar([clienteComTudo('Ana')]);
    await sincronizarCarteira(dep(), { motivo: 'janela' });
    expect(sincronizacoes()).toHaveLength(1);
    expect(listagens()).toHaveLength(0);
  });
});

describe('gatilho: 3 segundos depois da última marcação, em lote', () => {
  it('três marcações seguidas viram UM envio; sem marcação, nada é agendado', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await preparar([clienteComTudo('Ana', { notas: [] }), clienteComTudo('Bia', { telefone: '5584999990002', notas: [] })]);
    expect(haEnvioAgendado()).toBe(false);
    await repo.alternarEtiqueta({ contatoId: 'id-ana', nome: 'Ana' }, 'e-ativo');
    await vi.advanceTimersByTimeAsync(2000);
    await repo.adicionarNota({ contatoId: 'id-bia', nome: 'Bia' }, 'Quer boleto');
    await vi.advanceTimersByTimeAsync(2000);
    expect(sincronizacoes()).toHaveLength(0); // ainda esperando: a segunda marcação adiou
    await repo.alternarEtiqueta({ contatoId: 'id-bia', nome: 'Bia' }, 'e-ativo');
    await vi.advanceTimersByTimeAsync(3100);
    await vi.waitFor(() => expect(sincronizacoes()).toHaveLength(1));
    expect(itensEnviados(0)).toHaveLength(2);
    expect(haEnvioAgendado()).toBe(false);
  });

  it('ler a lista, registrar vistos e abrir conversa NÃO agendam envio', async () => {
    await preparar([clienteComTudo('Ana')]);
    await repo.registrarVistos([{ ref: { nome: 'Ana' }, ultimoContatoEm: T0 }]);
    await repo.salvarConversas({});
    expect(haEnvioAgendado()).toBe(false);
  });
});

describe('troca de usuário', () => {
  it('outro usuário no computador: as fotos confirmadas do anterior são esquecidas e tudo sobe de novo', async () => {
    await preparar([clienteComTudo('Ana')]);
    await enviarCarteira(dep(), 'teste');
    expect(local('Ana')?.carteira?.enviado).toBeDefined();
    const estado = await lerEstadoCarteira(repo);
    await repo.gravarChave(CHAVES_CRM.carteiraEstado, { ...estado, usuarioId: 99 });
    await enviarCarteira(dep(), 'teste');
    expect(sincronizacoes()).toHaveLength(2); // recomeçou: enviou de novo
  });
});
