// 0.7.83: "mesma pessoa, nome mudou". Achar os pares (telefone e lead são fortes; prefixo do nome é só sugestão), juntar SÓ com o clique (cada campo), "não são a mesma
// pessoa" que persiste, o histórico no IndexedDB, backup ida e volta e o cartão "Em negociação" sem o registro antigo. Dados FICTÍCIOS.

import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { abrirBanco, exportarTudo, importarTudo, listarContatos, listarEnvios, listarNaoEnviarTodos, marcarNaoEnviar, registrarEnvio, salvarContatos, type Banco } from '../src/shared/banco';
import type { ContatoVarrido } from '../src/shared/contatos';
import { contatosNaFase } from '../src/shared/crm-clientes';
import { exportarJson, lerImportacao } from '../src/shared/crm-importacao';
import { dadosVazios, sanearDados } from '../src/shared/crm-store';
import type { Conversa, DadosCrm } from '../src/shared/crm-tipos';
import { candidatosDoContato, candidatosRepetidos, escolherFase, juntarRepetidos, recusarRepetido } from '../src/shared/duplicados';
import { lerBackup } from '../src/shared/exportar';
import { aplicarFusoesPendentes, juntarNoBanco } from '../src/shared/fusao-banco';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import { instalarChromeFalso } from './ajuda/chrome-falso';
import { contato, porId } from './ajuda/fabrica';

const AGORA = Date.parse('2026-12-07T15:00:00.000Z');
const ANTIGO = 'Bruno Apyce';
const ATUAL = 'Bruno Apyce Cliente Americana Sp';
const conv = (nome: string): Conversa => ({ chave: nome.toLowerCase(), nome, grupo: false, naoLida: false, ultimaDeMim: false, data: '2026-12-05', rotuloData: '05/12', previa: '', vistaEm: 1 } as unknown as Conversa);

function cenario(extraAntigo = {}, extraAtual = {}): DadosCrm {
  const d = dadosVazios();
  d.contatos = porId(
    contato(ANTIGO, { fase: 'negociando', faseDesde: '2026-11-20T12:00:00.000Z', etiquetas: ['e1'], notas: [{ id: 'n1', texto: 'Pediu 50 sacos', criadaEm: 10 }], ...extraAntigo }),
    contato(ATUAL, { etiquetas: ['e2'], notas: [{ id: 'n2', texto: 'Nota nova', criadaEm: 20 }], ...extraAtual }),
  );
  d.conversas = { [ATUAL.toLowerCase()]: conv(ATUAL) };
  d.lembretes = [{ id: 'l1', contatoId: `id-${'bruno-apyce'}`, nome: ANTIGO, venceEm: AGORA + 86_400_000, criadoEm: 1, status: 'pendente' }];
  return d;
}
const idAntigo = `id-bruno-apyce`;
const idAtual = `id-bruno-apyce-cliente-americana-sp`;

describe('achar os pares', () => {
  it('renomeado: um nome é o começo do outro e o curto não aparece mais na lista -> SUGESTÃO; o atual é o nome longo', () => {
    const r = candidatosRepetidos(cenario());
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ atualId: idAtual, antigoId: idAntigo, motivo: 'nome', forte: false });
    expect(candidatosDoContato(r, idAntigo)).toHaveLength(1);
  });

  it('o nome curto AINDA é conversa na lista: não é sugerido', () => {
    const d = cenario();
    d.conversas[ANTIGO.toLowerCase()] = conv(ANTIGO);
    expect(candidatosRepetidos(d)).toEqual([]);
  });

  it('sem lista lida (nenhuma conversa conhecida) o prefixo sozinho não basta', () => {
    const d = cenario();
    d.conversas = {};
    expect(candidatosRepetidos(d)).toEqual([]);
  });

  it('mesmo telefone: FORTE (mesmo que os nomes não se pareçam)', () => {
    const d = dadosVazios();
    d.contatos = porId(contato('Maria da Loja', { telefone: '5584999990000' }), contato('Maria Souza Cliente Natal Rn', { telefone: '5584999990000' }));
    expect(candidatosRepetidos(d)[0]).toMatchObject({ motivo: 'telefone', forte: true });
  });

  it('mesmo lead vinculado: FORTE; telefones diferentes desfazem a suspeita', () => {
    const d = dadosVazios();
    d.contatos = porId(contato('Zé Padaria', {}), contato('Zé Padaria Cliente Mossoró Rn', {}));
    const vinculos = { 'nome:ze padaria': 5296, 'nome:ze padaria cliente mossoro rn': 5296 };
    expect(candidatosRepetidos(d, vinculos)[0]).toMatchObject({ motivo: 'lead', forte: true });
    d.contatos = porId(contato('Zé Padaria', { telefone: '5584911110000' }), contato('Zé Padaria Cliente Mossoró Rn', { telefone: '5584922220000' }));
    expect(candidatosRepetidos(d, vinculos)).toEqual([]);
  });

  it('"não são a mesma pessoa" some do aviso e fica gravado (volta do armazenamento)', async () => {
    const d = cenario();
    recusarRepetido(d, idAtual, idAntigo);
    expect(candidatosRepetidos(d)).toEqual([]);
    const volta = sanearDados({ config: d.config });
    expect(volta.config?.naoSaoIguais).toEqual([`${idAntigo}|${idAtual}`].sort());
    expect(candidatosRepetidos({ ...cenario(), config: volta.config! })).toEqual([]);
  });
});

describe('juntar (campo por campo)', () => {
  it('leva etiquetas (união), notas (todas), lembretes (repontados), nome antigo como alias, e remove o antigo', () => {
    const d = cenario();
    const r = juntarRepetidos(d, idAtual, idAntigo, AGORA);
    expect('erro' in r).toBe(false);
    const c = d.contatos[idAtual]!;
    expect(d.contatos[idAntigo]).toBeUndefined();
    expect([...c.etiquetas].sort()).toEqual(['e1', 'e2']);
    expect(c.notas.map((n) => n.id).sort()).toEqual(['n1', 'n2']);
    expect(d.lembretes.every((l) => l.contatoId === idAtual)).toBe(true);
    expect(c.aliases).toContain('bruno apyce');
    expect(c.nome).toBe(ATUAL);
    expect(r).toMatchObject({ nomeAntigo: ANTIGO, nomeAtual: ATUAL, etiquetas: 1, notas: 1, lembretes: 1 });
  });

  it('fase: o atual sem fase HERDA a do antigo (com a data de entrada) e o funil fica sabendo (pendente, se o CRM já o conhecia)', () => {
    const d = cenario({}, { responsavel: { userId: 1, nome: 'Tarcyo', meu: true } });
    const r = juntarRepetidos(d, idAtual, idAntigo, AGORA);
    const c = d.contatos[idAtual]!;
    expect(c).toMatchObject({ fase: 'negociando', faseDesde: '2026-11-20T12:00:00.000Z' });
    expect(c.pendenteFunil).toMatchObject({ fase: 'negociando' });
    expect('erro' in r ? '' : r.fase).toContain('herdou Negociando');
  });

  it('fase: os dois têm -> vale a mais avançada; empate -> a entrada mais recente', () => {
    expect(escolherFase({ fase: 'orcamento', faseDesde: '2026-12-01T00:00:00.000Z' }, { fase: 'negociando', faseDesde: '2026-11-01T00:00:00.000Z' })).toMatchObject({ fase: 'negociando', doAntigo: true });
    expect(escolherFase({ fase: 'fechado', faseDesde: '2026-11-01T00:00:00.000Z' }, { fase: 'negociando', faseDesde: '2026-12-01T00:00:00.000Z' })).toMatchObject({ fase: 'fechado', doAntigo: false });
    expect(escolherFase({ fase: 'negociando', faseDesde: '2026-11-01T00:00:00.000Z' }, { fase: 'negociando', faseDesde: '2026-12-01T00:00:00.000Z' })).toMatchObject({ fase: 'negociando', doAntigo: false });
    const d = cenario({ fase: 'negociando' }, { fase: 'orcamento', faseDesde: '2026-12-01T00:00:00.000Z' });
    juntarRepetidos(d, idAtual, idAntigo, AGORA);
    expect(d.contatos[idAtual]!.fase).toBe('negociando');
  });

  it('telefone: herda se faltava; não sobrescreve o que o atual já tem', () => {
    const d1 = cenario({ telefone: '5584999990000', telefoneOrigem: 'manual' });
    expect(juntarRepetidos(d1, idAtual, idAntigo, AGORA)).toMatchObject({ telefone: 'herdado' });
    expect(d1.contatos[idAtual]).toMatchObject({ telefone: '5584999990000', telefoneOrigem: 'manual' });
    const d2 = cenario({ telefone: '5584999990000' }, { telefone: '5584977770000' });
    expect(juntarRepetidos(d2, idAtual, idAntigo, AGORA)).toMatchObject({ telefone: 'ja-tinha' });
    expect(d2.contatos[idAtual]!.telefone).toBe('5584977770000');
  });

  it('o cartão "Em negociação" e o Funil não mostram mais o registro antigo; o atual aparece uma vez', () => {
    const d = cenario();
    expect(contatosNaFase(d, 'negociando', new Date(AGORA)).linhas.map((l) => l.nome)).toEqual([ANTIGO]);
    juntarRepetidos(d, idAtual, idAntigo, AGORA);
    expect(contatosNaFase(d, 'negociando', new Date(AGORA)).linhas.map((l) => l.nome)).toEqual([ATUAL]);
  });

  it('o contato inexistente dá erro e nada muda', () => {
    const d = cenario();
    expect(juntarRepetidos(d, idAtual, 'nao-existe', AGORA)).toEqual({ erro: 'Contato não encontrado.' });
    expect(Object.keys(d.contatos)).toHaveLength(2);
  });
});

describe('repositório: só grava ao clique, move o vínculo e deixa o aviso do histórico', () => {
  it('juntarRepetidos grava o CRM da extensão, passa o vínculo do id antigo para o atual e registra a fusão pendente', async () => {
    const d = cenario();
    const chrome = instalarChromeFalso({ 'vz.contatos': d.contatos, 'vz.conversas': d.conversas, 'vz.lembretes': d.lembretes, 'vz.crm.vinculos': { [`id:${idAntigo}`]: 5296, 'nome:bruno apyce': 5296 } });
    const repo = new RepositorioLocal(() => AGORA);
    expect(Object.keys(chrome.dados.get('vz.contatos') as object)).toHaveLength(2); // nada foi juntado sozinho
    const r = await repo.juntarRepetidos(idAtual, idAntigo);
    expect('erro' in r).toBe(false);
    expect(Object.keys(chrome.dados.get('vz.contatos') as object)).toEqual([idAtual]);
    expect(chrome.dados.get('vz.crm.vinculos')).toEqual({ [`id:${idAtual}`]: 5296, 'nome:bruno apyce': 5296 });
    expect(chrome.dados.get('vz.fusoes')).toEqual([{ antigo: ANTIGO, atual: ATUAL, em: AGORA }]);
    await repo.recusarRepetido('a', 'b');
    expect((chrome.dados.get('vz.config') as { naoSaoIguais: string[] }).naoSaoIguais).toEqual(['a|b']);
  });
});

describe('histórico no IndexedDB', () => {
  let db: Banco;
  let n = 0;
  const varrido = (nome: string, extra: Partial<ContatoVarrido> = {}): ContatoVarrido => ({ chave: nome.toLowerCase(), nome, rotuloData: '10/10/2026', ultimaConversa: '2026-10-10', revisarData: null, soNumero: false, pareceGrupo: false, temConversa: true, ultimaDeMim: true, duplicado: false, varridoEm: '2026-10-11T12:00:00.000Z', ...extra });
  beforeEach(async () => {
    db = await abrirBanco(`fusao-${Date.now()}-${(n += 1)}`);
    await salvarContatos(db, [varrido(ANTIGO, { primeiraConversa: '2026-08-01', ultimaConversa: '2026-09-01' }), varrido(ATUAL, { primeiraConversa: '2026-09-10', ultimaConversa: '2026-12-05' })]);
    await registrarEnvio(db, { campanhaId: 'c1', chave: ANTIGO.toLowerCase(), nome: ANTIGO, enviadoEm: '2026-11-01T12:00:00.000Z', textoConfere: true });
    await registrarEnvio(db, { campanhaId: 'c2', chave: ATUAL.toLowerCase(), nome: ATUAL, enviadoEm: '2026-11-02T12:00:00.000Z', textoConfere: true });
    await registrarEnvio(db, { campanhaId: 'c2', chave: ANTIGO.toLowerCase(), nome: ANTIGO, enviadoEm: '2026-11-02T12:00:00.000Z', textoConfere: true });
    await marcarNaoEnviar(db, { chave: ANTIGO.toLowerCase(), nome: ANTIGO, desde: '2026-10-01T12:00:00.000Z', motivo: 'pediu para parar' });
    await marcarNaoEnviar(db, { chave: ATUAL.toLowerCase(), nome: ATUAL, desde: '2026-12-01T12:00:00.000Z', motivo: 'pausa', ate: '2026-12-30T02:59:59.999Z' });
  });

  it('junta a memória (primeira = a mais velha, última = a mais nova), os envios (sem contar a mesma campanha duas vezes) e o "não enviar mais" (o definitivo vence a pausa)', async () => {
    const r = await juntarNoBanco(db, ANTIGO, ATUAL);
    expect(r).toEqual({ envios: 1, naoEnviar: true, memoria: true });
    const contatos = await listarContatos(db);
    expect(contatos.map((c) => c.nome)).toEqual([ATUAL]);
    expect(contatos[0]).toMatchObject({ primeiraConversa: '2026-08-01', ultimaConversa: '2026-12-05' });
    const envios = await listarEnvios(db);
    expect(envios.every((e) => e.chave === ATUAL.toLowerCase())).toBe(true);
    expect(envios.map((e) => e.campanhaId).sort()).toEqual(['c1', 'c2']);
    const nao = await listarNaoEnviarTodos(db);
    expect(nao).toHaveLength(1);
    expect(nao[0]).toMatchObject({ chave: ATUAL.toLowerCase(), nome: ATUAL, motivo: 'pediu para parar' });
    expect(nao[0]!.ate).toBeUndefined(); // definitivo
  });

  it('aplicarFusoesPendentes aplica o aviso deixado pelo repositório e o limpa', async () => {
    const guardado: Record<string, unknown> = { 'vz.fusoes': [{ antigo: ANTIGO, atual: ATUAL, em: AGORA }] };
    const repo = { lerChave: async (k: string) => guardado[k], gravarChave: async (k: string, v: unknown) => void (guardado[k] = v), limparChaves: async () => undefined };
    expect(await aplicarFusoesPendentes(repo as never, db)).toBe(1);
    expect(guardado['vz.fusoes']).toEqual([]);
    expect((await listarContatos(db)).map((c) => c.nome)).toEqual([ATUAL]);
  });

  it('backup ida e volta DEPOIS da fusão: só o registro atual volta', async () => {
    await juntarNoBanco(db, ANTIGO, ATUAL);
    const arquivo = await exportarTudo(db, new Date(AGORA), '0.7.83');
    const lido = lerBackup(JSON.stringify(arquivo));
    expect(lido.ok).toBe(true);
    if (!lido.ok) return;
    const outro = await abrirBanco(`fusao-volta-${Date.now()}-${(n += 1)}`);
    await importarTudo(outro, lido.backup, 'substituir');
    expect((await listarContatos(outro)).map((c) => c.nome)).toEqual([ATUAL]);
    expect((await listarEnvios(outro)).every((e) => e.chave === ATUAL.toLowerCase())).toBe(true);
    expect((await listarNaoEnviarTodos(outro)).map((x) => x.chave)).toEqual([ATUAL.toLowerCase()]);
  });

  it('exportar/importar dados do CRM depois da fusão: o antigo não volta', () => {
    const d = cenario();
    juntarRepetidos(d, idAtual, idAntigo, AGORA);
    const lido = lerImportacao(exportarJson(d, new Date(AGORA)));
    expect(lido.ok && Object.values(lido.dados.contatos ?? {}).map((c) => c.nome)).toEqual([ATUAL]);
  });
});
