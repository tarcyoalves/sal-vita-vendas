// 0.7.90: contato <-> lead com as mesmas etiquetas de CLIENTE (caso real: a etiqueta foi marcada antes do vínculo e o popover do lead dizia "Nenhuma etiqueta").
// Só adiciona; interna nunca vai ao lead; uma vez por par contato+lead; sem chamada para quem já está alinhado. Dados fictícios.

import { describe, expect, it } from 'vitest';
import { alinharContatoComLead, alinharEmLote, planejarAlinhamento, type DepsAlinhar } from '../src/shared/alinhar-etiquetas';
import type { LeadCrm } from '../src/shared/crm-remoto';
import { CHAVES_CRM } from '../src/shared/crm-remoto';
import { dadosVazios } from '../src/shared/crm-store';
import type { DadosCrm, Etiqueta } from '../src/shared/crm-tipos';
import { garantirEtiquetaDoCrm } from '../src/shared/etiquetas-crm';
import { contato, porId } from './ajuda/fabrica';

const CATALOGO = [{ id: 7, name: 'Cliente compra muito', color: '#0288d1' }, { id: 8, name: 'Outra do CRM', color: '#ea580c' }];
const lead = (etiquetas: string[], id = 501): LeadCrm => ({ id, titulo: 'CAMPO RAÇÕES - Thainara Cliente Acreuna Go', telefone: null, etiquetas, lembreteEm: null, lembreteAtivo: false, status: 'pending', ultimoContatoEm: null, contatos: 0, convertidoEm: null, notas: '' });
const ref = { nome: 'Thainara Cliente Acreuna Go' };

function cenario(opcoes: { etiquetas: Etiqueta[]; marcadas: string[]; pendencia?: { adicionar: string[]; remover: string[] } }) {
  const c = contato(ref.nome, { etiquetas: opcoes.marcadas, ...(opcoes.pendencia ? { etiquetasPendentes: opcoes.pendencia } : {}) });
  const dados: DadosCrm = { ...dadosVazios(), etiquetas: opcoes.etiquetas, contatos: porId(c) };
  const chamadas: Array<{ adicionar?: string[]; remover?: string[] }> = [];
  const arm = new Map<string, unknown>();
  let leadAtual: LeadCrm = lead([]);
  const deps: DepsAlinhar = {
    dados: () => dados,
    repo: {
      garantirEtiquetaDoCrm: async (tag) => ({ ...garantirEtiquetaDoCrm(dados, tag) }),
      alternarEtiqueta: async (_r, id) => {
        const k = Object.values(dados.contatos)[0]!;
        const tem = k.etiquetas.includes(id);
        k.etiquetas = tem ? k.etiquetas.filter((x) => x !== id) : [...k.etiquetas, id];
        return !tem;
      },
    },
    leads: {
      alterarEtiquetas: async (_r, m) => {
        chamadas.push(m);
        leadAtual = { ...leadAtual, etiquetas: [...leadAtual.etiquetas, ...(m.adicionar ?? [])] };
        return { ok: true, lead: leadAtual, pendente: false };
      },
    },
    arm: { lerChave: async <T>(k: string) => arm.get(k) as T | undefined as never, gravarChave: async (k, v) => void arm.set(k, JSON.parse(JSON.stringify(v))) },
  };
  return { dados, deps, chamadas, arm, contato: () => Object.values(dados.contatos)[0]! };
}
const cliente: Etiqueta = { id: 'e-cli', nome: 'Cliente compra muito', cor: '#0288d1', crmId: 7 };
const interna: Etiqueta = { id: 'e-int', nome: 'SAL GRANULADO BIG BAG', cor: '#16a34a' };
const catalogo = async () => CATALOGO;

describe('caso da Thainara', () => {
  it('etiqueta de cliente marcada ANTES do vínculo: ao abrir/vincular, vai para o lead; a interna nunca vai', async () => {
    const s = cenario({ etiquetas: [interna, cliente], marcadas: ['e-int', 'e-cli'] });
    const r = await alinharContatoComLead(s.deps, ref, lead([]), catalogo);
    expect(s.chamadas).toEqual([{ adicionar: ['Cliente compra muito'] }]);
    expect(r).toMatchObject({ paraOLead: 1, paraOContato: 0, falhou: false });
    expect(r.lead?.etiquetas).toEqual(['Cliente compra muito']); // o popover "Etiquetas do lead" passa a mostrar isto
    expect(s.contato().etiquetas).toEqual(['e-int', 'e-cli']); // nada removido
  });

  it('não repete: o par contato+lead já alinhado não gera nova chamada nem consulta o catálogo', async () => {
    const s = cenario({ etiquetas: [interna, cliente], marcadas: ['e-cli'] });
    await alinharContatoComLead(s.deps, ref, lead([]), catalogo);
    let consultou = 0;
    const r = await alinharContatoComLead(s.deps, ref, lead([]), async () => { consultou += 1; return CATALOGO; });
    expect(r.pulado).toBe(true);
    expect(consultou).toBe(0);
    expect(s.chamadas).toHaveLength(1);
  });

  it('se o atendente removeu a tag do lead depois, ela não é recolocada (uma vez por par)', async () => {
    const s = cenario({ etiquetas: [cliente], marcadas: ['e-cli'] });
    await alinharContatoComLead(s.deps, ref, lead([]), catalogo);
    await alinharContatoComLead(s.deps, ref, lead([]), catalogo); // lead sem a tag de novo
    expect(s.chamadas).toHaveLength(1);
  });

  it('outro lead vinculado depois: alinha de novo (par novo)', async () => {
    const s = cenario({ etiquetas: [cliente], marcadas: ['e-cli'] });
    await alinharContatoComLead(s.deps, ref, lead([], 501), catalogo);
    await alinharContatoComLead(s.deps, ref, lead([], 502), catalogo);
    expect(s.chamadas).toHaveLength(2);
  });
});

describe('lead -> contato e regras de segurança', () => {
  it('tag só no lead e que existe no catálogo volta ao contato como etiqueta de cliente; nada é removido', async () => {
    const s = cenario({ etiquetas: [interna], marcadas: ['e-int'] });
    const r = await alinharContatoComLead(s.deps, ref, lead(['Cliente compra muito']), catalogo);
    expect(r).toMatchObject({ paraOContato: 1, paraOLead: 0 });
    expect(s.chamadas).toHaveLength(0);
    const nomes = s.contato().etiquetas.map((id) => s.dados.etiquetas.find((e) => e.id === id)!);
    expect(nomes.map((e) => e.nome)).toEqual(['SAL GRANULADO BIG BAG', 'Cliente compra muito']);
    expect(nomes[1]!.crmId).toBe(7); // virou etiqueta de cliente
  });

  it('tag do lead fora do catálogo é ignorada; reservadas do CRM nunca; interna de mesmo nome não é convertida', async () => {
    const s = cenario({ etiquetas: [{ id: 'e-x', nome: 'Outra do CRM', cor: '#111111' }], marcadas: ['e-x'] });
    const p = planejarAlinhamento(s.dados, ref, ['Fora do catalogo', 'ativo', 'Email Confirmado', 'Outra do CRM'], CATALOGO);
    expect(p).toEqual({ paraOLead: [], paraOContato: [] });
  });

  it('interna não vai para o lead mesmo com o nome igual a uma tag do CRM; pendência de remoção não volta', () => {
    const s = cenario({ etiquetas: [interna, cliente], marcadas: ['e-int'], pendencia: { adicionar: [], remover: ['Cliente compra muito'] } });
    expect(planejarAlinhamento(s.dados, ref, ['Cliente compra muito'], CATALOGO)).toEqual({ paraOLead: [], paraOContato: [] });
    const s2 = cenario({ etiquetas: [interna], marcadas: ['e-int'] });
    expect(planejarAlinhamento(s2.dados, ref, [], CATALOGO).paraOLead).toEqual([]);
  });

  it('o CRM recusou: nada registrado, tenta de novo na próxima abertura', async () => {
    const s = cenario({ etiquetas: [cliente], marcadas: ['e-cli'] });
    let falhas = 0;
    s.deps.leads = { alterarEtiquetas: async () => { falhas += 1; return { ok: false, erro: { tipo: 'rede', mensagem: 'x' }, guardado: false }; } };
    expect((await alinharContatoComLead(s.deps, ref, lead([]), catalogo)).falhou).toBe(true);
    await alinharContatoComLead(s.deps, ref, lead([]), catalogo);
    expect(falhas).toBe(2);
  });
});

describe('envio da Carteira: lote', () => {
  it('alinha só os contatos com lead no cache, no máximo 30 por envio, e não repete quem já foi alinhado', async () => {
    const dados: DadosCrm = { ...dadosVazios(), etiquetas: [cliente] };
    const vinculos: Record<string, number> = {};
    const cache: Record<string, { lead: LeadCrm }> = {};
    for (let i = 1; i <= 40; i++) {
      const c = contato(`Cliente ${i} Cliente`, { etiquetas: ['e-cli'] });
      dados.contatos[c.id] = c;
      vinculos[`id:${c.id}`] = 1000 + i;
      cache[String(1000 + i)] = { lead: lead([], 1000 + i) };
    }
    const sem = contato('Sem lead Cliente', { etiquetas: ['e-cli'] });
    dados.contatos[sem.id] = sem;
    const arm = new Map<string, unknown>([[CHAVES_CRM.leads, cache]]);
    const chamadas: string[] = [];
    const deps = {
      repo: { garantirEtiquetaDoCrm: async () => cliente, alternarEtiqueta: async () => true },
      leads: { alterarEtiquetas: async (r: { contatoId?: string }) => { chamadas.push(r.contatoId ?? ''); return { ok: true as const, lead: lead(['Cliente compra muito']), pendente: false }; } },
      arm: { lerChave: async <T>(k: string) => arm.get(k) as T | undefined as never, gravarChave: async (k: string, v: unknown) => void arm.set(k, JSON.parse(JSON.stringify(v))) },
      carregar: async () => dados,
      catalogoTags: async () => ({ ok: true as const, tags: CATALOGO }),
    };
    expect(await alinharEmLote(deps as never, vinculos)).toBe(30);
    expect(chamadas).toHaveLength(30);
    expect(chamadas).not.toContain(sem.id);
    expect(await alinharEmLote(deps as never, vinculos)).toBe(10); // os 30 já alinhados não são olhados de novo
    expect(chamadas).toHaveLength(40);
    expect(await alinharEmLote(deps as never, vinculos)).toBe(0);
    expect(chamadas).toHaveLength(40);
  });
});
