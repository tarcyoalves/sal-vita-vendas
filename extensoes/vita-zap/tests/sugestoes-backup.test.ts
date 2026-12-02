// 0.7.73: as sugestões no backup (formato 2): ida e volta, backup antigo (sem o campo) continua valendo, lixo no arquivo é saneado,
// o backup automático leva as regras, e restaurar não mexe no que não está no arquivo. Dados fictícios.

import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { abrirBanco, exportarTudo, importarTudo, type Banco } from '../src/shared/banco';
import { lerBackup } from '../src/shared/exportar';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import { configSugestoesPadrao, normalizarConfigSugestoes, sugestoesDaConfig, silenciar, type ConfigSugestoes } from '../src/shared/sugestoes';
import { espelharSugestoes, restaurarSugestoes } from '../src/shared/sugestoes-backup';
import { depsDoBackup } from '../src/sidepanel/backup-automatico';
import { instalarChromeFalso, type ChromeFalso } from './ajuda/chrome-falso';

let n = 0;
const novoBanco = (): Promise<Banco> => abrirBanco(`sugestoes-backup-${Date.now()}-${(n += 1)}`);
const AGORA = new Date('2026-10-21T15:00:00Z');

const minhas = (): ConfigSugestoes => {
  const base = configSugestoesPadrao();
  const regras = base.regras.map((r) => (r.id === 'exemplo-preco' ? { ...r, ligada: true, nome: 'Meu preço' } : r));
  regras.push({ id: 'minha', nome: 'Minha regra', ligada: true, gatilho: { tipo: 'palavras', palavras: ['prazo'] }, acao: { tipo: 'etiqueta', etiqueta: 'Quente' } });
  const c = silenciar({ ...base, ligadas: true, regras, expediente: { inicio: '09:00', fim: '17:30', sabado: false, sabadoFim: '12:00' } }, 'minha', 'ana cliente', AGORA);
  return { ...c, contadores: { ...c.contadores, 'exemplo-preco': { aplicadas: 4, agoraNao: 1 } } };
};

function configNoChrome(chrome: ChromeFalso): ConfigSugestoes | undefined {
  return (chrome.dados.get('vz.config') as { sugestoes?: ConfigSugestoes } | undefined)?.sugestoes;
}

describe('backup das sugestões', () => {
  it('ida e volta: regras, interruptor, expediente, silenciadas e contadores voltam iguais em outro perfil', async () => {
    const chrome1 = instalarChromeFalso({ 'vz.config': { barraSuperior: true, sugestoes: minhas() } });
    const dbOrigem = await novoBanco();
    await espelharSugestoes(dbOrigem, new RepositorioLocal(), AGORA);
    const texto = JSON.stringify(await exportarTudo(dbOrigem, AGORA, '0.7.73'));
    expect(configNoChrome(chrome1)?.regras).toHaveLength(5);

    // outro computador: nada guardado
    const chrome2 = instalarChromeFalso();
    const dbDestino = await novoBanco();
    const lido = lerBackup(texto);
    expect(lido.ok).toBe(true);
    if (!lido.ok) return;
    await importarTudo(dbDestino, lido.backup, 'mesclar');
    await restaurarSugestoes(dbDestino, new RepositorioLocal(), lido.backup.sugestoes, 'mesclar');
    expect(configNoChrome(chrome2)).toEqual(minhas());
  });

  it('o backup leva as sugestões só se o dono já mexeu nelas (senão: null, e a restauração não toca em nada)', async () => {
    instalarChromeFalso();
    const db = await novoBanco();
    await espelharSugestoes(db, new RepositorioLocal(), AGORA);
    const b = await exportarTudo(db, AGORA, '0.7.73');
    expect(b.lojas.sugestoes).toBeNull();
    const lido = lerBackup(JSON.stringify(b));
    expect(lido.ok && lido.backup.sugestoes).toBeFalsy();
    const chrome = instalarChromeFalso({ 'vz.config': { sugestoes: minhas() } });
    await restaurarSugestoes(await novoBanco(), new RepositorioLocal(), undefined, 'substituir');
    expect(configNoChrome(chrome)).toEqual(minhas());
  });

  it('backup ANTIGO (formato 2 sem a loja "sugestoes", e formato 1) continua valendo', async () => {
    instalarChromeFalso();
    const db = await novoBanco();
    const b = JSON.parse(JSON.stringify(await exportarTudo(db, AGORA, '0.7.72')));
    delete b.lojas.sugestoes;
    const lido = lerBackup(JSON.stringify(b));
    expect(lido.ok).toBe(true);
    if (lido.ok) expect(lido.backup.sugestoes).toBeUndefined();
    const v1 = lerBackup(JSON.stringify({ formato: 'vita-zap-backup', versao: 1, exportadoEm: AGORA.toISOString(), contatos: [], campanhas: [], envios: [], naoEnviar: [], config: null }));
    expect(v1.ok).toBe(true);
  });

  it('envios de antes (sem "modo") e com "modo" atravessam o backup', async () => {
    const db = await novoBanco();
    const b = JSON.parse(JSON.stringify(await exportarTudo(db, AGORA, '0.7.73')));
    b.lojas.envios = [
      { id: 'c1:a', campanhaId: 'c1', chave: 'a', nome: 'A', enviadoEm: AGORA.toISOString(), textoConfere: true },
      { id: 'c1:b', campanhaId: 'c1', chave: 'b', nome: 'B', enviadoEm: AGORA.toISOString(), textoConfere: true, modo: 'automatico' },
    ];
    const lido = lerBackup(JSON.stringify(b));
    expect(lido.ok).toBe(true);
    if (lido.ok) expect(lido.backup.envios.map((e) => e.modo)).toEqual([undefined, 'automatico']);
  });

  it('conteúdo estranho no arquivo é saneado ao restaurar (não entra regra quebrada)', async () => {
    const chrome = instalarChromeFalso();
    const db = await novoBanco();
    const b = JSON.parse(JSON.stringify(await exportarTudo(db, AGORA, '0.7.73')));
    b.lojas.sugestoes = { ligadas: 'sim', regras: [{ id: 'x', nome: 'Quebrada', gatilho: { tipo: 'palavras', palavras: [] }, acao: { tipo: 'etapa', fase: 'novo' } }, { id: 'ok', nome: 'Boa', gatilho: { tipo: 'contato_novo' }, acao: { tipo: 'etapa', fase: 'novo' } }], silenciadas: { a: 'x', b: 5 } };
    const lido = lerBackup(JSON.stringify(b));
    expect(lido.ok).toBe(true);
    if (!lido.ok) return;
    await restaurarSugestoes(db, new RepositorioLocal(), lido.backup.sugestoes, 'substituir');
    const c = configNoChrome(chrome) as ConfigSugestoes;
    expect(c.ligadas).toBe(false);
    expect(c.regras.map((r) => r.id)).toEqual(['ok']);
    expect(c.silenciadas).toEqual({ b: 5 });
  });

  it('mesclar num computador que já tem sugestões: o que existe vence e entram as regras novas', async () => {
    const chrome = instalarChromeFalso({ 'vz.config': { sugestoes: { ...configSugestoesPadrao(), ligadas: false, regras: configSugestoesPadrao().regras.slice(0, 1) } } });
    const db = await novoBanco();
    await restaurarSugestoes(db, new RepositorioLocal(), minhas(), 'mesclar');
    const c = configNoChrome(chrome) as ConfigSugestoes;
    expect(c.ligadas).toBe(false);
    expect(c.regras.map((r) => r.id)).toEqual(['exemplo-preco', 'exemplo-novo', 'exemplo-espera', 'exemplo-ausencia', 'minha']);
    expect(c.regras[0].nome).toBe('Perguntou preço, valor ou cotação');
  });

  it('o backup automático leva as regras (as sugestões são copiadas antes de gerar o arquivo)', async () => {
    instalarChromeFalso({ 'vz.config': { sugestoes: minhas() } });
    const db = await novoBanco();
    const gerado = await depsDoBackup(db, new RepositorioLocal()).gerar(AGORA);
    expect(normalizarConfigSugestoes(gerado.lojas.sugestoes).regras.map((r) => r.id)).toContain('minha');
    // sem o repositório (compatível com quem chamava antes), segue funcionando
    const sem = await depsDoBackup(await novoBanco()).gerar(AGORA);
    expect(sem.lojas.sugestoes).toBeNull();
  });

  it('o arquivo de backup NÃO leva token nem login por causa das sugestões', async () => {
    instalarChromeFalso({ 'vz.config': { sugestoes: minhas() }, 'vz.crm.conta': { token: 'tok_FICTICIO_123' } });
    const db = await novoBanco();
    await espelharSugestoes(db, new RepositorioLocal(), AGORA);
    expect(JSON.stringify(await exportarTudo(db, AGORA, '0.7.73'))).not.toContain('tok_FICTICIO_123');
  });

  it('sugestoesDaConfig de uma configuração do CRM antiga (sem o campo) dá o padrão desligado', () => {
    expect(sugestoesDaConfig({}).ligadas).toBe(false);
    expect(sugestoesDaConfig(undefined).regras).toHaveLength(4);
  });
});
