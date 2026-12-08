// 0.7.86: atividade e transportadoras de ponta a ponta no NÚCLEO (sem tela): chrome.storage falso, ServicoCrm real e CRM FALSO que espelha o contrato
// (strict, limites, upsert pelo maior valor, casamento por telefone ou hash). Dados fictícios.

import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { enviarCarteira, repoDaCarteira } from '../src/shared/carteira-sync';
import { abrirBanco, exportarTudo } from '../src/shared/banco';
import { hashDoNome } from '../src/shared/equipe';
import { lerBackup } from '../src/shared/exportar';
import { criarRepositorioCRM } from '../src/shared/repositorio-crm';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import { ServicoCrm } from '../src/shared/servico-crm';
import { ESPERA_ENTRE_ENVIOS_MS, enviarExtras, lerAtividade, lerTransporte, marcarTransporteNoRepo, registrarAtividade, repoDosExtras, restaurarExtrasDoBackup, editarTransporteNoRepo } from '../src/shared/zap-extras';
import { instalarChromeFalso } from './ajuda/chrome-falso';
import { BASE, criarCrmFalso, EMAIL, SENHA, type CrmFalso } from './ajuda/crm-falso';
import { contato, porId } from './ajuda/fabrica';

const T0 = Date.parse('2026-12-08T15:00:00.000Z');
const MIN = 60_000;
let crm: CrmFalso;
let repo: ReturnType<typeof criarRepositorioCRM>;
let servico: ServicoCrm;
let agora = T0;

async function preparar(opcoes: { entrar?: boolean; servidor?: boolean; contatos?: ReturnType<typeof contato>[] } = {}): Promise<void> {
  agora = T0;
  instalarChromeFalso({ 'vz.contatos': porId(...(opcoes.contatos ?? [])) });
  crm = criarCrmFalso([], () => agora);
  crm.extras.atividade.ativo = opcoes.servidor !== false;
  crm.extras.transporte.ativo = opcoes.servidor !== false;
  const local = new RepositorioLocal(() => agora);
  servico = new ServicoCrm(local, crm.transporte, () => agora);
  repo = criarRepositorioCRM(local, servico, () => agora);
  await servico.definirUrl(BASE);
  if (opcoes.entrar !== false) expect((await servico.entrar(EMAIL, SENHA)).ok).toBe(true);
  crm.requisicoes.length = 0;
}
const deps = (fontes: Array<{ nome: string; telefone?: string }> = []) => ({ repo: repoDosExtras(repo)!, agora: () => agora, versao: '0.7.86', fontes });
const hoje = '2026-12-08';

describe('atividade: envio ao CRM', () => {
  beforeEach(() => preparar());

  it('manda os totais dos últimos dias no formato do contrato; reenviar sem novidade não chama o CRM; o servidor guarda o maior valor', async () => {
    const r = repoDosExtras(repo)!;
    await registrarAtividade(r, { tipo: 'mensagem', chave: 'a', cliente: true, fonte: 'conversa', quantidade: 2, em: agora }, new Date(agora));
    await registrarAtividade(r, { tipo: 'agendamento' }, new Date(agora));
    const a = await enviarExtras(deps(), 'janela do backup');
    expect(a).toMatchObject({ ok: true, dias: 1 });
    expect(crm.extras.atividade.chamadas).toHaveLength(1);
    expect(crm.extras.atividade.chamadas[0]).toEqual({ dias: [{ data: hoje, contatosFeitos: 1, contatosClientes: 1, agendamentos: 1, leadsCriados: 0, fasesMovidas: 0, mensagensEnviadas: 2 }], versaoExtensao: '0.7.86' });
    expect(crm.extras.atividade.dias[0]).toMatchObject({ userId: 7, data: hoje, mensagensEnviadas: 2 });
    await enviarExtras(deps(), 'abrir o painel');
    expect(crm.extras.atividade.chamadas).toHaveLength(1); // idempotente: nada mudou
    await registrarAtividade(r, { tipo: 'mensagem', chave: 'b', cliente: false, fonte: 'conversa', em: agora + 5000 }, new Date(agora));
    await enviarExtras(deps(), 'abrir o painel');
    expect(crm.extras.atividade.chamadas).toHaveLength(2);
    expect(crm.extras.atividade.dias).toHaveLength(1);
    expect(crm.extras.atividade.dias[0]).toMatchObject({ contatosFeitos: 2, mensagensEnviadas: 3 });
  });

  it('o envio por marcação do usuário espera 10 minutos; a janela do backup e o botão não esperam', async () => {
    const r = repoDosExtras(repo)!;
    await registrarAtividade(r, { tipo: 'fase' }, new Date(agora));
    await enviarExtras(deps(), 'marcação do usuário');
    expect(crm.extras.atividade.chamadas).toHaveLength(1);
    await registrarAtividade(r, { tipo: 'fase' }, new Date(agora));
    agora += 2 * MIN;
    await enviarExtras(deps(), 'marcação do usuário');
    expect(crm.extras.atividade.chamadas).toHaveLength(1);
    await enviarExtras(deps(), 'janela do backup');
    expect(crm.extras.atividade.chamadas).toHaveLength(2);
    await registrarAtividade(r, { tipo: 'fase' }, new Date(agora));
    agora += ESPERA_ENTRE_ENVIOS_MS;
    await enviarExtras(deps(), 'marcação do usuário');
    expect(crm.extras.atividade.chamadas).toHaveLength(3);
  });

  it('servidor sem os routers: marca indisponível por 24 h (nenhuma nova tentativa) e tenta de novo depois', async () => {
    await preparar({ servidor: false });
    const r = repoDosExtras(repo)!;
    await registrarAtividade(r, { tipo: 'fase' }, new Date(agora));
    await marcarTransporteNoRepo(r, { nome: 'Luiz Motorista Salvador BA' }, { tipo: 'motorista' });
    const a = await enviarExtras(deps(), 'janela do backup');
    expect(a.ok).toBe(false); // o resultado avisa (como a Carteira); a Carteira e o resto seguem
    expect(crm.chamadas('zapAtividade.registrar')).toHaveLength(1);
    expect(crm.chamadas('zapTransporte.sincronizar')).toHaveLength(1);
    await enviarExtras(deps(), 'abrir o painel');
    agora += 23 * 60 * MIN;
    await enviarExtras(deps(), 'abrir o painel');
    expect(crm.chamadas('zapAtividade.registrar')).toHaveLength(1);
    expect(crm.chamadas('zapTransporte.sincronizar')).toHaveLength(1);
    expect(await servico.atividadeDisponivel()).toBe(false);
    expect(await servico.transporteDisponivel()).toBe(false);
    agora += 2 * 60 * MIN;
    crm.extras.atividade.ativo = true;
    crm.extras.transporte.ativo = true;
    await enviarExtras(deps(), 'abrir o painel');
    expect(crm.extras.atividade.dias).toHaveLength(1);
    expect(crm.extras.transporte.linhas).toHaveLength(1);
    expect(await servico.atividadeDisponivel()).toBe(true);
  });

  it('sem login: nenhuma chamada; os nomes de transporte entram na base local mesmo assim', async () => {
    await preparar({ entrar: false });
    const r = await enviarExtras(deps([{ nome: 'Luiz Motorista Salvador BA' }]), 'abrir o painel');
    expect(r).toMatchObject({ ok: false, tipo: 'sem-login' });
    expect(crm.requisicoes.filter((q) => /zapAtividade|zapTransporte/.test(q.url.pathname))).toEqual([]);
    expect(Object.keys((await lerTransporte(repoDosExtras(repo)!)).itens)).toHaveLength(1);
  });
});

describe('transportadoras: envio ao CRM', () => {
  beforeEach(() => preparar({ contatos: [contato('Ana Cliente Recife PE', { telefone: '5581999990001' }), contato('Paulo Motorista', { telefone: '5579999990002' })] }));

  it('manda só o que mudou, no formato do contrato; nomes dos contatos locais e da varredura entram (UF pelo DDD quando falta)', async () => {
    const r = await enviarExtras(deps([{ nome: 'JULIANO MOTORISTA ARACAJU SE' }, { nome: 'Transp Silva Fortaleza CE' }]), 'fim da varredura');
    expect(r).toMatchObject({ ok: true, transportadores: 3 });
    const itens = (crm.extras.transporte.chamadas[0] as { itens: Array<Record<string, unknown>> }).itens;
    expect(itens.map((i) => i.nome).sort()).toEqual(['JULIANO MOTORISTA ARACAJU SE', 'Paulo Motorista', 'Transp Silva Fortaleza CE']);
    const paulo = itens.find((i) => i.nome === 'Paulo Motorista')!;
    expect(paulo).toMatchObject({ tipo: 'motorista', uf: 'SE', regioes: ['SE'], telefone: '557999990002', origem: 'nome' });
    expect(itens.find((i) => i.nome === 'JULIANO MOTORISTA ARACAJU SE')).toMatchObject({ nomeLimpo: 'Juliano', cidade: 'Aracaju', uf: 'SE', nomeHash: hashDoNome('JULIANO MOTORISTA ARACAJU SE') });
    expect(crm.extras.transporte.linhas).toHaveLength(3);
    // de novo, igual: nenhuma chamada
    await enviarExtras(deps([{ nome: 'JULIANO MOTORISTA ARACAJU SE' }]), 'abrir o painel');
    expect(crm.extras.transporte.chamadas).toHaveLength(1);
    // editar regiões: só esse item volta a subir
    await editarTransporteNoRepo(repoDosExtras(repo)!, hashDoNome('JULIANO MOTORISTA ARACAJU SE'), { regioes: ['SE', 'BA'] }, agora);
    await enviarExtras(deps(), 'botão Enviar agora');
    expect(crm.extras.transporte.chamadas).toHaveLength(2);
    expect((crm.extras.transporte.chamadas[1] as { itens: unknown[] }).itens).toHaveLength(1);
    expect(crm.extras.transporte.linhas.find((l) => l.nome.startsWith('JULIANO'))?.regioes).toEqual(['SE', 'BA']);
  });

  it('marcação manual sobe com origem manual e sem palavra no nome; mais de 200 vão em lotes de 200', async () => {
    const r = repoDosExtras(repo)!;
    await marcarTransporteNoRepo(r, { nome: 'Seu Zé do Frete Grande', telefone: '84999990003' }, { tipo: 'transportadora', regioes: ['RN', 'PB'] }, agora);
    await enviarExtras(deps(), 'clique em transporte (popover do contato)');
    expect(crm.extras.transporte.linhas.find((l) => l.nome === 'Seu Zé do Frete Grande')).toMatchObject({ origem: 'manual', tipo: 'transportadora', regioes: ['RN', 'PB'], telefone: '558499990003' });
    const muitos = Array.from({ length: 430 }, (_, i) => ({ nome: `Fulano${i} Motorista Natal RN` }));
    await enviarExtras(deps(muitos), 'fim da varredura');
    const tamanhos = crm.extras.transporte.chamadas.map((c) => (c as { itens: unknown[] }).itens?.length).filter(Boolean);
    expect(tamanhos.slice(-3).sort((a, b) => (a as number) - (b as number))).toEqual([30, 200, 200].map((n) => n));
  });

  it('a base da empresa volta pela listagem (com filtros e telefone com o 9)', async () => {
    await enviarExtras(deps([{ nome: 'JULIANO MOTORISTA ARACAJU SE' }]), 'fim da varredura');
    const l = await servico.transporteListar({ tipo: 'motorista', interesse: 'SE' }, 'aba Transportes');
    expect(l.ok).toBe(true);
    if (l.ok) {
      expect(l.pagina.total).toBe(2);
      expect(l.pagina.contagemPorUf).toEqual({ SE: 2 });
      expect(l.pagina.itens.find((i) => i.nome === 'Paulo Motorista')?.telefoneWhatsapp).toBe('5579999990002');
    }
  });
});

describe('ações do usuário contam na atividade', () => {
  beforeEach(() => preparar());

  it('fase movida conta (tirar ou repetir a mesma fase não); lembrete criado conta como agendamento', async () => {
    const r = repoDosExtras(repo)!;
    await repo.definirFase({ nome: 'Ana Cliente' }, 'negociando');
    await repo.definirFase({ nome: 'Ana Cliente' }, 'negociando');
    await repo.definirFase({ nome: 'Ana Cliente' }, null);
    await repo.definirFase({ nome: 'Ana Cliente' }, 'orcamento');
    const l = await repo.criarLembrete({ ref: { nome: 'Ana Cliente' }, venceEm: agora + 3_600_000 }, new Date(agora));
    expect(l.ok).toBe(true);
    const falho = await repo.criarLembrete({ ref: { nome: 'Ana Cliente' }, venceEm: agora - 10 * 86_400_000 }, new Date(agora));
    expect(falho.ok).toBe(false);
    const e = await lerAtividade(r);
    expect(e.dias[hoje]).toMatchObject({ fasesMovidas: 2, agendamentos: 1 });
  });
});

describe('backup: ida e volta', () => {
  beforeEach(() => preparar());

  it('o backup completo leva a base, a lista de palavras, as exclusões e os contadores; backup antigo sem esses campos continua valendo', async () => {
    const r = repoDosExtras(repo)!;
    await enviarExtras(deps([{ nome: 'JULIANO MOTORISTA ARACAJU SE' }, { nome: 'Transp Silva Fortaleza CE' }]), 'fim da varredura');
    const { naoEhTransporteNoRepo, definirPalavrasNoRepo } = await import('../src/shared/zap-extras');
    await naoEhTransporteNoRepo(r, { nome: 'Transp Silva Fortaleza CE' });
    await definirPalavrasNoRepo(r, { motorista: ['MOTORISTA', 'BITREM'], transportadora: ['TRANSP'] });
    await registrarAtividade(r, { tipo: 'mensagem', chave: 'a', cliente: false, fonte: 'conversa', em: agora }, new Date(agora));
    const db = await abrirBanco(`bk-${Math.random()}`);
    const arquivo = await exportarTudo(db, new Date(agora), '0.7.86');
    const lido = lerBackup(JSON.stringify(arquivo));
    expect(lido.ok).toBe(true);
    if (!lido.ok) return;
    expect(lido.backup.transporte).toBeDefined();
    expect(lido.backup.atividade).toBeDefined();
    // computador novo
    const novo = instalarChromeFalso();
    const local = new RepositorioLocal(() => agora);
    await restaurarExtrasDoBackup(local, lido.backup, 'mesclar');
    const t = await lerTransporte(local);
    expect(Object.values(t.itens).map((i) => i.nomeLimpo)).toEqual(['Juliano']);
    expect(t.excluidos).toEqual([hashDoNome('Transp Silva Fortaleza CE')]);
    expect(t.palavras?.motorista).toEqual(['MOTORISTA', 'BITREM']);
    expect(t.fotos).toEqual({}); // o próximo envio reenvia; o servidor só atualiza
    expect((await lerAtividade(local)).dias[hoje]).toMatchObject({ mensagensEnviadas: 1, contatosFeitos: 1 });
    expect(novo.dados.has('vz.transporte')).toBe(true);
    // backup antigo (sem os campos): o schema aceita e restaurar não toca em nada
    const antigo = JSON.parse(JSON.stringify(arquivo));
    delete antigo.lojas.transporte;
    delete antigo.lojas.atividade;
    const lidoAntigo = lerBackup(JSON.stringify(antigo));
    expect(lidoAntigo.ok).toBe(true);
    const antes = JSON.stringify(await lerTransporte(local));
    if (lidoAntigo.ok) await restaurarExtrasDoBackup(local, lidoAntigo.backup, 'substituir');
    expect(JSON.stringify(await lerTransporte(local))).toBe(antes);
    db.close();
  });

  it('"Exportar dados do CRM" leva a base e os contadores e importa de volta; arquivo antigo não muda nada', async () => {
    const r = repoDosExtras(repo)!;
    await marcarTransporteNoRepo(r, { nome: 'Seu Zé do Frete Grande' }, { tipo: 'motorista', regioes: ['PE'] }, agora);
    await registrarAtividade(r, { tipo: 'lead' }, new Date(agora));
    const texto = await (r as unknown as RepositorioLocal).exportarJson();
    expect(JSON.parse(texto)).toMatchObject({ transporte: { itens: expect.any(Object) }, atividade: { dias: { [hoje]: { leadsCriados: 1 } } } });
    const outro = instalarChromeFalso();
    const local = new RepositorioLocal(() => agora);
    const res = await local.importar(texto, 'mesclar');
    expect(res.ok).toBe(true);
    expect(Object.values((await lerTransporte(local)).itens)[0]).toMatchObject({ nome: 'Seu Zé do Frete Grande', origem: 'manual', regioes: ['PE'] });
    expect((await lerAtividade(local)).dias[hoje]?.leadsCriados).toBe(1);
    const antigo = JSON.parse(texto);
    delete antigo.transporte;
    delete antigo.atividade;
    const ok = await local.importar(JSON.stringify(antigo), 'mesclar');
    expect(ok.ok).toBe(true);
    expect(Object.keys((await lerTransporte(local)).itens)).toHaveLength(1);
    expect(outro.dados.size).toBeGreaterThan(0);
  });
});

describe('a Carteira continua sendo o gatilho', () => {
  it('enviarCarteira leva a atividade junto (nenhum gatilho novo) e uma falha dos extras não derruba a Carteira', async () => {
    await preparar();
    await registrarAtividade(repoDosExtras(repo)!, { tipo: 'fase' }, new Date(agora));
    const r = await enviarCarteira({ repo: repoDaCarteira(repo)!, agora: () => agora }, 'botão Enviar agora');
    expect(r.ok).toBe(true);
    expect(crm.extras.atividade.chamadas).toHaveLength(1);
    crm.semRede = true;
    await registrarAtividade(repoDosExtras(repo)!, { tipo: 'fase' }, new Date(agora));
    await expect(enviarCarteira({ repo: repoDaCarteira(repo)!, agora: () => agora }, 'botão Enviar agora')).resolves.toBeDefined();
  });
});
