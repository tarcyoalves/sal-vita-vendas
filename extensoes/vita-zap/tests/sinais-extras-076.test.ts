// 0.7.76: sinais extras de "já falei com este contato" SEM abrir conversa, "a conferir" no lugar de "fora", e a Triagem
// ("cliente esperando" x "nunca falou"). Dados fictícios; nenhuma rede, nenhum WhatsApp.

import { describe, expect, it, vi } from 'vitest';
import type { ContatoVarrido } from '../src/shared/contatos';
import { CHAVES_CRM } from '../src/shared/crm-remoto';
import type { ConversaMinha } from '../src/shared/conversa-minha';
import {
  avaliarContato,
  ehMotivoAConferir,
  ehMotivoSemMensagemMinha,
  falouComOContato,
  FILTROS_PADRAO,
  MOTIVO_A_CONFERIR,
  MOTIVO_SEM_MENSAGEM_MINHA,
  relacaoComOContato,
  sinaisExtras,
  type ContextoFiltro,
  type Filtros,
} from '../src/shared/filtros';
import { chavesComLeadNoCrm, lerFontesDeLead, SEM_FONTES_DE_LEAD } from '../src/shared/sinais-lead';
import { CONFIG_TRIAGEM_PADRAO, triar, type ContextoTriagem } from '../src/shared/triagem';

const AGORA = new Date('2026-12-02T15:00:00Z');
const DIA = 86_400_000;

const cv = (nome: string, extra: Partial<ContatoVarrido> = {}): ContatoVarrido => ({
  chave: nome.toLowerCase(), nome, rotuloData: 'x', ultimaConversa: '2026-11-28', revisarData: null, soNumero: false, pareceGrupo: false, temConversa: true, ultimaDeMim: false, duplicado: false, varridoEm: AGORA.toISOString(), ...extra,
});
const ctx = (extra: Partial<ContextoFiltro> = {}): ContextoFiltro => ({ agora: AGORA, naoEnviar: new Set(), ultimoEnvioPorChave: new Map(), ...extra });
const so: Filtros = { ...FILTROS_PADRAO, soComMensagemMinha: true };
const conferida = (c: ContatoVarrido, temMensagemMinha: boolean, conferidoEm: string): ConversaMinha => ({ chave: c.chave, temMensagemMinha, conferidoEm });

describe('"a lista não mostra mensagem sua" agora é REVISAR com o motivo "a conferir"', () => {
  it('sem nenhum sinal e com o cliente por último: revisar, motivo "a conferir"', () => {
    const d = avaliarContato(cv('Ana Cliente'), so, ctx());
    expect(d).toEqual({ situacao: 'revisar', motivo: MOTIVO_A_CONFERIR });
    expect(MOTIVO_A_CONFERIR.startsWith('a conferir')).toBe(true);
    expect(ehMotivoAConferir(d.motivo)).toBe(true);
    expect(ehMotivoSemMensagemMinha(d.motivo)).toBe(true);
    expect(MOTIVO_A_CONFERIR).toBe(MOTIVO_SEM_MENSAGEM_MINHA);
  });

  it('conferência NEGATIVA válida (menos de 30 dias) continua FORA, com a data', () => {
    const c = cv('Bia Cliente');
    const d = avaliarContato(c, so, ctx({ conversaMinhaPorChave: new Map([[c.chave, conferida(c, false, '2026-11-20T12:00:00.000Z')]]) }));
    expect(d).toEqual({ situacao: 'excluido', motivo: 'conferido na conversa em 20/11: nenhuma mensagem sua' });
  });

  it('conferência negativa com 30 dias ou mais expira: volta a "a conferir"', () => {
    const c = cv('Caio Cliente');
    const d = avaliarContato(c, so, ctx({ conversaMinhaPorChave: new Map([[c.chave, conferida(c, false, '2026-10-30T12:00:00.000Z')]]) }));
    expect(d).toEqual({ situacao: 'revisar', motivo: MOTIVO_A_CONFERIR });
  });

  it('a negativa válida vale mais que lead no CRM e que contato da equipe (observação direta x indício)', () => {
    const c = cv('Duda Cliente');
    const d = avaliarContato(c, so, ctx({
      conversaMinhaPorChave: new Map([[c.chave, conferida(c, false, '2026-11-25T12:00:00.000Z')]]),
      leadNoCrmPorChave: new Set([c.chave]),
      contatadoPelaEquipePorChave: new Map([[c.chave, '2026-11-01T00:00:00.000Z']]),
    }));
    expect(d.situacao).toBe('excluido');
  });

  it('duplicado e prévia desconhecida mantêm o motivo de sempre (não viram "a conferir")', () => {
    expect(avaliarContato(cv('Eli Cliente', { duplicado: true }), so, ctx())).toEqual({ situacao: 'revisar', motivo: 'mais de uma conversa com este nome' });
    expect(avaliarContato(cv('Fabi Cliente', { ultimaDeMim: null }), so, ctx()).motivo).toBe('sinal de conversa sua desconhecido — varra de novo');
  });
});

describe('sinais extras (entra SEM abrir conversa) e o motivo de cada um', () => {
  it('lead no CRM casado por telefone: entra, "entrou: tem lead no CRM"', () => {
    const c = cv('Gil Cliente');
    const d = avaliarContato(c, so, ctx({ leadNoCrmPorChave: new Set([c.chave]) }));
    expect(d.situacao).toBe('incluido');
    expect(d.motivo).toContain('entrou: tem lead no CRM');
    expect(falouComOContato(c, ctx({ leadNoCrmPorChave: new Set([c.chave]) }))).toBe(true);
  });

  it('contato da equipe: entra, "entrou: contatado pela equipe"', () => {
    const c = cv('Hana Cliente');
    const d = avaliarContato(c, so, ctx({ contatadoPelaEquipePorChave: new Map([[c.chave, '2026-09-01T00:00:00.000Z']]) }));
    expect(d.situacao).toBe('incluido');
    expect(d.motivo).toContain('entrou: contatado pela equipe');
  });

  it('conferência positiva anterior é PERMANENTE (mesmo com mais de um ano) e diz a data: "entrou: conferido na conversa em 02/12"', () => {
    const c = cv('Ivo Cliente');
    const velha = conferida(c, true, '2025-12-02T12:00:00.000Z');
    const d = avaliarContato(c, so, ctx({ conversaMinhaPorChave: new Map([[c.chave, velha]]) }));
    expect(d.situacao).toBe('incluido');
    expect(d.motivo).toContain('entrou: conferido na conversa em 02/12');
  });

  it('com mais de um sinal extra, todos aparecem; com sinal "de casa" (✓✓) o motivo não repete "entrou"', () => {
    const c = cv('Jaci Cliente');
    expect(sinaisExtras(c, ctx({ leadNoCrmPorChave: new Set([c.chave]), contatadoPelaEquipePorChave: new Map([[c.chave, 'x']]) }))).toEqual(['tem lead no CRM', 'contatado pela equipe']);
    const meu = cv('Kai Cliente', { ultimaDeMim: true });
    expect(avaliarContato(meu, so, ctx({ leadNoCrmPorChave: new Set([meu.chave]) })).motivo).not.toContain('entrou:');
  });

  it('sem "só conversa minha" nada muda (os sinais só valem para esse filtro)', () => {
    expect(avaliarContato(cv('Lia Cliente'), FILTROS_PADRAO, ctx()).situacao).toBe('incluido');
  });
});

describe('lead por TELEFONE conta; por NOME não conta (sem chamar o CRM)', () => {
  const contatos = [cv('Ana Cliente'), cv('Bia Cliente'), cv('Caio Cliente'), cv('Duda Cliente')];
  const tel = new Map([['ana cliente', '5584991112222'], ['bia cliente', '5584993334444'], ['caio cliente', '5584995556666']]);

  it('o telefone do lead (formato do CRM, sem DDI e com o 9) casa com o telefone conhecido do contato', () => {
    const r = chavesComLeadNoCrm(contatos, tel, undefined, { telefones: ['84991112222', null, undefined], vinculos: {} });
    expect([...r]).toEqual(['ana cliente']);
  });

  it('lead com o MESMO NOME e outro telefone (ou sem telefone) NÃO conta', () => {
    const r = chavesComLeadNoCrm(contatos, tel, undefined, { telefones: ['84990000000', null], vinculos: { 'nome:duda cliente': 7, 'nome:bia cliente': 8 } });
    expect([...r]).toEqual([]);
  });

  it('vínculo gravado por telefone ou por id do contato conta; vínculo "nome:" não', () => {
    const r = chavesComLeadNoCrm(contatos, tel, new Map([['duda cliente', 'id-duda']]), { telefones: [], vinculos: { 'tel:558493334444': 11, 'id:id-duda': 12, 'nome:caio cliente': 13 } });
    expect([...r].sort()).toEqual(['bia cliente', 'duda cliente']);
  });

  it('lerFontesDeLead só LÊ o que já está guardado: leads vistos, lembretes, Acompanhar, agendamentos, a consulta da triagem e os vínculos', async () => {
    const guardado: Record<string, unknown> = {
      [CHAVES_CRM.conta]: { usuario: { id: 1 } },
      [CHAVES_CRM.leads]: { '5': { lead: { telefone: '84991112222' }, em: 1 } },
      [CHAVES_CRM.lembretes]: { itens: [{ telefone: '84993334444' }] },
      [CHAVES_CRM.acompanhando]: { leads: [{ telefone: '84995556666' }] },
      [CHAVES_CRM.agendamentos]: { itens: [{ telefone: '84997778888' }] },
      [CHAVES_CRM.vinculos]: { 'tel:1': 3 },
    };
    const lerChave = vi.fn(async (k: string) => guardado[k] as never);
    const f = await lerFontesDeLead({ lerChave }, { itens: [{ taskId: 1, titulo: 'x', telefone: '84999990000', venceEm: 1, situacao: 'futuro' }] });
    expect([...f.telefones].sort()).toEqual(['84991112222', '84993334444', '84995556666', '84997778888', '84999990000']);
    expect(f.vinculos).toEqual({ 'tel:1': 3 });
    expect(lerChave.mock.calls.every(([k]) => String(k).startsWith('vz.crm.'))).toBe(true);
  });

  it('sem login (cache pode ser de outro usuário): nenhuma fonte vale', async () => {
    const lerChave = vi.fn(async (k: string) => (k === CHAVES_CRM.conta ? undefined : { x: 1 }) as never);
    expect(await lerFontesDeLead({ lerChave })).toEqual(SEM_FONTES_DE_LEAD);
    expect(lerChave).toHaveBeenCalledTimes(1);
  });
});

describe('relação com o contato e a Triagem ("cliente esperando" x "nunca falou")', () => {
  const tctx = (extra: Partial<ContextoTriagem> = {}): ContextoTriagem => ({ agora: AGORA, config: CONFIG_TRIAGEM_PADRAO, naoEnviar: [], dadosCrm: { contatos: {}, lembretes: [] }, crm: null, vinculos: {}, ...extra });

  it('ja-falei (qualquer sinal), nunca-falei (conferido sem mensagem sua, válido) e a-conferir', () => {
    const a = cv('Ana'), b = cv('Bia'), c = cv('Caio'), d = cv('Duda');
    const x = ctx({
      leadNoCrmPorChave: new Set([a.chave]),
      conversaMinhaPorChave: new Map([[b.chave, conferida(b, false, '2026-11-25T12:00:00.000Z')], [d.chave, conferida(d, false, '2026-10-01T12:00:00.000Z')]]),
    });
    expect(relacaoComOContato(a, x)).toBe('ja-falei');
    expect(relacaoComOContato(b, x)).toBe('nunca-falei');
    expect(relacaoComOContato(c, x)).toBe('a-conferir');
    expect(relacaoComOContato(d, x)).toBe('a-conferir'); // a negativa expirou
  });

  it('"nunca falou" NÃO é "cliente esperando": a linha diz que você nunca falou com ele', () => {
    const b = cv('Bia', { ultimaConversa: '2026-12-01' });
    const r = triar([b], tctx({ relacaoPorChave: new Map([[b.chave, 'nunca-falei']]) }));
    expect(r.itens[0]).toMatchObject({ grupo: 'emDia', relacao: 'nunca-falei' });
    expect(r.itens[0].motivo).toContain('nunca falou');
  });

  it('"já falei" continua em "cliente esperando"; "a conferir" também, com a ressalva dita', () => {
    const a = cv('Ana', { ultimaConversa: '2026-12-01' }), c = cv('Caio', { ultimaConversa: '2026-12-01' });
    const r = triar([a, c], tctx({ relacaoPorChave: new Map([[a.chave, 'ja-falei'], [c.chave, 'a-conferir']]) }));
    const por = new Map(r.itens.map((i) => [i.nome, i]));
    expect(por.get('Ana')).toMatchObject({ grupo: 'esperando', relacao: 'ja-falei' });
    expect(por.get('Caio')).toMatchObject({ grupo: 'esperando', relacao: 'a-conferir' });
    expect(por.get('Caio')?.motivo).toContain('Ainda não conferi se você já falou');
    expect(por.get('Ana')?.motivo).not.toContain('Ainda não conferi');
  });

  it('sem os sinais (ausente), a triagem é a de sempre', () => {
    const a = cv('Ana', { ultimaConversa: '2026-12-01' });
    const r = triar([a], tctx());
    expect(r.itens[0].grupo).toBe('esperando');
    expect(r.itens[0].relacao).toBeUndefined();
  });

  it('a triagem leva até 2 etiquetas (e +N) do contato, do catálogo local', () => {
    const a = cv('Ana', { ultimaConversa: '2026-12-01' });
    const etiquetas = [{ id: 'e1', nome: 'Quente', cor: '#c62828' }, { id: 'e2', nome: 'Atacado', cor: '#0288d1' }, { id: 'e3', nome: 'Lixo', cor: '#455a64' }];
    const contatos = { c1: { id: 'c1', nome: 'Ana', aliases: ['ana'], etiquetas: ['e1', 'e2', 'e3'], notas: [], criadoEm: 1, atualizadoEm: 1 } };
    const r = triar([a], tctx({ dadosCrm: { contatos, lembretes: [], etiquetas } }));
    expect(r.itens[0].etiquetas?.map((e) => e.nome)).toEqual(['Quente', 'Atacado']);
    expect(r.itens[0].maisEtiquetas).toBe(1);
  });
});

describe('os dias: conferência "há exatamente 30 dias" expira (limite)', () => {
  it('29 dias vale; 30 não', () => {
    const c = cv('Ana');
    const em = (d: number) => new Date(AGORA.getTime() - d * DIA).toISOString();
    expect(avaliarContato(c, so, ctx({ conversaMinhaPorChave: new Map([[c.chave, conferida(c, false, em(29))]]) })).situacao).toBe('excluido');
    expect(avaliarContato(c, so, ctx({ conversaMinhaPorChave: new Map([[c.chave, conferida(c, false, em(30))]]) })).situacao).toBe('revisar');
  });
});
