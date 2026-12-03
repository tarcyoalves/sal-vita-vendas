// 0.7.80: o backup completo leva (de forma OPCIONAL e compatível) o tipo de cada etiqueta (cliente ou interna) e os contatos com envio pendente à Carteira;
// o contato guarda a foto confirmada, a recusa, a origem do telefone e o autor da nota, e tudo isso sobrevive à leitura saneada. Dados fictícios.

import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { abrirBanco, exportarTudo } from '../src/shared/banco';
import { backupDaCarteira } from '../src/shared/carteira-remoto';
import { lerBackup } from '../src/shared/exportar';
import { sanearDados } from '../src/shared/crm-store';
import { instalarChromeFalso } from './ajuda/chrome-falso';
import { contato, porId } from './ajuda/fabrica';

const etiquetas = [{ id: 'q', nome: 'Quente', cor: '#ef4444', crmId: 3 }, { id: 'i', nome: 'Pessoal', cor: '#455a64' }];

describe('backup completo: origem das etiquetas e pendências da Carteira', () => {
  it('exportarTudo leva o tipo de cada etiqueta e quem tem envio pendente (e não quem já foi confirmado)', async () => {
    instalarChromeFalso({
      'vz.etiquetas': etiquetas,
      'vz.contatos': porId(
        contato('Ana Lima', { etiquetas: ['q'] }),
        contato('Bia Souza', { etiquetas: ['q'], carteira: { enviado: { etiquetas: [3], notas: {}, taskId: null, telefone: null } } }),
        contato('Caio', { etiquetas: ['i'] }),
      ),
      'vz.crm.carteiraEstado': { sincronizadoEm: 1_790_000_000_000 },
    });
    const db = await abrirBanco(`carteira-backup-${Math.random()}`);
    const b = await exportarTudo(db, new Date('2026-12-03T15:00:00Z'), '0.7.80');
    expect(b.lojas.carteira).toEqual({
      sincronizadoEm: 1_790_000_000_000,
      etiquetas: [{ id: 'q', nome: 'Quente', origem: 'cliente', crmId: 3 }, { id: 'i', nome: 'Pessoal', origem: 'interna' }],
      pendentes: [{ contatoId: 'id-ana-lima', nome: 'Ana Lima' }],
    });
    // vai e volta pelo leitor do backup (schema opcional)
    const lido = lerBackup(JSON.stringify(b));
    expect(lido.ok).toBe(true);
    if (lido.ok) expect(lido.backup.carteira?.pendentes).toHaveLength(1);
  });

  it('backup antigo, sem a Carteira, continua valendo', async () => {
    instalarChromeFalso();
    const db = await abrirBanco(`carteira-backup-${Math.random()}`);
    const b = await exportarTudo(db, new Date('2026-12-03T15:00:00Z'), '0.7.79');
    const semCarteira = JSON.parse(JSON.stringify(b)) as { lojas: Record<string, unknown> };
    delete semCarteira.lojas.carteira;
    const lido = lerBackup(JSON.stringify(semCarteira));
    expect(lido.ok).toBe(true);
    if (lido.ok) expect(lido.backup.carteira).toBeUndefined();
  });

  it('só etiqueta interna e nada mais: nenhuma pendência (ficou só aqui)', () => {
    const d = { etiquetas, contatos: porId(contato('Caio', { etiquetas: ['i'] })) };
    expect(backupDaCarteira(d, null).pendentes).toEqual([]);
  });
});

describe('o contato guarda a Carteira e o saneamento não a perde (nem aceita lixo)', () => {
  it('foto confirmada, recusa, origem do telefone e autor da nota passam; formato inválido é descartado', () => {
    const bom = contato('Ana Lima', {
      telefone: '5584999990001',
      telefoneOrigem: 'automatico',
      notas: [{ id: 'nota-1-aaaa', texto: 'do admin', criadaEm: 1, autor: 'Admin Teste' }],
      carteira: { enviado: { etiquetas: [3, 1], notas: { 'nota-1-aaaa': 'do admin' }, taskId: 9, telefone: '5584999990001' }, recusa: { codigo: 'ja_acompanhado', motivo: 'Já é acompanhado por Bruno.', em: 5, ass: 'x', bloqueia: true } },
    });
    const ruim = contato('Bia', { telefone: '5584999990002', telefoneOrigem: 'sei-la' as never, carteira: { enviado: { etiquetas: ['a', -1, 2.5] as never, notas: 'não' as never, taskId: 'x' as never, telefone: 'abc' as never }, recusa: { codigo: '', motivo: '', em: 'z' as never, ass: 1 as never, bloqueia: 'sim' as never } } });
    const s = sanearDados({ contatos: porId(bom, ruim) });
    const a = s.contatos!['id-ana-lima']!;
    expect(a.telefoneOrigem).toBe('automatico');
    expect(a.notas[0]!.autor).toBe('Admin Teste');
    expect(a.carteira).toEqual({ ...bom.carteira, enviado: { ...bom.carteira!.enviado, etiquetas: [1, 3] } }); // os ids saem ordenados
    const b = s.contatos!['id-bia']!;
    expect(b.telefoneOrigem).toBeUndefined();
    expect(b.carteira).toEqual({ enviado: { etiquetas: [], notas: {}, taskId: null, telefone: null } });
  });
});
