// Correções de servidor da auditoria do Buscador de Clientes (28/11/2026). Nomes, telefones e CNPJs fictícios.
import { describe, it, expect } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import {
  CONTATO_REPETIDO_JANELA_MS,
  ENRICH_NOW_MAX_PENDENTES_POR_USUARIO,
  contatoHerdavel,
  contatoRepetido,
  filaEnrichNowCheia,
  telefonesProprios,
  telefonesPropriosPorContagem,
} from '../server/lib/radar/crmMatch';
import { cnpjsDeClientesAtivos } from '../server/lib/radar/clientesAtivos';
import { discardRefusal, restoreRefusal } from '../server/lib/radar/discardGuard';
import { conditionalRadarTaskInsert } from '../server/lib/radar/convertInsert';
import { hasForbiddenTerm, passesRadarMessageGuard } from '../server/lib/radar/messageDraft';
import { municipioByNomeUf, normalizeName, searchMunicipios } from '../server/lib/radar/geo';
import {
  RADAR_DISCARD_STAFF_ONLY,
  RADAR_TELEFONE_COMPARTILHADO_MIN,
  discardReasonsFor,
  type RadarPhone,
} from '../shared/radar';

const phone = (digits: string, compartilhadoPor?: number): RadarPhone => ({
  digits, formatted: digits, likelyMobile: digits.length === 11, compartilhadoPor,
});

describe('B1 — telefone compartilhado não casa com o CRM', () => {
  it('telefonesProprios descarta o número que várias empresas usam', () => {
    const ps = [phone('84999990001', RADAR_TELEFONE_COMPARTILHADO_MIN), phone('8433334444', 1), phone('84988880002')];
    expect(telefonesProprios(ps)).toEqual(['8433334444', '84988880002']);
  });

  it('telefonesPropriosPorContagem: sem contagem = próprio; no limite = compartilhado', () => {
    const c = new Map([['84999990001', 4], ['8433334444', 3]]);
    expect(telefonesPropriosPorContagem(['84999990001', '8433334444', '84977770000'], c, 4))
      .toEqual(['8433334444', '84977770000']);
  });

  it('cliente ativo: telefone de contabilidade não esconde as outras empresas, o CNPJ sim', () => {
    const convertidas = [{ cnpj: '11111111000191', phone: '84999990001' }];
    // O chamador já tirou o telefone compartilhado: a empresa vizinha fica sem telefone próprio.
    const r = cnpjsDeClientesAtivos(
      [{ cnpj: '11111111000191', phones: [] }, { cnpj: '22222222000191', phones: [] }],
      [], convertidas,
    );
    expect([...r]).toEqual(['11111111000191']);
  });

  it('cliente ativo: telefone próprio de tarefa convertida continua casando', () => {
    const r = cnpjsDeClientesAtivos([{ cnpj: '33333333000191', phones: ['84988880002'] }], [], [{ cnpj: null, phone: '(84) 98888-0002' }]);
    expect(r.has('33333333000191')).toBe(true);
  });
});

describe('B12 — clientes cadastrados entram no cálculo de cliente ativo (por telefone próprio)', () => {
  it('telefone de cliente ativo (qualquer formato) marca a empresa', () => {
    const r = cnpjsDeClientesAtivos([{ cnpj: '44444444000191', phones: ['84977770000'] }], [], [], ['(84) 97777-0000', null]);
    expect(r.has('44444444000191')).toBe(true);
  });
  it('sem telefone próprio, cliente cadastrado não marca', () => {
    expect(cnpjsDeClientesAtivos([{ cnpj: '44444444000191', phones: [] }], [], [], ['84977770000']).size).toBe(0);
  });
});

describe('B1/B6 — INSERT condicional do convert', () => {
  const base = {
    userId: 7, title: 'T', description: null, notes: 'n', email: null, tag: 'radar-cargas',
    reminderDate: new Date('2026-10-06T12:00:00Z'), lastContactedAt: null, contactCount: 0,
    assignedTo: null, cnpj: '12345678000190', phone: '84999990000', dedupePhones: ['8433334444'],
  };
  const q = (v = base) => new PgDialect().sqlToQuery(conditionalRadarTaskInsert(v));

  it('tarefa cancelada não conta como duplicata, e o CNPJ/telefone ficam agrupados', () => {
    expect(q().sql).toMatch(/WHERE status <> 'cancelled' AND \(cnpj = \$\d+ OR phone IN \(\$\d+\)\)/);
  });
  it('sem telefone próprio deduplica só por CNPJ', () => {
    const r = q({ ...base, dedupePhones: [] });
    expect(r.sql).not.toMatch(/phone IN/);
    expect(r.sql).toMatch(/status <> 'cancelled' AND \(cnpj = \$\d+\)/);
  });
});

describe('B8 — conversão só herda contato do próprio atendente', () => {
  const at = new Date('2026-11-27T12:00:00Z');
  it('contato de outro atendente não é herdável', () => {
    expect(contatoHerdavel({ contactedAt: at, contactedByUserId: 9 }, 7)).toBe(false);
  });
  it('contato do próprio atendente é herdável', () => {
    expect(contatoHerdavel({ contactedAt: at, contactedByUserId: 7 }, 7)).toBe(true);
  });
  it('sem contato ou sem ação não herda', () => {
    expect(contatoHerdavel({ contactedAt: null, contactedByUserId: null }, 7)).toBe(false);
    expect(contatoHerdavel(undefined, 7)).toBe(false);
  });
});

describe('B9 — clique repetido na janela não soma', () => {
  const t0 = new Date('2026-11-28T10:00:00Z');
  const minutos = (n: number) => new Date(t0.getTime() + n * 60_000);
  const acao = { contactedAt: t0, contactedByUserId: 7 };
  it('mesmo atendente em 5 min é repetido', () => expect(contatoRepetido(acao, 7, minutos(5))).toBe(true));
  it('depois da janela conta de novo', () => {
    expect(contatoRepetido(acao, 7, new Date(t0.getTime() + CONTATO_REPETIDO_JANELA_MS))).toBe(false);
    expect(contatoRepetido(acao, 7, minutos(11))).toBe(false);
  });
  it('outro atendente nunca é repetido (o aviso "já contatado" é justamente para ele)', () => {
    expect(contatoRepetido(acao, 8, minutos(1))).toBe(false);
  });
  it('sem contato anterior não é repetido', () => {
    expect(contatoRepetido(undefined, 7, t0)).toBe(false);
    expect(contatoRepetido({ contactedAt: null, contactedByUserId: null }, 7, t0)).toBe(false);
  });
});

describe('B13 — trava de IA por palavra inteira', () => {
  it('não bloqueia "procura", "impuro", "período"', () => {
    expect(hasForbiddenTerm('Quem procura sal para revenda fala com a gente.')).toBe(false);
    expect(hasForbiddenTerm('Nada de produto impuro por aqui.')).toBe(false);
    expect(hasForbiddenTerm('No período da carga.')).toBe(false);
  });
  it('continua bloqueando cura, puro, natural, terapêutico e flexões', () => {
    for (const t of ['A cura do problema', 'Sal puro', 'Sal pura', 'sal natural', 'efeito terapêutico', 'para curar', 'ajuda a prevenir? previne tudo', 'Saúde', 'rico em iodo', 'SAL PURO!']) {
      expect(hasForbiddenTerm(t), t).toBe(true);
    }
  });
  it('o guard completo aceita mensagem com "procura"', () => {
    const input = { bags: 400, companyName: 'Mercearia Teste', cityLabel: 'Cidade - PR', originLabel: 'Origem - PR' };
    expect(passesRadarMessageGuard('Olá! Se a loja procura sal para revenda, temos 400 sacos de 25 kg indo para Origem - PR.', input)).toBe(true);
    expect(passesRadarMessageGuard('Olá! O sal puro de 400 sacos de 25 kg vai para Origem - PR.', input)).toBe(false);
  });
});

describe('S1 — "pediu para não ser contatado"', () => {
  it('atendente vê e pode registrar o motivo', () => {
    expect(RADAR_DISCARD_STAFF_ONLY).toEqual([]);
    expect(discardReasonsFor(false).map((r) => r.key)).toContain('nao_contatar');
    expect(discardRefusal({ reason: 'nao_contatar', isStaff: false, hasOtherSellersTask: false })).toBeNull();
  });
  it('descarte de empresa de outro atendente continua recusado para atendente', () => {
    expect(discardRefusal({ reason: 'nao_contatar', isStaff: false, hasOtherSellersTask: true })).toMatch(/outro atendente/);
  });
  it('restaurar nao_contatar: gerente não; admin só com confirmação', () => {
    expect(restoreRefusal({ discardReason: 'nao_contatar', role: 'manager', confirmedNaoContatar: true })).toMatch(/Só o admin/);
    expect(restoreRefusal({ discardReason: 'nao_contatar', role: 'admin', confirmedNaoContatar: false })).toMatch(/Confirme/);
    expect(restoreRefusal({ discardReason: 'nao_contatar', role: 'admin', confirmedNaoContatar: undefined })).toMatch(/Confirme/);
    expect(restoreRefusal({ discardReason: 'nao_contatar', role: 'admin', confirmedNaoContatar: true })).toBeNull();
  });
  it('outros motivos seguem como antes (staff restaura sem confirmação)', () => {
    expect(restoreRefusal({ discardReason: 'sem_interesse', role: 'manager', confirmedNaoContatar: undefined })).toBeNull();
    expect(restoreRefusal({ discardReason: null, role: 'admin', confirmedNaoContatar: undefined })).toBeNull();
  });
});

describe('S4 — teto de "Varrer agora" pendentes por atendente', () => {
  it('bloqueia no teto, a menos que o CNPJ já esteja pendente', () => {
    expect(filaEnrichNowCheia(ENRICH_NOW_MAX_PENDENTES_POR_USUARIO - 1, false)).toBe(false);
    expect(filaEnrichNowCheia(ENRICH_NOW_MAX_PENDENTES_POR_USUARIO, false)).toBe(true);
    expect(filaEnrichNowCheia(ENRICH_NOW_MAX_PENDENTES_POR_USUARIO, true)).toBe(false);
  });
});

describe('B7 — hífen, apóstrofo e ponto na normalização de nomes', () => {
  it('normalizeName ignora pontuação e espaços repetidos', () => {
    expect(normalizeName('Mogi-Guaçu')).toBe('mogi guacu');
    expect(normalizeName("Olho d'Água")).toBe('olho d agua');
    expect(normalizeName('Olho d’Água')).toBe('olho d agua');
    expect(normalizeName('  Santa   Bárbara d. Oeste ')).toBe('santa barbara d oeste');
  });
  it('município casa com e sem hífen', () => {
    expect(municipioByNomeUf('Mogi Guaçu', 'SP')?.nome).toBe(municipioByNomeUf('Mogi-Guaçu', 'SP')?.nome);
    expect(municipioByNomeUf('Mogi Guaçu', 'SP')).toBeDefined();
  });
  it('casamentos que já existiam continuam (acento e caixa)', () => {
    expect(municipioByNomeUf('BARRACAO', 'PR')?.uf).toBe('PR');
    expect(searchMunicipios('Barracão', 'PR')).toHaveLength(1);
  });
});
