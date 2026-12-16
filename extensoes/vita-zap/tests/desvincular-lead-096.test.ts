// 0.7.96: desvincular um lead ligado por engano a um contato. Dados fictícios.
// Remove TODAS as chaves do contato (id, telefone, nome e nomes antigos) sem tocar nas de outros contatos; o mesmo lead não volta sozinho; a Carteira recebe
// a remoção (taskId null) só porque o usuário pediu; o alinhamento de etiquetas da 0.7.90 não recoloca nada; o telefone que só veio do lead sai.

import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { alinharEmLote } from '../src/shared/alinhar-etiquetas';
import { cancelarEnvioAgendado, enviarCarteira, repoDaCarteira, type DepsCarteira } from '../src/shared/carteira-sync';
import { planejarEnvio } from '../src/shared/carteira-remoto';
import { CHAVES_CRM, type LeadCrm } from '../src/shared/crm-remoto';
import type { Contato, RefContato } from '../src/shared/crm-tipos';
import { chavesDoContato, lerDesvinculos } from '../src/shared/desvincular';
import { chaveDoTelefone } from '../src/shared/telefone';
import { criarRepositorioCRM } from '../src/shared/repositorio-crm';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import { ServicoCrm } from '../src/shared/servico-crm';
import { instalarChromeFalso, type ChromeFalso } from './ajuda/chrome-falso';
import { BASE, criarCrmFalso, EMAIL, SENHA, task, type CrmFalso } from './ajuda/crm-falso';
import { contato, gravadoPorNome, porId } from './ajuda/fabrica';

const T0 = Date.parse('2026-12-16T15:00:00.000Z');
const TEL = '5584999990000';
const NOME = 'Ana Souza Cliente';

let chrome: ChromeFalso;
let crm: CrmFalso;
let servico: ServicoCrm;
let repo: ReturnType<typeof criarRepositorioCRM>;
let local: RepositorioLocal;

async function preparar(contatos: Contato[], tasks = [task({ id: 1, title: 'Padaria da Ana', phone: '84999990000' })]): Promise<void> {
  chrome = instalarChromeFalso({ 'vz.contatos': porId(...contatos) });
  crm = criarCrmFalso(tasks, () => T0);
  local = new RepositorioLocal(() => T0);
  servico = new ServicoCrm(local, crm.transporte, () => T0);
  repo = criarRepositorioCRM(local, servico, () => T0);
  await servico.definirUrl(BASE);
  expect((await servico.entrar(EMAIL, SENHA)).ok).toBe(true);
}

const dep = (): DepsCarteira => ({ repo: repoDaCarteira(repo) as NonNullable<ReturnType<typeof repoDaCarteira>>, agora: () => T0 });
const vinculos = (): Record<string, number> => (chrome.dados.get(CHAVES_CRM.vinculos) as Record<string, number> | undefined) ?? {};
const sincronizacoes = () => crm.chamadas('zapCarteira.sincronizar');
const ana = (extra: Partial<Contato> = {}): Contato => contato(NOME, { telefone: TEL, telefoneOrigem: 'manual', aliases: ['ana souza cliente', 'ana antiga cliente'], ...extra });
const refDe = (c: Contato): RefContato => ({ contatoId: c.id, nome: c.nome, telefone: c.telefone ?? TEL });

beforeEach(() => cancelarEnvioAgendado());
afterEach(() => cancelarEnvioAgendado());

describe('desvincular: chaves do vínculo', () => {
  it('remove TODAS as chaves do contato (id, telefone, nome e nome antigo) e só as dele; grava a recusa', async () => {
    const c = ana();
    await preparar([c]);
    expect((await servico.vincularLead(refDe(c), 1)).ok).toBe(true);
    // a faixa já achou o lead por um nome antigo da conversa; outro contato (outra pessoa) também está ligado ao mesmo lead por engano da agenda
    const v = vinculos();
    expect(Object.keys(v).sort()).toEqual([`id:${c.id}`, 'nome:ana souza cliente', `tel:${chaveDoTelefone(TEL)}`].sort());
    await local.gravarChave(CHAVES_CRM.vinculos, { ...v, 'nome:ana antiga cliente': 1, 'nome:outra pessoa': 1 });

    const alvo = await servico.desvincularLead(refDe(c), chavesDoContato(refDe(c), c));
    expect(alvo).toBe(1);
    expect(vinculos()).toEqual({ 'nome:outra pessoa': 1 }); // o de outro contato fica
    const recusas = lerDesvinculos(chrome.dados.get(CHAVES_CRM.desvinculos));
    expect(recusas[`id:${c.id}`]).toEqual([1]);
    expect(recusas['nome:ana antiga cliente']).toEqual([1]);
  });

  it('sem vínculo: não faz nada e devolve null', async () => {
    const c = ana();
    await preparar([c]);
    expect(await servico.desvincularLead(refDe(c), chavesDoContato(refDe(c), c))).toBeNull();
    expect(chrome.dados.get(CHAVES_CRM.desvinculos)).toBeUndefined();
  });
});

describe('desvincular: não religa sozinho', () => {
  it('o telefone acha o mesmo lead de novo, mas ele não é vinculado nem sugerido; outro lead continua podendo ser achado', async () => {
    const c = ana();
    await preparar([c]);
    await servico.vincularLead(refDe(c), 1);
    await servico.desvincularLead(refDe(c), chavesDoContato(refDe(c), c));

    expect((await servico.leadDoContato(refDe(c), { forcar: true })).tipo).toBe('nao-encontrado');
    expect((await servico.leadDoContato(refDe(c), { forcar: true, semVincular: true })).tipo).toBe('nao-encontrado');
    expect(vinculos()).toEqual({});

    // outro lead com o mesmo telefone: esse pode ser sugerido
    crm.tasks.push(task({ id: 2, title: 'Mercadinho da Ana', phone: '84999990000' }));
    const e = await servico.leadDoContato(refDe(c), { forcar: true, semVincular: true });
    expect(e).toMatchObject({ tipo: 'sugerido', lead: { id: 2 } });
  });

  it('vincular de novo por clique funciona e apaga a recusa', async () => {
    const c = ana();
    await preparar([c]);
    await servico.vincularLead(refDe(c), 1);
    await servico.desvincularLead(refDe(c), chavesDoContato(refDe(c), c));
    expect((await servico.vincularLead(refDe(c), 1)).ok).toBe(true);
    expect(Object.keys(vinculos()).length).toBeGreaterThan(0);
    expect(lerDesvinculos(chrome.dados.get(CHAVES_CRM.desvinculos))[`id:${c.id}`]).toBeUndefined();
    expect((await servico.leadDoContato(refDe(c), { forcar: true })).tipo).toBe('lead');
  });
});

describe('desvincular: Carteira do CRM', () => {
  it('a Carteira recebe a remoção (taskId null) uma vez; depois não há mais nada a enviar', async () => {
    const c = ana();
    await preparar([c]);
    await servico.vincularLead(refDe(c), 1);
    expect(await enviarCarteira(dep(), 'teste')).toMatchObject({ ok: true, enviados: 1 });
    expect((sincronizacoes()[0].entrada as { itens: Array<{ taskId?: number | null }> }).itens[0].taskId).toBe(1);
    expect(crm.funil.linhas[0]).toMatchObject({ taskId: 1 });

    await servico.desvincularLead(refDe(c), chavesDoContato(refDe(c), c));
    expect(await enviarCarteira(dep(), 'teste')).toMatchObject({ ok: true, enviados: 1 });
    const item = (sincronizacoes()[1].entrada as { itens: Array<Record<string, unknown>> }).itens[0];
    expect(item.taskId).toBeNull();
    expect(item).not.toHaveProperty('notas');
    expect(crm.funil.linhas[0]).toMatchObject({ taskId: null });
    expect(gravadoPorNome(chrome, NOME)?.carteira?.enviado?.taskId).toBeNull();
    expect(await enviarCarteira(dep(), 'teste')).toMatchObject({ ok: true, enviados: 0 });
    expect(sincronizacoes()).toHaveLength(2);
  });

  it('vínculo que SUMIU sem o usuário pedir (sem recusa) nunca manda "sem lead" ao CRM', async () => {
    const c = ana();
    await preparar([c]);
    await servico.vincularLead(refDe(c), 1);
    await enviarCarteira(dep(), 'teste');
    await local.gravarChave(CHAVES_CRM.vinculos, {}); // por exemplo, o armazenamento local foi limpo
    expect(await enviarCarteira(dep(), 'teste')).toMatchObject({ ok: true, enviados: 0 });
    expect(sincronizacoes()).toHaveLength(1);
    expect(crm.funil.linhas[0]).toMatchObject({ taskId: 1 });
  });

  it('contato que só tinha o lead: ao desvincular sai da Carteira sem mexer em etiquetas; planejarEnvio é puro', async () => {
    const c = ana({ carteira: { enviado: { etiquetas: [], notas: {}, taskId: 1, telefone: TEL } } });
    const dados = { contatos: porId(c), etiquetas: [] } as unknown as Parameters<typeof planejarEnvio>[0];
    expect(planejarEnvio(dados, {}, undefined).itens).toHaveLength(0);
    const plano = planejarEnvio(dados, {}, { [`id:${c.id}`]: [1] });
    expect(plano.itens).toHaveLength(1);
    expect(plano.itens[0].item).toMatchObject({ taskId: null });
    expect(plano.itens[0].item).not.toHaveProperty('etiquetas');
    expect(plano.itens[0].foto.taskId).toBeNull();
  });
});

describe('desvincular: etiquetas e telefone', () => {
  it('o alinhamento de etiquetas da 0.7.90 não recoloca nada depois de desvincular', async () => {
    const c = ana();
    await preparar([c]);
    await servico.vincularLead(refDe(c), 1);
    const lead = { id: 1, titulo: 'Padaria da Ana', telefone: TEL, etiquetas: ['Cliente compra muito'], lembreteEm: null, lembreteAtivo: false, status: 'pending', ultimoContatoEm: null, contatos: 0, convertidoEm: null, notas: '' } as LeadCrm;
    await local.gravarChave(CHAVES_CRM.leads, { '1': { lead, em: T0 } });
    await servico.desvincularLead(refDe(c), chavesDoContato(refDe(c), c));

    const chamadas: string[] = [];
    const arm = { lerChave: <T,>(k: string) => local.lerChave<T>(k), gravarChave: (k: string, v: unknown) => local.gravarChave(k, v) };
    const n = await alinharEmLote(
      {
        repo: { garantirEtiquetaDoCrm: async () => { chamadas.push('garantir'); throw new Error('não deveria'); }, alternarEtiqueta: async () => { chamadas.push('alternar'); return true; } },
        leads: { alterarEtiquetas: async () => { chamadas.push('alterar'); throw new Error('não deveria'); } },
        arm,
        carregar: (cols) => repo.carregar(cols),
        catalogoTags: async () => { chamadas.push('catalogo'); return { ok: true, tags: [{ id: 7, name: 'Cliente compra muito', color: '#000' }] } as never; },
      },
      vinculos(),
    );
    expect(n).toBe(0);
    expect(chamadas).toEqual([]);
  });

  it('o telefone que SÓ veio do lead (origem "lead") sai; o confirmado pela conversa (manual/automático/antigo) fica', async () => {
    const doLead = contato('Beto Cliente', { telefone: '5584911110001', telefoneOrigem: 'lead' });
    const manual = contato('Caio Cliente', { telefone: '5584911110002', telefoneOrigem: 'manual' });
    const auto = contato('Davi Cliente', { telefone: '5584911110003', telefoneOrigem: 'automatico' });
    const antigo = contato('Edu Cliente', { telefone: '5584911110004' });
    await preparar([doLead, manual, auto, antigo]);
    expect(await repo.limparTelefoneDeLead(doLead.id)).toBe(true);
    expect(await repo.limparTelefoneDeLead(manual.id)).toBe(false);
    expect(await repo.limparTelefoneDeLead(auto.id)).toBe(false);
    expect(await repo.limparTelefoneDeLead(antigo.id)).toBe(false);
    expect(gravadoPorNome(chrome, 'Beto Cliente')?.telefone).toBeUndefined();
    expect(gravadoPorNome(chrome, 'Beto Cliente')?.telefoneOrigem).toBeUndefined();
    expect(gravadoPorNome(chrome, 'Caio Cliente')?.telefone).toBe('5584911110002');
    expect(gravadoPorNome(chrome, 'Davi Cliente')?.telefone).toBe('5584911110003');
    expect(gravadoPorNome(chrome, 'Edu Cliente')?.telefone).toBe('5584911110004');
  });
});
