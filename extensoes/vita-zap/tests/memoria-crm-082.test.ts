// 0.7.82: a ponte da memória com o CRM local (telefone guardado antes de a conversa sumir, data que vai para a Carteira) e o aviso ampliado do histórico.
// Dados FICTÍCIOS. Hoje nos testes = 07/12/2026, 12h em Fortaleza.
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { calcularHistoricoSumindo } from '../src/background/historico';
import { abrirBanco, lerEstadoRetornos, salvarContatos, type Banco } from '../src/shared/banco';
import type { ContatoVarrido } from '../src/shared/contatos';
import { planejarContato } from '../src/shared/carteira-remoto';
import { negociacoesSumindo, textoDoAviso, historicoSumindo, JANELA_NEGOCIACAO_DIAS } from '../src/shared/historico-sumindo';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import { sugestoesAbertas } from '../src/shared/retorno-sugerido';
import { guardarSugestaoDeRetorno, guardarTelefoneLido, levarDatasDeQuemSaiuParaOCrm } from '../src/sidepanel/memoria-crm';
import { aoLerConversa } from '../src/sidepanel/whatsapp';
import { dadosVazios } from '../src/shared/crm-store';
import { instalarChromeFalso } from './ajuda/chrome-falso';
import { contato as contatoCrm, porId } from './ajuda/fabrica';

const AGORA = new Date('2026-12-07T15:00:00.000Z');
let n = 0;
const novoBanco = (): Promise<Banco> => abrirBanco(`memcrm-${Date.now()}-${(n += 1)}`);
const varrido = (nome: string, extra: Partial<ContatoVarrido> = {}): ContatoVarrido => ({
  chave: nome.toLowerCase(), nome, rotuloData: '10/10/2026', ultimaConversa: '2026-10-10', revisarData: null, soNumero: false, pareceGrupo: false, temConversa: true, ultimaDeMim: true, duplicado: false, varridoEm: '2026-12-07T14:00:00.000Z', ...extra,
});

let local: RepositorioLocal;
beforeEach(() => {
  instalarChromeFalso();
  local = new RepositorioLocal(() => AGORA.getTime());
});

describe('item 2: telefone guardado antes de a conversa sumir', () => {
  it('guarda o telefone de quem ainda não tem, com origem "automatico" (nunca vincula o lead sem perguntar)', async () => {
    expect(await guardarTelefoneLido(local, 'CLIENTE Ana Teste', '+55 84 99999-0000')).toBe('guardado');
    const c = (await local.listarContatos()).find((x) => x.nome === 'CLIENTE Ana Teste');
    expect(c).toMatchObject({ telefone: '5584999990000', telefoneOrigem: 'automatico' });
  });

  it('não troca telefone que o contato já tem (digitado ou lido antes) e não cria contato de conversa pessoal', async () => {
    await local.registrarContato({ nome: 'CLIENTE Bia Teste', telefone: '5584999990001' });
    expect(await guardarTelefoneLido(local, 'CLIENTE Bia Teste', '5584988887777')).toBe('ja-tinha');
    expect((await local.listarContatos()).find((x) => x.nome === 'CLIENTE Bia Teste')?.telefone).toBe('5584999990001');
    expect(await guardarTelefoneLido(local, 'Maria da Padaria', '5584977776666')).toBe('fora-do-escopo');
    expect((await local.listarContatos()).some((x) => x.nome === 'Maria da Padaria')).toBe(false);
    expect(await guardarTelefoneLido(local, 'CLIENTE Caio Teste', 'abc')).toBe('invalido');
  });

  it('se o número já é de OUTRO contato, não grava (nada é juntado sozinho)', async () => {
    await local.registrarContato({ nome: 'CLIENTE Dani Teste', telefone: '5584999990003' });
    expect(await guardarTelefoneLido(local, 'CLIENTE Edu Teste', '5584999990003')).toBe('de-outro-contato');
    expect((await local.listarContatos()).filter((x) => x.telefone === '5584999990003')).toHaveLength(1);
  });

  it('a leitura de conversa que já existe avisa o painel (conferência, Triagem, follow-up...), sem abrir nada novo', async () => {
    const vistos: string[] = [];
    const parar = aoLerConversa((c) => vistos.push(`${c.nome}|${c.telefone ?? ''}|${c.mensagens.length}`));
    const chromeMsg = vi.fn(async () => ({ ok: true, mensagens: [{ de: 'cliente', texto: 'oi', quando: null }], telefone: '5584999990000' }));
    const c = (globalThis as unknown as { chrome: { tabs: Record<string, unknown> } }).chrome;
    c.tabs.query = async () => [{ id: 7, active: true, windowId: 1 }];
    (globalThis as unknown as { chrome: { windows: Record<string, unknown> } }).chrome.windows = { getCurrent: async () => ({ id: 1 }) };
    c.tabs.sendMessage = chromeMsg;
    const { pedir } = await import('../src/sidepanel/whatsapp');
    await pedir({ tipo: 'lerConversa', nome: 'CLIENTE Ana Teste' });
    await pedir({ tipo: 'verificar' }); // outros pedidos não disparam
    parar();
    await pedir({ tipo: 'lerConversa', nome: 'CLIENTE Ana Teste' }); // depois de cancelar, ninguém é avisado
    expect(vistos).toEqual(['CLIENTE Ana Teste|5584999990000|1']);
    expect(chromeMsg).toHaveBeenCalledTimes(3);
  });
});

describe('item 4: sugestão de lembrete guardada a partir do texto lido', () => {
  it('guarda só como SUGESTÃO aberta (nenhum lembrete é criado) e não repete depois de criada/descartada', async () => {
    const db = await novoBanco();
    const msgs = [{ de: 'cliente' as const, texto: 'Estou sem estoque. Me procura em dois meses', quando: null }];
    expect(await guardarSugestaoDeRetorno(db, 'CLIENTE Ana Teste', msgs, AGORA)).toBe(true);
    const e = await lerEstadoRetornos(db);
    expect(sugestoesAbertas(e)).toMatchObject([{ nome: 'CLIENTE Ana Teste', data: '2027-02-07', estado: 'aberta' }]);
    expect(await local.listarLembretes()).toEqual([]);
    expect(await guardarSugestaoDeRetorno(db, 'CLIENTE Bia Teste', [{ de: 'cliente', texto: 'bom dia', quando: null }], AGORA)).toBe(false);
  });
});

describe('item 6: a data preservada é a que vai para a Carteira', () => {
  it('a data de quem saiu do WhatsApp Web passa para o contato do CRM local (nunca recua) e vai no item da Carteira', async () => {
    const db = await novoBanco();
    await salvarContatos(db, [varrido('CLIENTE Ana Teste', { saiuDoWhatsappEm: '2026-12-01T15:00:00.000Z' }), varrido('CLIENTE Bia Teste')]);
    await local.registrarContato({ nome: 'CLIENTE Ana Teste', telefone: '5584999990000' });
    await local.definirFase({ nome: 'CLIENTE Ana Teste' }, 'negociando');
    await local.registrarContato({ nome: 'CLIENTE Bia Teste', telefone: '5584999990001' });
    const levadas = await levarDatasDeQuemSaiuParaOCrm(db, { repo: local });
    expect(levadas).toBe(1); // só quem saiu (a conversa de Bia ainda está no WhatsApp Web e o CRM a vê lá)
    const ana = (await local.listarContatos()).find((c) => c.nome === 'CLIENTE Ana Teste');
    expect(ana?.ultimoContatoEm).toBe(Date.UTC(2026, 9, 10, 15, 0)); // 10/10/2026, 12h em Fortaleza
    expect((await local.listarContatos()).find((c) => c.nome === 'CLIENTE Bia Teste')?.ultimoContatoEm).toBeUndefined();
    // uma data mais nova que o CRM já tinha não é trocada por uma mais velha
    await local.registrarUltimoContato({ nome: 'CLIENTE Ana Teste' }, Date.UTC(2026, 10, 20, 15, 0));
    await levarDatasDeQuemSaiuParaOCrm(db, { repo: local });
    expect((await local.listarContatos()).find((c) => c.nome === 'CLIENTE Ana Teste')?.ultimoContatoEm).toBe(Date.UTC(2026, 10, 20, 15, 0));
    // o item da Carteira leva a data (não null) junto com a mudança que o mandou
    const dados = await local.carregar();
    const c = Object.values(dados.contatos).find((x) => x.nome === 'CLIENTE Ana Teste')!;
    const plano = planejarContato(c, dados, null);
    expect(plano?.item.ultimaConversaEm).toBe(new Date(Date.UTC(2026, 10, 20, 15, 0)).toISOString());
    // o contrato do servidor não ganhou campo novo: a marca "saiu do WhatsApp Web" NÃO vai no item (o servidor recusa campo desconhecido)
    expect(Object.keys(plano?.item ?? {})).not.toContain('saiuDoWhatsappEm');
  });

  it('sem nada guardado, nada é chamado; falha do CRM local não derruba a varredura', async () => {
    const db = await novoBanco();
    expect(await levarDatasDeQuemSaiuParaOCrm(db, { repo: local })).toBe(0);
    await salvarContatos(db, [varrido('CLIENTE Ana Teste', { saiuDoWhatsappEm: '2026-12-01T15:00:00.000Z' })]);
    const quebrado = { repo: { registrarVistos: async () => { throw new Error('storage cheio'); } } };
    expect(await levarDatasDeQuemSaiuParaOCrm(db, quebrado)).toBe(0);
  });
});

describe('item 5: aviso antes de sumir, ampliado', () => {
  // 12 conversas visíveis de 0 a 22 dias: o limite estimado é 22 dias (data real, não o padrão de 30)
  const visiveis = Array.from({ length: 12 }, (_, i) => varrido(`CLIENTE Visivel ${i}`, { ultimaConversa: new Date(AGORA.getTime() - i * 2 * 86_400_000).toISOString().slice(0, 10) }));
  const perto = (nome: string, diasAtras: number): ContatoVarrido => varrido(nome, { ultimaConversa: new Date(AGORA.getTime() - diasAtras * 86_400_000).toISOString().slice(0, 10) });
  const etqCliente = { id: 'e1', nome: 'Atacado', cor: '#00a884', crmId: 7 };
  const etqInterna = { id: 'e2', nome: 'Lembrar', cor: '#0288d1' };
  const ctx = { agora: AGORA, naoEnviar: new Set<string>() };
  const crm = (contatos: Parameters<typeof porId>) => ({ contatos: porId(...contatos), etiquetas: [etqCliente, etqInterna], lembretes: [] as never[] });

  it('cliente (etiqueta de cliente) ou negociação ativa, perto do limite estimado, sem nota nem lembrete: entra, com a data estimada em que sai', () => {
    const lista = [...visiveis, perto('CLIENTE Ana Teste', 18), perto('CLIENTE Bia Teste', 20), perto('CLIENTE Caio Teste', 17)];
    const r = negociacoesSumindo(lista, crm([contatoCrm('CLIENTE Ana Teste', { etiquetas: ['e1'] }), contatoCrm('CLIENTE Bia Teste', { fase: 'negociando' }), contatoCrm('CLIENTE Caio Teste', { fase: 'fechado' })]), [], ctx);
    expect(r.limite).toEqual({ dias: 22, origem: 'varredura' });
    expect(r.total).toBe(2); // Caio está "fechado" e sem etiqueta de cliente
    expect(r.nomes).toEqual(['CLIENTE Bia Teste', 'CLIENTE Ana Teste']); // Bia sai antes (20 dias)
    expect(r.ate).toBe(new Date(AGORA.getTime() + 2 * 86_400_000).toISOString().slice(0, 10));
  });

  it('com nota/resumo, com lembrete em aberto, só com etiqueta interna, longe do limite, já lido pela reativação ou "Não enviar mais": não entra', () => {
    const nota = { id: 'n1', texto: 'Pediu 200 sacos', criadaEm: 1 };
    const lista = [...visiveis, perto('CLIENTE Ana Teste', 18), perto('CLIENTE Bia Teste', 18), perto('CLIENTE Caio Teste', 18), perto('CLIENTE Dani Teste', 5), perto('CLIENTE Edu Teste', 18), perto('CLIENTE Fabi Teste', 18)];
    const contatos = [
      contatoCrm('CLIENTE Ana Teste', { etiquetas: ['e1'], notas: [nota] }),
      contatoCrm('CLIENTE Bia Teste', { etiquetas: ['e1'] }),
      contatoCrm('CLIENTE Caio Teste', { etiquetas: ['e2'] }),
      contatoCrm('CLIENTE Dani Teste', { etiquetas: ['e1'] }),
      contatoCrm('CLIENTE Edu Teste', { etiquetas: ['e1'] }),
      contatoCrm('CLIENTE Fabi Teste', { etiquetas: ['e1'] }),
    ];
    const dados = { ...crm(contatos), lembretes: [{ id: 'l1', contatoId: contatos[1]!.id, nome: 'Bia', venceEm: 1, criadoEm: 1, status: 'pendente' as const }] };
    const registros = [{ chave: 'cliente edu teste' }] as never;
    const r = negociacoesSumindo(lista, dados, registros, { ...ctx, naoEnviar: new Set(['cliente fabi teste']) });
    expect(r.total).toBe(0);
    expect(JANELA_NEGOCIACAO_DIAS).toBe(7);
  });

  it('padrão de 30 dias quando não há varredura que sirva de base; sem o CRM carregado o aviso antigo não muda', () => {
    const r = negociacoesSumindo([perto('CLIENTE Ana Teste', 27)], crm([contatoCrm('CLIENTE Ana Teste', { fase: 'orcamento' })]), [], ctx);
    expect(r.limite).toEqual({ dias: 30, origem: 'padrao' });
    expect(r.total).toBe(1);
    const config = { etapas: [25, 30, 40] as [number, number, number], termo: 'CLIENTE', soMinha: false };
    const sem = historicoSumindo([perto('CLIENTE Ana Teste', 27)], config, [], { ...ctx, ultimoEnvioPorChave: new Map() });
    expect(sem.negociacoes).toBeUndefined();
  });

  it('o texto do aviso soma as duas frases e cita até 3 nomes', () => {
    const t = textoDoAviso({ total: 2, ate: '2026-12-10', negociacoes: { total: 4, ate: '2026-12-09', nomes: ['A', 'B', 'C'], limite: { dias: 22, origem: 'varredura' } } });
    expect(t).toBe('2 conversas precisam ser lidas até 10/12 senão o histórico some do WhatsApp Web. 4 clientes ou negociações estão perto de sair do WhatsApp Web sem nota nem lembrete (A, B, C e outros): anote o combinado ou crie um lembrete até 09/12.');
    expect(textoDoAviso({ total: 0, ate: null })).toBeNull();
    expect(textoDoAviso({ total: 0, ate: null, negociacoes: { total: 1, ate: '2026-12-09', nomes: ['A'], limite: { dias: 30, origem: 'padrao' } } })).toBe('1 cliente ou negociação está perto de sair do WhatsApp Web sem nota nem lembrete (A): anote o combinado ou crie um lembrete até 09/12.');
  });

  it('no service worker: lê o banco e o CRM local, sem abrir o WhatsApp; só dados locais', async () => {
    const db = await novoBanco();
    await salvarContatos(db, [...visiveis, perto('CLIENTE Ana Teste', 18)], { agora: AGORA });
    await local.registrarContato({ nome: 'CLIENTE Ana Teste' });
    await local.definirFase({ nome: 'CLIENTE Ana Teste' }, 'negociando');
    const h = await calcularHistoricoSumindo(db, AGORA, async () => {
      const d = await local.carregar(['contatos', 'etiquetas', 'lembretes']);
      return { contatos: d.contatos, etiquetas: d.etiquetas, lembretes: d.lembretes };
    });
    expect(h.negociacoes).toMatchObject({ total: 1, nomes: ['CLIENTE Ana Teste'] });
    void dadosVazios;
  });
});

describe('autoteste: o passo 9 entra quando o painel dá o banco', () => {
  it('roda a conferência da memória sobre os contatos guardados e aparece no relatório; sem banco, não existe', async () => {
    const { rodarAutoteste } = await import('../src/sidepanel/autoteste-motor');
    const db = await novoBanco();
    await salvarContatos(db, [varrido('CLIENTE Ana Teste')]);
    const pedir = async () => ({ ok: true as const, passos: [{ id: 1, titulo: 't', ok: true as const, motivo: 'ok' }], nomesCitados: [] });
    const com = await rodarAutoteste({ pedir, repo: null, dados: null, agora: AGORA, versao: '0.7.82', db }, []);
    expect(com.passos.find((p) => p.id === 9)).toMatchObject({ ok: true });
    expect(com.relatorio).toContain('9. Memória de contato (quem já teve conversa não se perde): OK');
    const sem = await rodarAutoteste({ pedir, repo: null, dados: null, agora: AGORA, versao: '0.7.82' }, []);
    expect(sem.passos.some((p) => p.id === 9)).toBe(false);
  });
});
