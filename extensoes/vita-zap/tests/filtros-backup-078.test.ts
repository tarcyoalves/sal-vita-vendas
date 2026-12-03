// 0.7.78: os filtros novos sobrevivem ao backup (ida e volta); backup antigo, sem eles, continua valendo; valor fora do formato é recusado.
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { abrirBanco, exportarTudo, importarTudo, listarCampanhas, salvarCampanha } from '../src/shared/banco';
import type { Campanha } from '../src/shared/campanha';
import { lerBackup } from '../src/shared/exportar';
import { FILTROS_PADRAO } from '../src/shared/filtros';

const AGORA = new Date('2026-12-03T15:00:00Z');
let n = 0;
const campanha = (filtros: object): Campanha =>
  ({ id: 'c1', nome: 'Reposição', criadaEm: AGORA.toISOString(), aprovadaEm: null, termoBusca: 'CLIENTE', filtros, modelos: ['Oi'], status: 'pausada', motivoPausa: null, itens: [], problemasSeguidos: 0, ultimoEnvioEm: null, intervaloAtualSeg: null, emVoo: null }) as unknown as Campanha;
const comEnvelope = (c: unknown) => JSON.stringify({ formato: 'vita-zap-backup', versao: 1, exportadoEm: AGORA.toISOString(), contatos: [], campanhas: [c], envios: [], naoEnviar: [], config: null });

describe('backup com os filtros da 0.7.78', () => {
  it('ida e volta mantém todos os campos novos', async () => {
    const novos = {
      tagsModo: 'todas',
      tagsExcluir: ['Cliente perdido'],
      ultimaCompra: { tipo: 'mais-de', dias: 45, mostrarSemTelefone: true },
      gruposTriagem: ['sumido', 'parada'],
      campanhaAnterior: { campanhaId: 'c0', resultado: 'nao-respondeu' },
      diasSemConversaDe: 30,
      diasSemConversaAte: 90,
    };
    const origem = await abrirBanco(`bk078-${(n += 1)}`);
    await salvarCampanha(origem, campanha({ ...FILTROS_PADRAO, tags: ['Ativo', 'Atacado'], ...novos }));
    const lido = lerBackup(JSON.stringify(await exportarTudo(origem, AGORA, '0.7.78')));
    expect(lido.ok).toBe(true);
    if (!lido.ok) return;
    const destino = await abrirBanco(`bk078-${(n += 1)}`);
    await importarTudo(destino, lido.backup, 'mesclar');
    const [c] = await listarCampanhas(destino);
    expect(c.filtros).toMatchObject(novos);
    expect(c.filtros.tags).toEqual(['Ativo', 'Atacado']);
  });

  it('backup antigo (sem nenhum campo novo) é aceito e continua sem eles', () => {
    const lido = lerBackup(comEnvelope(campanha({ ...FILTROS_PADRAO, contem: ['PR'] })));
    expect(lido.ok).toBe(true);
    if (!lido.ok) return;
    const f = lido.backup.campanhas[0].filtros;
    for (const k of ['tagsModo', 'tagsExcluir', 'ultimaCompra', 'gruposTriagem', 'campanhaAnterior', 'diasSemConversaDe', 'diasSemConversaAte'] as const) expect(f[k]).toBeUndefined();
  });

  it.each([
    ['tagsModo', 'varias'],
    ['ultimaCompra', { tipo: 'ontem' }],
    ['gruposTriagem', ['inexistente']],
    ['campanhaAnterior', { campanhaId: 'c', resultado: 'talvez' }],
    ['diasSemConversaDe', 'trinta'],
  ])('%s fora do formato é recusado', (campo, valor) => {
    expect(lerBackup(comEnvelope(campanha({ ...FILTROS_PADRAO, [campo]: valor }))).ok).toBe(false);
  });
});
