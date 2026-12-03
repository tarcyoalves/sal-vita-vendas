// 0.7.79: "Recuperar etiquetas perdidas": só adiciona, casa contato por id/telefone/nome e etiqueta por id, crmId ou nome; junta vários arquivos;
// o backup completo passou a levar as anotações; os arquivos diários antigos não são sobrescritos pelo semanal nem pela cópia de proteção.
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { ARQUIVO_SEMANAL, nomeDoArquivoDeBackup } from '../src/shared/backup-automatico';
import { abrirBanco, exportarTudo } from '../src/shared/banco';
import { dadosVazios } from '../src/shared/crm-store';
import { aplicarRecuperacao, lerArquivoDeRecuperacao, preverRecuperacao, unirAnotacoes } from '../src/shared/recuperar-etiquetas';
import { nomeDaCopiaDeProtecao } from '../src/sidepanel/restaurar-crm';
import { instalarChromeFalso } from './ajuda/chrome-falso';
import { contato, porId } from './ajuda/fabrica';

const antigoCrm = (contatos: ReturnType<typeof contato>[], etiquetas: Array<{ id: string; nome: string; cor: string; crmId?: number }>, geradoEm = '2026-11-20T10:00:00Z') =>
  JSON.stringify({ app: 'vita-zap-crm', versao: 1, exportadoEm: geradoEm, contatos: porId(...contatos), etiquetas, lembretes: [], respostas: [] });

describe('recuperar etiquetas', () => {
  it('devolve a etiqueta que sumiu, achando o contato pelo nome e a etiqueta pelo NOME (ids mudaram), e nunca remove nada', () => {
    const atual = dadosVazios();
    const ana = contato('Ana Souza', { etiquetas: ['atual-1'] });
    atual.contatos[ana.id] = ana;
    atual.etiquetas = [{ id: 'atual-1', nome: 'Quente', cor: '#c62828' }, { id: 'atual-2', nome: 'Padaria', cor: '#00a884' }];
    const arq = lerArquivoDeRecuperacao('seg.json', antigoCrm([{ ...contato('Ana Souza'), id: 'outro-id', etiquetas: ['velho-9', 'velho-8'] }], [{ id: 'velho-9', nome: 'Padaria', cor: '#111111' }, { id: 'velho-8', nome: 'Atacado', cor: '#222222' }]));
    expect(arq.anotacoes).not.toBeNull();
    const prev = preverRecuperacao(atual, arq.anotacoes!);
    expect(prev).toMatchObject({ contatos: 1, etiquetas: 2, recriadas: 1 });
    expect(atual.contatos[ana.id].etiquetas).toEqual(['atual-1']); // a prévia não mexe em nada
    aplicarRecuperacao(atual, arq.anotacoes!, 5);
    const nomes = atual.contatos[ana.id].etiquetas.map((id) => atual.etiquetas.find((e) => e.id === id)?.nome);
    expect(nomes).toEqual(['Quente', 'Padaria', 'Atacado']); // nada removido; Padaria casou por nome, Atacado foi recriada
    expect(atual.etiquetas.filter((e) => e.nome === 'Padaria')).toHaveLength(1);
  });

  it('casa a etiqueta por crmId e o contato por telefone; contato que não existe mais é ignorado', () => {
    const atual = dadosVazios();
    const bruno = contato('Bruno (novo nome)', { telefone: '5584999991111' });
    atual.contatos[bruno.id] = bruno;
    atual.etiquetas = [{ id: 'loc', nome: 'Cliente Ativo (renomeada)', cor: '#00a884', crmId: 7 }];
    const fonte = lerArquivoDeRecuperacao('a.json', antigoCrm([{ ...contato('Bruno Lima'), id: 'x', telefone: '5584999991111', etiquetas: ['e7'] }, { ...contato('Fantasma'), id: 'y', etiquetas: ['e7'] }], [{ id: 'e7', nome: 'Cliente Ativo', cor: '#000000', crmId: 7 }])).anotacoes!;
    const prev = aplicarRecuperacao(atual, fonte, 1);
    expect(prev).toMatchObject({ contatos: 1, etiquetas: 1, recriadas: 0 });
    expect(atual.contatos[bruno.id].etiquetas).toEqual(['loc']);
    expect(Object.keys(atual.contatos)).toHaveLength(1);
  });

  it('une vários arquivos: o que aparecer em qualquer um conta (uma vez só)', () => {
    const a = lerArquivoDeRecuperacao('ter.json', antigoCrm([{ ...contato('Eva Prado'), id: 'e', etiquetas: ['t1'] }], [{ id: 't1', nome: 'Quente', cor: '#c62828' }])).anotacoes!;
    const b = lerArquivoDeRecuperacao('qua.json', antigoCrm([{ ...contato('Eva Prado'), id: 'e', etiquetas: ['t1', 't2'] }], [{ id: 't1', nome: 'Quente', cor: '#c62828' }, { id: 't2', nome: 'Padaria', cor: '#00a884' }])).anotacoes!;
    const atual = dadosVazios();
    const eva = contato('Eva Prado');
    atual.contatos[eva.id] = eva;
    const prev = aplicarRecuperacao(atual, unirAnotacoes([a, b]), 1);
    expect(prev.etiquetas).toBe(2);
    expect(atual.contatos[eva.id].etiquetas).toHaveLength(2);
  });

  it('arquivo sem etiquetas (backup completo antigo, ou lixo) não quebra: vem sem anotações', () => {
    expect(lerArquivoDeRecuperacao('velho.json', JSON.stringify({ formato: 'vita-zap-backup', versao: 2, geradoEm: '2026-10-01T00:00:00Z', lojas: { contatos: [] } })).anotacoes).toBeNull();
    expect(lerArquivoDeRecuperacao('lixo.json', 'não é json').anotacoes).toBeNull();
  });
});

describe('o backup completo leva as anotações do CRM (para poder recuperar depois)', () => {
  it('exportarTudo inclui contatos com etiquetas e o catálogo; o arquivo volta a servir para a recuperação', async () => {
    const ana = contato('Ana Souza', { etiquetas: ['e1'] });
    instalarChromeFalso({ 'vz.contatos': porId(ana), 'vz.etiquetas': [{ id: 'e1', nome: 'Quente', cor: '#c62828' }] });
    const db = await abrirBanco(`rec-${Math.random()}`);
    const b = await exportarTudo(db, new Date('2026-12-04T12:00:00Z'), '0.7.79');
    const lido = lerArquivoDeRecuperacao('completo.json', JSON.stringify(b));
    expect(lido.anotacoes?.etiquetas.map((e) => e.nome)).toEqual(['Quente']);
    expect(Object.values(lido.anotacoes!.contatos)[0].etiquetas).toEqual(['e1']);
  });
});

describe('os arquivos diários antigos não são sobrescritos', () => {
  it('o semanal e a cópia de proteção têm nomes que nunca coincidem com vita-zap-backup-seg/ter/qua/qui/sex/sab/dom', () => {
    const diarios = [0, 1, 2, 3, 4, 5, 6].map((d) => nomeDoArquivoDeBackup(new Date(Date.UTC(2026, 11, 7 + d, 15))));
    expect(new Set(diarios).size).toBe(7);
    expect(diarios).not.toContain(ARQUIVO_SEMANAL);
    expect(diarios).not.toContain(nomeDaCopiaDeProtecao(new Date('2026-12-04T15:00:00Z')));
    expect(nomeDaCopiaDeProtecao(new Date())).toContain('antes-de-restaurar');
  });
});

describe('nada remove etiqueta de contato por ausência no catálogo ou por falta de lead (guardas)', () => {
  it('sincronizar o catálogo do CRM sem as etiquetas locais, e mesclar um backup vazio, preservam as etiquetas dos contatos', async () => {
    const { sincronizarCatalogo } = await import('../src/shared/etiquetas-crm');
    const { mesclarDados } = await import('../src/shared/crm-importacao');
    const d = dadosVazios();
    const c = contato('Ana', { etiquetas: ['loc-1', 'loc-2', '1500'] }); // '1500' = id "falso" que não está em catálogo nenhum
    d.contatos[c.id] = c;
    d.etiquetas = [{ id: 'loc-1', nome: 'Quente', cor: '#c62828', crmId: 3 }, { id: 'loc-2', nome: 'Só local', cor: '#00a884' }];
    sincronizarCatalogo(d, [{ id: 99, name: 'Outra', color: '#123456' }]);
    const m = mesclarDados(d, {});
    expect(m.contatos[c.id].etiquetas).toEqual(['loc-1', 'loc-2', '1500']);
    expect(m.etiquetas).toHaveLength(2);
  });
});
