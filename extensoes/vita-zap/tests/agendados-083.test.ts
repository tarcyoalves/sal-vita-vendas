// 0.7.83: quem já tem retorno agendado no futuro sai da lista "Em negociação" (a fase NÃO muda) e vai para "Agendados"; no dia do retorno, ou se o lembrete for
// concluído/excluído, volta. Caminhos: lembrete local do Vita Zap, lembrete do lead do CRM (faixa), lembrete do CRM em cache. Dados fictícios.

import { describe, expect, it } from 'vitest';
import { contatosNaFaseComAgendados, retornosAgendados, textoVoltaEm } from '../src/shared/agendados';
import { dadosVazios } from '../src/shared/crm-store';
import type { DadosCrm, Lembrete } from '../src/shared/crm-tipos';
import { contato, porId } from './ajuda/fabrica';

const AGORA = new Date('2026-12-07T15:00:00Z');
const DIA = 86_400_000;
const bruno = contato('Bruno Apyce', { fase: 'negociando', faseDesde: '2026-12-01T12:00:00.000Z' });
const ana = contato('Ana Cliente', { fase: 'negociando', faseDesde: '2026-11-20T12:00:00.000Z' });
const lembrete = (extra: Partial<Lembrete> = {}): Lembrete => ({ id: 'l1', contatoId: bruno.id, nome: 'Bruno Apyce', venceEm: AGORA.getTime() + 7 * DIA, criadoEm: 1, status: 'pendente', ...extra });
const dados = (lembretes: Lembrete[] = []): DadosCrm => ({ ...dadosVazios(), contatos: porId(bruno, ana), lembretes });
const lista = (d: DadosCrm, fontes = {}) => contatosNaFaseComAgendados(d, 'negociando', AGORA, 20, retornosAgendados(d, AGORA.getTime(), fontes));

describe('Em negociação x retorno agendado', () => {
  it('sem retorno: todos na lista principal', () => {
    const r = lista(dados());
    expect(r.total).toBe(2);
    expect(r.agendados).toEqual([]);
  });

  it('lembrete local no futuro: sai da lista principal, vai para Agendados com a data; a fase continua Negociando', () => {
    const d = dados([lembrete()]);
    const r = lista(d);
    expect(r.total).toBe(1);
    expect(r.linhas.map((l) => l.nome)).toEqual(['Ana Cliente']);
    expect(r.agendados.map((l) => l.nome)).toEqual(['Bruno Apyce']);
    expect(textoVoltaEm(r.agendados[0]!.voltaEm)).toBe('volta em 14/12');
    expect(d.contatos[bruno.id]!.fase).toBe('negociando');
  });

  it('no dia do retorno (lembrete vencido) volta para a lista principal', () => {
    const r = lista(dados([lembrete({ venceEm: AGORA.getTime() - 60_000 })]));
    expect(r.total).toBe(2);
    expect(r.agendados).toEqual([]);
  });

  it('lembrete concluído ou já disparado volta; excluído (some da lista de lembretes) volta', () => {
    expect(lista(dados([lembrete({ status: 'concluido' })])).total).toBe(2);
    expect(lista(dados([lembrete({ status: 'disparado' })])).total).toBe(2);
    expect(lista(dados([])).total).toBe(2);
  });

  it('lembrete de OUTRO contato não esconde o Bruno', () => {
    expect(lista(dados([lembrete({ contatoId: ana.id, nome: 'Ana Cliente' })])).agendados.map((l) => l.nome)).toEqual(['Ana Cliente']);
  });

  it('lead vinculado com lembrete no futuro (Reagendar lembrete da faixa) sai; lead com lembrete vencido, desligado ou convertido não', () => {
    const vinculos = { [`id:${bruno.id}`]: 5296 };
    const lead = { id: 5296, lembreteEm: AGORA.getTime() + 7 * DIA, lembreteAtivo: true, status: 'pending', convertidoEm: null };
    expect(lista(dados(), { vinculos, leads: [lead] }).agendados.map((l) => l.nome)).toEqual(['Bruno Apyce']);
    expect(lista(dados(), { vinculos, leads: [{ ...lead, lembreteEm: AGORA.getTime() - 1 }] }).total).toBe(2);
    expect(lista(dados(), { vinculos, leads: [{ ...lead, lembreteAtivo: false }] }).total).toBe(2);
    expect(lista(dados(), { vinculos, leads: [{ ...lead, convertidoEm: 1 }] }).total).toBe(2);
    expect(lista(dados(), { leads: [lead] }).total).toBe(2); // sem vínculo, o lead não é do contato
  });

  it('lembrete do CRM em cache (id crm:...) do lead vinculado também conta', () => {
    const vinculos = { 'nome:bruno apyce': 5296 };
    const crmLembrete = lembrete({ id: `crm:5296:${AGORA.getTime() + 3 * DIA}`, contatoId: 'crm:5296', venceEm: AGORA.getTime() + 3 * DIA });
    expect(lista(dados([crmLembrete]), { vinculos }).agendados).toHaveLength(1);
    expect(lista(dados([{ ...crmLembrete, status: 'concluido' }]), { vinculos }).agendados).toHaveLength(0);
  });

  it('vários retornos: vale o mais próximo', () => {
    const d = dados([lembrete({ id: 'a', venceEm: AGORA.getTime() + 9 * DIA }), lembrete({ id: 'b', venceEm: AGORA.getTime() + 2 * DIA })]);
    expect(retornosAgendados(d, AGORA.getTime()).get(bruno.id)).toBe(AGORA.getTime() + 2 * DIA);
  });
});
