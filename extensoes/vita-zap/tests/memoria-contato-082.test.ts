// 0.7.82: memória permanente de contato. Dados FICTÍCIOS (nomes e telefones inventados). Hoje nos testes = 07/12/2026 (segunda), 12h em Fortaleza.
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { abrirBanco, exportarTudo, importarTudo, limparContatos, listarContatos, salvarContatos, type Banco } from '../src/shared/banco';
import { linhasParaContatos, type ContatoVarrido, type LinhaBruta } from '../src/shared/contatos';
import { aplicarFiltros, FILTROS_PADRAO, avaliarContato, type ContextoFiltro } from '../src/shared/filtros';
import { lerBackup } from '../src/shared/exportar';
import { estimarLimiteHistorico, fundirContato, LIMITE_HISTORICO_PADRAO_DIAS, marcarAusentes, MOTIVO_SAIU_SEM_TELEFONE, naoDaParaLer, saiuDoWhatsapp, temMemoriaDeConversa } from '../src/shared/memoria-contato';
import { candidatosDoPedido } from '../src/shared/pedido-ia';
import { candidatosEtapa1 } from '../src/shared/reativacao';
import { escolherParaAnalisar } from '../src/shared/triagem-estado';
import { triar } from '../src/shared/triagem';
import { listarQuemSaiu, EXPLICACAO_SEM_TELEFONE, ordenarSumiu, resumoSumiu } from '../src/shared/sumiu-whatsapp';
import { dadosVazios } from '../src/shared/crm-store';
import { conferirMemoria } from '../src/shared/autoteste';
import { contato as contatoCrm, porId } from './ajuda/fabrica';

const AGORA = new Date('2026-12-07T15:00:00.000Z');
let n = 0;
const novoBanco = (): Promise<Banco> => abrirBanco(`memoria-${Date.now()}-${(n += 1)}`);

const linha = (nome: string, rotuloData: string | null, extra: Partial<LinhaBruta> = {}): LinhaBruta => ({ nome, rotuloData, posicao: null, pareceGrupo: false, ...extra });
const varrido = (nome: string, extra: Partial<ContatoVarrido> = {}): ContatoVarrido => ({
  chave: nome.toLowerCase(), nome, rotuloData: '10/10/2026', ultimaConversa: '2026-10-10', revisarData: null, soNumero: false, pareceGrupo: false, temConversa: true, ultimaDeMim: true, duplicado: false, varridoEm: '2026-10-11T12:00:00.000Z', ...extra,
});
const soContatos = (nome: string, quando: string): ContatoVarrido => linhasParaContatos([linha(nome, null)], new Date(quando))[0] as ContatoVarrido;

describe('fundirContato (função pura)', () => {
  it('conversa com data em 10/10 e o contato volta só em "Contatos": data, "com conversa" e quem falou por último ficam; ganha a marca "saiu"', () => {
    const antigo = varrido('CLIENTE Ana Teste');
    const r = fundirContato(antigo, soContatos('CLIENTE Ana Teste', '2026-12-01T15:00:00.000Z'));
    expect(r).toMatchObject({ temConversa: true, ultimaConversa: '2026-10-10', ultimaDeMim: true, rotuloData: '10/10/2026', saiuDoWhatsappEm: '2026-12-01T15:00:00.000Z', varridoEm: '2026-12-01T15:00:00.000Z' });
    expect(saiuDoWhatsapp(r)).toBe(true);
    expect(temMemoriaDeConversa(r)).toBe(true);
    expect(naoDaParaLer(r)).toBe(true);
  });

  it('a marca guarda a PRIMEIRA vez que se percebeu (varredura seguinte, ainda só em Contatos, não a troca)', () => {
    const marcado = fundirContato(varrido('CLIENTE Ana Teste'), soContatos('CLIENTE Ana Teste', '2026-12-01T15:00:00.000Z'));
    const de_novo = fundirContato(marcado, soContatos('CLIENTE Ana Teste', '2026-12-05T15:00:00.000Z'));
    expect(de_novo.saiuDoWhatsappEm).toBe('2026-12-01T15:00:00.000Z');
    expect(de_novo.ultimaConversa).toBe('2026-10-10');
  });

  it('reaparece com conversa mais nova: atualiza a última data, guarda a primeira e a marca "saiu" cai', () => {
    const marcado = fundirContato(varrido('CLIENTE Ana Teste'), soContatos('CLIENTE Ana Teste', '2026-12-01T15:00:00.000Z'));
    const novo = linhasParaContatos([linha('CLIENTE Ana Teste', 'Ontem', { ultimaDeMim: false })], AGORA)[0] as ContatoVarrido;
    const r = fundirContato(marcado, novo);
    expect(r.ultimaConversa).toBe('2026-12-06');
    expect(r.primeiraConversa).toBe('2026-10-10');
    expect(r.ultimaDeMim).toBe(false);
    expect(saiuDoWhatsapp(r)).toBe(false);
    expect(r).not.toHaveProperty('saiuDoWhatsappEm');
  });

  it('data lida MAIS ANTIGA que a guardada nunca recua; mesmo dia sem saber quem falou por último mantém o que já se sabia', () => {
    const antigo = varrido('CLIENTE Bia Teste', { ultimaConversa: '2026-11-20', rotuloData: '20/11/2026', ultimaDeMim: false });
    const mais_velho = varrido('CLIENTE Bia Teste', { ultimaConversa: '2026-10-01', rotuloData: '01/10/2026', ultimaDeMim: true, varridoEm: '2026-12-02T12:00:00.000Z' });
    const r = fundirContato(antigo, mais_velho);
    expect(r).toMatchObject({ ultimaConversa: '2026-11-20', ultimaDeMim: false, primeiraConversa: '2026-10-01' });
    const mesmoDiaSemSaber = fundirContato(antigo, varrido('CLIENTE Bia Teste', { ultimaConversa: '2026-11-20', ultimaDeMim: null }));
    expect(mesmoDiaSemSaber.ultimaDeMim).toBe(false);
  });

  it('achado dentro de mensagem (sem data lida) não apaga a data guardada', () => {
    const achado = linhasParaContatos([linha('CLIENTE Caio Teste', '12/11/2026', { deMensagem: true })], AGORA)[0] as ContatoVarrido;
    expect(achado.ultimaConversa).toBeNull();
    const r = fundirContato(varrido('CLIENTE Caio Teste'), achado);
    expect(r).toMatchObject({ temConversa: true, ultimaConversa: '2026-10-10' });
    expect(saiuDoWhatsapp(r)).toBe(false);
  });

  it('contato que nunca teve conversa continua "sem conversa"; contato novo ganha a primeira data', () => {
    const agenda = soContatos('CLIENTE Dani Teste', '2026-12-01T15:00:00.000Z');
    expect(fundirContato(undefined, agenda)).toEqual(agenda);
    expect(fundirContato(agenda, soContatos('CLIENTE Dani Teste', '2026-12-05T15:00:00.000Z'))).toMatchObject({ temConversa: false, ultimaConversa: null });
    expect(fundirContato(undefined, varrido('CLIENTE Edu Teste')).primeiraConversa).toBe('2026-10-10');
  });

  it('sem permissão para marcar (busca com termo e conversa recente), preserva sem a marca', () => {
    const r = fundirContato(varrido('CLIENTE Fabi Teste', { ultimaConversa: '2026-12-03' }), soContatos('CLIENTE Fabi Teste', '2026-12-07T15:00:00.000Z'), { marcarSaida: false });
    expect(r).toMatchObject({ temConversa: true, ultimaConversa: '2026-12-03' });
    expect(saiuDoWhatsapp(r)).toBe(false);
  });

  it('registro ANTIGO, sem os campos novos, funde sem erro e o resultado não inventa o que não sabia', () => {
    const antigo = varrido('CLIENTE Gui Teste');
    expect('primeiraConversa' in antigo).toBe(false);
    expect('saiuDoWhatsappEm' in antigo).toBe(false);
    const r = fundirContato(antigo, varrido('CLIENTE Gui Teste', { ultimaConversa: '2026-10-10', varridoEm: '2026-12-01T12:00:00.000Z' }));
    expect(r.primeiraConversa).toBe('2026-10-10');
    expect(r).not.toHaveProperty('saiuDoWhatsappEm');
  });
});

describe('gravação no banco (a varredura nunca rebaixa)', () => {
  it('varre com conversa em 10/10; varre de novo com o contato só em "Contatos" (busca com termo): a data fica e ele continua com conversa', async () => {
    const db = await novoBanco();
    await salvarContatos(db, linhasParaContatos([linha('CLIENTE Ana Teste', '10/10/2026')], new Date('2026-10-11T15:00:00.000Z')));
    await salvarContatos(db, [soContatos('CLIENTE Ana Teste', '2026-12-07T15:00:00.000Z')], { listaCompleta: false, agora: AGORA });
    const [c] = await listarContatos(db);
    expect(c).toMatchObject({ temConversa: true, ultimaConversa: '2026-10-10' });
    // 58 dias atrás, passou do limite padrão (30): conta como "saiu"
    expect(c?.saiuDoWhatsappEm).toBe('2026-12-07T15:00:00.000Z');
  });

  it('busca com termo + conversa RECENTE (a busca corta as conversas): preserva a data e NÃO marca "saiu"', async () => {
    const db = await novoBanco();
    await salvarContatos(db, linhasParaContatos([linha('CLIENTE Bia Teste', '03/12/2026')], new Date('2026-12-04T15:00:00.000Z')));
    await salvarContatos(db, [soContatos('CLIENTE Bia Teste', '2026-12-07T15:00:00.000Z')], { agora: AGORA });
    const [c] = await listarContatos(db);
    expect(c).toMatchObject({ temConversa: true, ultimaConversa: '2026-12-03' });
    expect(c?.saiuDoWhatsappEm).toBeUndefined();
  });

  it('lista completa: quem já teve conversa e NÃO apareceu ganha a marca; quem apareceu fica visível; grupo e só número não são marcados; nada é apagado', async () => {
    const db = await novoBanco();
    await salvarContatos(db, [varrido('CLIENTE Ana Teste'), varrido('CLIENTE Bia Teste'), varrido('Grupo Teste', { pareceGrupo: true }), varrido('5584999990000', { soNumero: true })]);
    const visto = linhasParaContatos([linha('CLIENTE Bia Teste', 'Ontem')], AGORA);
    await salvarContatos(db, visto, { listaCompleta: true, agora: AGORA });
    const por = Object.fromEntries((await listarContatos(db)).map((c) => [c.chave, c]));
    expect(Object.keys(por)).toHaveLength(4);
    expect(por['cliente ana teste']).toMatchObject({ ultimaConversa: '2026-10-10', temConversa: true, saiuDoWhatsappEm: AGORA.toISOString() });
    expect(por['cliente bia teste']).toMatchObject({ ultimaConversa: '2026-12-06' });
    expect(por['cliente bia teste']?.saiuDoWhatsappEm).toBeUndefined();
    expect(por['grupo teste']?.saiuDoWhatsappEm).toBeUndefined();
    expect(por['5584999990000']?.saiuDoWhatsappEm).toBeUndefined();
  });

  it('varredura PARADA no meio ou com termo não marca ninguém por ausência', async () => {
    const db = await novoBanco();
    await salvarContatos(db, [varrido('CLIENTE Ana Teste'), varrido('CLIENTE Bia Teste')]);
    await salvarContatos(db, linhasParaContatos([linha('CLIENTE Bia Teste', 'Ontem')], AGORA), { listaCompleta: false, agora: AGORA });
    expect((await listarContatos(db)).filter((c) => saiuDoWhatsapp(c))).toHaveLength(0);
  });

  it('"saiu", conversa volta: a marca sai e a primeira data fica', async () => {
    const db = await novoBanco();
    await salvarContatos(db, [varrido('CLIENTE Ana Teste')]);
    await salvarContatos(db, [], { listaCompleta: true, agora: AGORA }); // lista vazia não marca (varredura que não leu nada)
    expect((await listarContatos(db))[0]?.saiuDoWhatsappEm).toBeUndefined();
    await salvarContatos(db, linhasParaContatos([linha('CLIENTE Outra Teste', 'Hoje')], AGORA), { listaCompleta: true, agora: AGORA });
    expect((await listarContatos(db)).find((c) => c.chave === 'cliente ana teste')?.saiuDoWhatsappEm).toBeDefined();
    await salvarContatos(db, linhasParaContatos([linha('CLIENTE Ana Teste', 'Hoje')], AGORA), { listaCompleta: true, agora: AGORA });
    const ana = (await listarContatos(db)).find((c) => c.chave === 'cliente ana teste');
    expect(ana).toMatchObject({ ultimaConversa: '2026-12-07', primeiraConversa: '2026-10-10' });
    expect(ana?.saiuDoWhatsappEm).toBeUndefined();
  });

  it('registro antigo (sem os campos novos) gravado direto no banco carrega e funde', async () => {
    const db = await novoBanco();
    await db.put('contatos', varrido('CLIENTE Gui Teste')); // exatamente o formato da 0.7.81
    const [c] = await listarContatos(db);
    expect(c).toEqual(varrido('CLIENTE Gui Teste'));
    await salvarContatos(db, [soContatos('CLIENTE Gui Teste', '2026-12-07T15:00:00.000Z')], { agora: AGORA });
    expect((await listarContatos(db))[0]).toMatchObject({ temConversa: true, ultimaConversa: '2026-10-10' });
  });
});

describe('"Limpar lista" não destrói a memória sem aviso', () => {
  it('por padrão mantém quem já teve conversa com data e apaga só o resto; "tudo" apaga também a memória', async () => {
    const db = await novoBanco();
    await salvarContatos(db, [varrido('CLIENTE Ana Teste'), soContatos('CLIENTE Agenda Teste', '2026-12-01T15:00:00.000Z'), varrido('Grupo Teste', { pareceGrupo: true }), varrido('CLIENTE Sem Data', { ultimaConversa: null, rotuloData: null })]);
    const r = await limparContatos(db);
    expect(r).toEqual({ apagados: 3, mantidos: 1 });
    expect((await listarContatos(db)).map((c) => c.nome)).toEqual(['CLIENTE Ana Teste']);
    expect(await limparContatos(db, { tudo: true })).toEqual({ apagados: 1, mantidos: 0 });
    expect(await listarContatos(db)).toEqual([]);
  });
});

describe('backup: exportar e importar preservam a memória', () => {
  it('exporta e importa (substituir e mesclar) com primeiraConversa e saiuDoWhatsappEm intactos; backup sem os campos novos também vale', async () => {
    const origem = await novoBanco();
    await salvarContatos(origem, [varrido('CLIENTE Ana Teste', { primeiraConversa: '2026-09-01', saiuDoWhatsappEm: '2026-12-01T15:00:00.000Z' }), varrido('CLIENTE Bia Teste')]);
    const lido = lerBackup(JSON.stringify(await exportarTudo(origem, AGORA, '0.7.82')));
    expect(lido.ok).toBe(true);
    if (!lido.ok) return;
    const ana = lido.backup.contatos.find((c) => c.chave === 'cliente ana teste');
    expect(ana).toMatchObject({ primeiraConversa: '2026-09-01', saiuDoWhatsappEm: '2026-12-01T15:00:00.000Z' });
    const destino = await novoBanco();
    await importarTudo(destino, lido.backup, 'substituir');
    expect(await listarContatos(destino)).toEqual(await listarContatos(origem));
    // mesclar sobre um registro NOVO sem a memória: a memória do backup entra, a data mais recente do que já existe vence
    const outro = await novoBanco();
    await salvarContatos(outro, [soContatos('CLIENTE Ana Teste', '2026-12-05T15:00:00.000Z')]);
    await importarTudo(outro, lido.backup, 'mesclar');
    const ana2 = (await listarContatos(outro)).find((c) => c.chave === 'cliente ana teste');
    expect(ana2).toMatchObject({ temConversa: true, ultimaConversa: '2026-10-10', primeiraConversa: '2026-09-01' });
    // o backup da 0.7.81 (sem os campos) continua válido
    const antigo = JSON.parse(JSON.stringify(await exportarTudo(origem, AGORA, '0.7.81'))) as { lojas: { contatos: Array<Record<string, unknown>> } };
    for (const c of antigo.lojas.contatos) {
      delete c.primeiraConversa;
      delete c.saiuDoWhatsappEm;
    }
    const lidoAntigo = lerBackup(JSON.stringify(antigo));
    expect(lidoAntigo.ok).toBe(true);
    if (lidoAntigo.ok) expect(lidoAntigo.backup.contatos.every((c) => c.primeiraConversa === undefined && c.saiuDoWhatsappEm === undefined)).toBe(true);
  });
});

describe('consumidores: o que conta como "com conversa" e o que "não dá para ler"', () => {
  const sumiu = (nome: string, extra: Partial<ContatoVarrido> = {}): ContatoVarrido => varrido(nome, { saiuDoWhatsappEm: '2026-12-01T15:00:00.000Z', ultimaConversa: '2026-10-10', ...extra });
  const ctx = (tel: Record<string, string> = {}): ContextoFiltro => ({ agora: AGORA, naoEnviar: new Set(), ultimoEnvioPorChave: new Map(), telefonePorChave: new Map(Object.entries(tel)) });

  it('campanha: sem telefone guardado fica FORA com o motivo claro; com telefone entra, na data guardada', () => {
    const c = sumiu('CLIENTE Ana Teste');
    expect(avaliarContato(c, FILTROS_PADRAO, ctx())).toEqual({ situacao: 'excluido', motivo: MOTIVO_SAIU_SEM_TELEFONE });
    const d = avaliarContato(c, FILTROS_PADRAO, ctx({ [c.chave]: '5584999990000' }));
    expect(d.situacao).toBe('incluido');
    expect(d.motivo).toContain('última conversa 10/10/2026');
  });

  it('filtro "só quem saiu" + faixa de dias (45 a 90) combinam; "esconder" tira quem saiu; sem filtro os dois entram', () => {
    const tel = { 'cliente ana teste': '5584999990000', 'cliente bia teste': '5584999990001', 'cliente caio teste': '5584999990002' };
    const lista = [sumiu('CLIENTE Ana Teste'), sumiu('CLIENTE Bia Teste', { ultimaConversa: '2026-11-25' }), varrido('CLIENTE Caio Teste', { ultimaConversa: '2026-10-20' })];
    const por = (f: Partial<typeof FILTROS_PADRAO>) => aplicarFiltros([...lista], { ...FILTROS_PADRAO, ...f }, ctx(tel)).filter((a) => a.decisao.situacao === 'incluido').map((a) => a.contato.nome).sort();
    expect(por({})).toEqual(['CLIENTE Ana Teste', 'CLIENTE Bia Teste', 'CLIENTE Caio Teste']);
    expect(por({ saiuDoWhatsapp: 'so' })).toEqual(['CLIENTE Ana Teste', 'CLIENTE Bia Teste']);
    expect(por({ saiuDoWhatsapp: 'esconder' })).toEqual(['CLIENTE Caio Teste']);
    // Ana: 58 dias, Bia: 12 dias, Caio: 48 dias
    expect(por({ saiuDoWhatsapp: 'so', diasSemConversaDe: 45, diasSemConversaAte: 90 })).toEqual(['CLIENTE Ana Teste']);
    expect(por({ diasSemConversaDe: 45, diasSemConversaAte: 90 })).toEqual(['CLIENTE Ana Teste', 'CLIENTE Caio Teste']);
  });

  it('reativação (lê a conversa) e Pedir à IA (lê a conversa) não incluem quem saiu; a conferência/Triagem com IA também não', () => {
    const c = sumiu('CLIENTE Ana Teste');
    const config = { etapas: [25, 30, 40] as [number, number, number], termo: 'CLIENTE', soMinha: false, palavraInteira: true } as Parameters<typeof candidatosEtapa1>[1];
    expect(candidatosEtapa1([c, varrido('CLIENTE Bia Teste')], config, new Map(), ctx({ [c.chave]: '5584999990000' })).elegiveis.map((x) => x.nome)).toEqual(['CLIENTE Bia Teste']);
    const plano = { termosNomeContato: [], periodoDias: 90, quemFalouPorUltimo: 'qualquer', respondeu: null } as unknown as Parameters<typeof candidatosDoPedido>[1];
    const r = candidatosDoPedido([c, varrido('CLIENTE Bia Teste')], plano, { hoje: '2026-12-07', naoEnviar: new Set() });
    expect(r.candidatos.map((x) => x.nome)).toEqual(['CLIENTE Bia Teste']);
    expect(r.fora.map(([m]) => m)).toContain('a conversa saiu do WhatsApp Web (não dá para ler agora)');
  });

  it('Triagem: quem saiu CONTA nos grupos por data (conta dias na data guardada), mas a análise com IA (que abre a conversa) o pula', () => {
    const c = sumiu('CLIENTE Ana Teste');
    const res = triar([c, varrido('CLIENTE Bia Teste', { ultimaConversa: '2026-10-12' })], { agora: AGORA, config: { diasParada: 7, diasSumido: 30, nome: '', regiao: '' } as never, naoEnviar: [], dadosCrm: null, crm: null, vinculos: {} });
    const ana = res.itens.find((i) => i.nome === 'CLIENTE Ana Teste');
    expect(ana).toMatchObject({ grupo: 'sumido', diasSemConversa: 58, saiuDoWhatsapp: true });
    const { escolhidos } = escolherParaAnalisar(res.itens, {}, AGORA.getTime());
    expect(escolhidos.map((i) => i.nome)).not.toContain('CLIENTE Ana Teste');
  });
});

describe('limite estimado do histórico', () => {
  const visivel = (i: number, dias: number): ContatoVarrido => varrido(`CLIENTE V${i}`, { ultimaConversa: new Date(AGORA.getTime() - dias * 86_400_000).toISOString().slice(0, 10), varridoEm: '2026-12-07T14:00:00.000Z' });

  it('sem varredura ou com poucos contatos: padrão de 30 dias', () => {
    expect(estimarLimiteHistorico([], AGORA)).toEqual({ dias: LIMITE_HISTORICO_PADRAO_DIAS, origem: 'padrao' });
    expect(estimarLimiteHistorico([visivel(1, 5), visivel(2, 40)], AGORA).origem).toBe('padrao');
  });

  it('usa a conversa visível mais antiga da última varredura; ignora quem já saiu e conversa isolada (fixada)', () => {
    const base = Array.from({ length: 12 }, (_, i) => visivel(i, i * 2)); // 0 a 22 dias
    expect(estimarLimiteHistorico(base, AGORA)).toEqual({ dias: 22, origem: 'varredura' });
    const comFixada = [...base, visivel(99, 400)];
    expect(estimarLimiteHistorico(comFixada, AGORA).dias).toBe(22);
    const comSaiu = [...base, varrido('CLIENTE Velho', { ultimaConversa: '2026-05-01', saiuDoWhatsappEm: '2026-12-01T00:00:00.000Z', varridoEm: '2026-12-07T14:00:00.000Z' })];
    expect(estimarLimiteHistorico(comSaiu, AGORA).dias).toBe(22);
  });

  it('só a varredura mais recente conta (registro antigo sem marca não puxa o limite)', () => {
    const base = Array.from({ length: 12 }, (_, i) => visivel(i, i * 2));
    const velho = varrido('CLIENTE Antigo', { ultimaConversa: '2026-11-01', varridoEm: '2026-11-02T10:00:00.000Z' });
    expect(estimarLimiteHistorico([...base, velho], AGORA).dias).toBe(22);
  });

  it('marcarAusentes é puro e só marca quem tem data', () => {
    const r = marcarAusentes([varrido('A'), varrido('B', { ultimaConversa: null, rotuloData: null }), varrido('C', { saiuDoWhatsappEm: '2026-11-01T00:00:00.000Z' })], new Set(), 'X');
    expect(r.map((c) => c.nome)).toEqual(['A']);
  });
});

describe('lista "Falei e sumiu do WhatsApp"', () => {
  const sumiu = (nome: string, ultima: string, extra: Partial<ContatoVarrido> = {}): ContatoVarrido => varrido(nome, { ultimaConversa: ultima, saiuDoWhatsappEm: '2026-12-01T15:00:00.000Z', ...extra });
  const crm = {
    contatos: porId(
      contatoCrm('CLIENTE Ana Teste', { telefone: '5584999990000', fase: 'negociando', etiquetas: ['e1'] }),
      contatoCrm('CLIENTE Bia Teste', {}),
    ),
    etiquetas: [{ id: 'e1', nome: 'Atacado', cor: '#00a884' }],
  };
  const contatos = [sumiu('CLIENTE Ana Teste', '2026-10-10'), sumiu('CLIENTE Bia Teste', '2026-09-20'), varrido('CLIENTE Caio Teste'), sumiu('Grupo Teste', '2026-09-01', { pareceGrupo: true })];

  it('só entra quem saiu (grupo e quem está visível ficam de fora); traz dias, etiqueta, fase e se há telefone', () => {
    const l = listarQuemSaiu(contatos, crm, new Set(), AGORA);
    expect(l.map((x) => x.nome)).toEqual(['CLIENTE Bia Teste', 'CLIENTE Ana Teste']);
    const ana = l.find((x) => x.nome === 'CLIENTE Ana Teste');
    expect(ana).toMatchObject({ dias: 58, ultimaConversa: '2026-10-10', podeAbrir: true, telefone: '5584999990000', faseRotulo: 'Negociando', etiquetas: [{ nome: 'Atacado' }] });
    expect(ana?.explicacao).toBeUndefined();
  });

  it('sem telefone aparece na lista com a explicação e o botão não pode abrir', () => {
    const bia = listarQuemSaiu(contatos, crm, new Set(), AGORA).find((x) => x.nome === 'CLIENTE Bia Teste');
    expect(bia).toMatchObject({ podeAbrir: false, explicacao: EXPLICACAO_SEM_TELEFONE });
    expect(bia?.telefone).toBeUndefined();
    expect(resumoSumiu(listarQuemSaiu(contatos, crm, new Set(), AGORA))).toBe('2 contatos já tiveram conversa e ela saiu do WhatsApp Web. 1 está sem telefone guardado.');
    expect(resumoSumiu([])).toBe('Ninguém saiu do WhatsApp Web por enquanto.');
  });

  it('ordena por data (mais antigo ou mais recente primeiro) ou por nome; marca quem está em "Não enviar mais"', () => {
    const l = listarQuemSaiu(contatos, crm, new Set(['cliente ana teste']), AGORA);
    expect(ordenarSumiu(l, 'recente').map((x) => x.nome)).toEqual(['CLIENTE Ana Teste', 'CLIENTE Bia Teste']);
    expect(ordenarSumiu(l, 'antigo').map((x) => x.nome)).toEqual(['CLIENTE Bia Teste', 'CLIENTE Ana Teste']);
    expect(ordenarSumiu(l, 'nome').map((x) => x.nome)).toEqual(['CLIENTE Ana Teste', 'CLIENTE Bia Teste']);
    expect(l.find((x) => x.nome === 'CLIENTE Ana Teste')?.naoEnviar).toBe(true);
  });

  it('sem CRM carregado ainda a lista funciona (todos sem telefone)', () => {
    expect(listarQuemSaiu(contatos, null, new Set(), AGORA).every((x) => !x.podeAbrir)).toBe(true);
    void dadosVazios;
  });
});

describe('autoteste: passo 9 (memória de contato)', () => {
  it('o ensaio com contatos de mentira passa e resume os contatos guardados', () => {
    const p = conferirMemoria([varrido('CLIENTE Ana Teste'), varrido('CLIENTE Bia Teste', { saiuDoWhatsappEm: '2026-12-01T15:00:00.000Z' })]);
    expect(p).toMatchObject({ id: 9, ok: true });
    expect(p.motivo).toContain('2 contato(s) guardado(s), 2 com conversa e data, 1 que saíram');
  });

  it('acusa contato marcado como "saiu" sem data', () => {
    const p = conferirMemoria([varrido('CLIENTE Ana Teste', { ultimaConversa: null, rotuloData: null, saiuDoWhatsappEm: '2026-12-01T15:00:00.000Z' })]);
    expect(p.ok).toBe(false);
    expect(p.motivo).toContain('sem data');
  });
});
