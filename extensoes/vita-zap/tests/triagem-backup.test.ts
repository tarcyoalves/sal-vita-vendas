// Triagem (0.7.75) no backup: campo OPCIONAL (backup antigo continua valendo), compatível nos dois sentidos, sem a lista do CRM.

import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { abrirBanco, exportarTudo, importarTudo, lerEstadoTriagem, salvarEstadoTriagem } from '../src/shared/banco';
import { lerBackup } from '../src/shared/exportar';
import { lerTriagemIa, type ResultadoIaContato } from '../src/shared/triagem-estado';

let n = 0;
const novoBanco = () => abrirBanco(`triagem-backup-${Date.now()}-${(n += 1)}`);
const AGORA = new Date();
const ia = lerTriagemIa({ intencao: 'Quer 10 sacos.', precisaContatoAgora: 'sim', motivo: 'Pergunta sem resposta.', acaoSugerida: 'responder' }, '2026-12-02')!;
const res = (chave: string, haMs: number): ResultadoIaContato => ({ chave, nome: chave, analisadoEm: AGORA.getTime() - haMs, estado: 'aberto', ia });

describe('backup da Triagem', () => {
  it('exporta a data da consulta e os resultados da IA; a lista de lembretes do CRM NÃO vai', async () => {
    const db = await novoBanco();
    await salvarEstadoTriagem(db, { crm: { em: 123, truncado: false, itens: [{ taskId: 1, titulo: 'Ana', telefone: '84999990000', venceEm: 5, situacao: 'futuro' }] }, situacaoCrm: 'ok', tentativaCrmEm: 123, ia: { ana: res('ana', 1000) } });
    const b = await exportarTudo(db, AGORA, '0.7.75');
    expect(b.lojas.triagem).toMatchObject({ consultaEm: 123, ia: [{ chave: 'ana', estado: 'aberto' }] });
    const texto = JSON.stringify(b);
    expect(texto).not.toContain('84999990000');
    expect(texto).not.toContain('"itens"');
  });

  it('backup ANTIGO (sem o campo) continua valendo e a importação não toca nos resultados guardados', async () => {
    const origem = await novoBanco();
    const b = JSON.parse(JSON.stringify(await exportarTudo(origem, AGORA, '0.7.74'))) as { lojas: Record<string, unknown> };
    delete b.lojas.triagem;
    const lido = lerBackup(JSON.stringify(b));
    expect(lido.ok).toBe(true);
    if (!lido.ok) return;
    expect(lido.backup.triagem).toBeUndefined();
    const destino = await novoBanco();
    await salvarEstadoTriagem(destino, { crm: null, situacaoCrm: 'nunca', tentativaCrmEm: null, ia: { bia: res('bia', 500) } });
    await importarTudo(destino, lido.backup, 'substituir');
    expect(Object.keys((await lerEstadoTriagem(destino)).ia)).toEqual(['bia']);
  });

  it('restaura em outro perfil: mesclar mantém o mais recente de cada contato; substituir troca; lixo no campo não derruba', async () => {
    const origem = await novoBanco();
    await salvarEstadoTriagem(origem, { crm: null, situacaoCrm: 'nunca', tentativaCrmEm: null, ia: { ana: res('ana', 100), caio: res('caio', 100) } });
    const lido = lerBackup(JSON.stringify(await exportarTudo(origem, AGORA, '0.7.75')));
    expect(lido.ok).toBe(true);
    if (!lido.ok) return;

    const destino = await novoBanco();
    await salvarEstadoTriagem(destino, { crm: null, situacaoCrm: 'nunca', tentativaCrmEm: null, ia: { ana: res('ana', 5000), bia: res('bia', 500) } });
    await importarTudo(destino, lido.backup, 'mesclar');
    const e = await lerEstadoTriagem(destino);
    expect(Object.keys(e.ia).sort()).toEqual(['ana', 'bia', 'caio']);
    expect(e.ia.ana.analisadoEm).toBe(AGORA.getTime() - 100);
    await importarTudo(destino, lido.backup, 'substituir');
    expect(Object.keys((await lerEstadoTriagem(destino)).ia).sort()).toEqual(['ana', 'caio']);

    const sujo = JSON.parse(JSON.stringify(await exportarTudo(origem, AGORA, '0.7.75'))) as { lojas: { triagem: unknown } };
    sujo.lojas.triagem = { consultaEm: 'x', ia: [1, 'x', null, { chave: 'z' }, { chave: 'ok', nome: 'ok', analisadoEm: AGORA.getTime(), estado: 'aberto', ia: { precisaContatoAgora: 'quem sabe' } }] };
    const l2 = lerBackup(JSON.stringify(sujo));
    expect(l2.ok).toBe(true);
    if (!l2.ok) return;
    const d2 = await novoBanco();
    await importarTudo(d2, l2.backup, 'mesclar');
    expect((await lerEstadoTriagem(d2)).ia).toEqual({});
  });

  it('resultados com mais de 7 dias não voltam do backup', async () => {
    const origem = await novoBanco();
    await salvarEstadoTriagem(origem, { crm: null, situacaoCrm: 'nunca', tentativaCrmEm: null, ia: { velho: res('velho', 1000) } });
    const lido = lerBackup(JSON.stringify(await exportarTudo(origem, AGORA, '0.7.75')));
    if (!lido.ok) throw new Error('backup inválido');
    const destino = await novoBanco();
    await importarTudo(destino, { ...lido.backup, triagem: { consultaEm: null, ia: [res('velho', 8 * 86_400_000)] } }, 'mesclar');
    expect((await lerEstadoTriagem(destino)).ia).toEqual({});
  });
});
