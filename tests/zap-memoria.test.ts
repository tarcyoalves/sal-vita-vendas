import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

// Memória Comercial Permanente (Fase 3) — testes unitários com dados 100% sintéticos.
const m = vi.hoisted(() => {
  process.env.JWT_SECRET = 'teste-jwt-secret-apenas-para-vitest-0123456789';
  return {
    fila: [] as unknown[][],
    inserts: [] as unknown[],
    conflitos: [] as unknown[],
  };
});

vi.mock('../server/db', () => {
  const q: Record<string, unknown> = {
    select: () => q,
    from: () => q,
    leftJoin: () => q,
    where: () => q,
    orderBy: () => q,
    limit: () => q,
    insert: () => q,
    values: (v: unknown) => (m.inserts.push(v), q),
    onConflictDoUpdate: (c: unknown) => (m.conflitos.push(c), q),
    returning: () => q,
    then: (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) =>
      Promise.resolve(m.fila.shift() ?? []).then(ok, ko),
  };
  return { db: q, sql: vi.fn() };
});

import { zapMemoriaRouter } from '../server/routers/zapMemoria';
import { schemasNecessarios, SO_CRM } from '../server/lib/schemasNecessarios';
import {
  classificarReativacao30d,
  consolidarFontesContato,
  DIA_MS,
  gerarAuditoriaMudancas,
  mesclarMemoriaMonotonica,
  mesmoContatoMemoria,
  normalizarChaveMemoria,
  parsearExportacaoWhatsappTxt,
  resumirMemoriaCarteira,
  sincronizarLoteInput,
} from '../server/lib/zapMemoria';

const AGORA = new Date('2026-12-11T15:00:00Z');
const diasAtras = (n: number, base = AGORA) => new Date(base.getTime() - n * DIA_MS);
const diasAdiante = (n: number, base = AGORA) => new Date(base.getTime() + n * DIA_MS);

const chamador = (role = 'user', id = 11, name = 'Atendente Sintetico') =>
  zapMemoriaRouter.createCaller({
    user: { id, email: 'sintetico@exemplo.invalid', name, role, mustChangePassword: false },
    req: { headers: {} },
    res: {},
  } as never);

beforeEach(() => {
  m.fila.length = 0;
  m.inserts.length = 0;
  m.conflitos.length = 0;
});

describe('normalizarChaveMemoria e identidade canônica', () => {
  it('normaliza telefone brasileiro para tel:<55+DDD+8dig>', () => {
    const a = normalizarChaveMemoria({ telefone: '(11) 98765-4321', nome: 'Contato Alfa' });
    const b = normalizarChaveMemoria({ telefone: '+55 11 8765-4321', nome: 'Contato Alfa Ltda' });
    expect(a?.chaveCanonica).toBe('tel:551187654321');
    expect(b?.chaveCanonica).toBe('tel:551187654321');
    expect(a && b ? mesmoContatoMemoria(a, b) : false).toBe(true);
  });

  it('usa nome_hash:<sha256> quando não há telefone válido', () => {
    const a = normalizarChaveMemoria({ telefone: '123', nome: '  Contato   Álfâ  ' });
    const b = normalizarChaveMemoria({ nome: 'contato alfa' });
    expect(a?.chaveCanonica).toMatch(/^nome_hash:[0-9a-f]{64}$/);
    expect(a?.chaveCanonica).toBe(b?.chaveCanonica);
    expect(a?.telefoneE164).toBeNull();
  });

  it('retorna null quando não há telefone nem nome nem hash', () => {
    expect(normalizarChaveMemoria({ telefone: '', nome: '   ' })).toBeNull();
  });
});

describe('mesclarMemoriaMonotonica e auditoria', () => {
  it('nunca regride datas conhecidas ao receber datas mais antigas ou ausentes', () => {
    const recente = diasAtras(5);
    const antiga = diasAtras(60);
    const base = mesclarMemoriaMonotonica(
      null,
      {
        chaveCanonica: 'tel:551180000001',
        telefoneE164: '551180000001',
        ultimaInteracaoEm: recente,
        ultimaEnviadaEm: recente,
        ultimaCompraEm: diasAtras(10),
        nivelHistorico: 'confirmado',
        origemPrincipal: 'whatsapp_export',
        confiabilidade: 95,
      },
      AGORA,
    );

    const aposRegressao = mesclarMemoriaMonotonica(
      base,
      {
        chaveCanonica: 'tel:551180000001',
        ultimaInteracaoEm: antiga,
        ultimaEnviadaEm: antiga,
        ultimaCompraEm: diasAtras(90),
        nivelHistorico: 'parcial',
        origemPrincipal: 'sistema',
        confiabilidade: 20,
      },
      AGORA,
    );

    expect(aposRegressao.ultimaInteracaoEm).toEqual(recente);
    expect(aposRegressao.ultimaEnviadaEm).toEqual(recente);
    expect(aposRegressao.ultimaCompraEm).toEqual(diasAtras(10));
    expect(aposRegressao.nivelHistorico).toBe('confirmado');
    expect(aposRegressao.confiabilidade).toBe(95);
    expect(aposRegressao.origemPrincipal).toBe('whatsapp_export');
  });

  it('mantém ultimaInteracaoEm >= max(ultimaEnviadaEm, ultimaRecebidaEm) e gera auditoria apenas do que mudou', () => {
    const t1 = diasAtras(40);
    const t2 = diasAtras(12);
    const antes = mesclarMemoriaMonotonica(
      null,
      { chaveCanonica: 'tel:551180000002', ultimaInteracaoEm: t1, ultimaEnviadaEm: t1, nivelHistorico: 'parcial' },
      AGORA,
    );
    const depois = mesclarMemoriaMonotonica(
      antes,
      { chaveCanonica: 'tel:551180000002', ultimaRecebidaEm: t2 },
      AGORA,
    );
    expect(depois.ultimaInteracaoEm).toEqual(t2);
    expect(depois.nivelHistorico).toBe('confirmado');
    const mudancas = gerarAuditoriaMudancas(antes, depois, 'whatsapp_dom', 11);
    expect(mudancas.map((c) => c.campoAlterado).sort()).toEqual([
      'nivelHistorico',
      'ultimaInteracaoEm',
      'ultimaRecebidaEm',
    ].sort());
  });
});

describe('classificarReativacao30d (7 categorias)', () => {
  const baseLimpa = {
    optOutGlobal: false,
    proximoAgendamentoEm: null,
    ultimaEnviadaEm: null,
    ultimaRecebidaEm: null,
    ultimaInteracaoEm: null,
    ultimaCampanhaEm: null,
    ultimaCompraEm: null,
    nivelHistorico: 'confirmado' as const,
  };

  it('cobre todas as 7 categorias exclusivas e sua precedência', () => {
    // 1. Opt-out global ganha de tudo
    expect(
      classificarReativacao30d(
        {
          ...baseLimpa,
          optOutGlobal: true,
          proximoAgendamentoEm: diasAdiante(3),
          ultimaInteracaoEm: diasAtras(45),
        },
        AGORA,
      ).categoria,
    ).toBe('bloqueado_opt_out');

    // 2. Agendamento futuro trava mesmo com 45d sem interação
    expect(
      classificarReativacao30d(
        {
          ...baseLimpa,
          proximoAgendamentoEm: diasAdiante(2),
          ultimaInteracaoEm: diasAtras(45),
        },
        AGORA,
      ).categoria,
    ).toBe('bloqueado_agendamento_futuro');

    // Agendamento vencido NÃO trava
    expect(
      classificarReativacao30d(
        {
          ...baseLimpa,
          proximoAgendamentoEm: diasAtras(1),
          ultimaInteracaoEm: diasAtras(45),
        },
        AGORA,
      ).categoria,
    ).toBe('elegivel_reativacao_30d');

    // 3. Cooldown próprio de 14 dias (< 14d bloqueia; >= 14d libera)
    expect(
      classificarReativacao30d(
        {
          ...baseLimpa,
          ultimoEnvioProprioEm: new Date(AGORA.getTime() - 14 * DIA_MS + 60_000),
          ultimaInteracaoEm: diasAtras(45),
        },
        AGORA,
      ).categoria,
    ).toBe('bloqueado_cooldown_14d');

    // 4. Recente (< 30d) quando envio próprio passou dos 14d mas interação tem < 30d
    expect(
      classificarReativacao30d(
        {
          ...baseLimpa,
          ultimoEnvioProprioEm: diasAtras(20),
          ultimaInteracaoEm: diasAtras(29),
        },
        AGORA,
      ).categoria,
    ).toBe('recente_menos_30d');

    // 5. Elegível 30d+ (exatamente 30d sem atividade)
    const elegivel = classificarReativacao30d(
      {
        ...baseLimpa,
        ultimoEnvioProprioEm: diasAtras(30),
        ultimaInteracaoEm: diasAtras(30),
      },
      AGORA,
    );
    expect(elegivel.categoria).toBe('elegivel_reativacao_30d');
    expect(elegivel.elegivelReativacao30d).toBe(true);

    // 6. Nunca contatado
    const nunca = classificarReativacao30d(
      { ...baseLimpa, nivelHistorico: 'nunca_contatado' },
      AGORA,
    );
    expect(nunca.categoria).toBe('nunca_contatado');
    expect(nunca.podePrimeiroContato).toBe(true);
    expect(nunca.elegivelReativacao30d).toBe(false);

    // 7. Histórico desconhecido
    expect(
      classificarReativacao30d({ ...baseLimpa, nivelHistorico: 'desconhecido' }, AGORA).categoria,
    ).toBe('historico_desconhecido');
  });

  it('preserva cooldown de 14 dias apenas próprio (envio recente de outro atendente não bloqueia)', () => {
    const res = classificarReativacao30d(
      {
        ...baseLimpa,
        ultimoEnvioProprioEm: null,
        ultimaCampanhaEm: diasAtras(3), // outro atendente enviou campanha há 3d
        ultimaInteracaoEm: diasAtras(45),
      },
      AGORA,
    );
    expect(res.categoria).toBe('elegivel_reativacao_30d');
    expect(res.elegivelReativacao30d).toBe(true);
  });
});

describe('parsearExportacaoWhatsappTxt (LGPD minimizado)', () => {
  it('extrai metadados de formatos Android e iOS e descarta 100% do corpo das mensagens', () => {
    const segredoCorpo1 = 'SEGREDO_CORPO_MENSAGEM_UNICO_9911';
    const segredoCorpo2 = 'CONFIDENCIAL_PRECIFICACAO_8822';
    const segredoMultilinha = 'CONTINUACAO_SENSIVEL_7733';
    const txt = [
      '\ufeff15/10/2026 09:10 - As mensagens e as chamadas são protegidas com a criptografia de ponta a ponta.',
      `15/10/2026, 09:15 - Contato Beta: ${segredoCorpo1}`,
      segredoMultilinha,
      `[20/10/2026, 14:32:05] \u200eAtendente Sintetico: ${segredoCorpo2}`,
      '[22/10/2026, 2:05 PM] +55 11 98888-7777: texto curto qualquer',
      '31/02/2026 10:00 - Contato Invalido: data impossivel deve ser ignorada',
    ].join('\n');

    const res = parsearExportacaoWhatsappTxt(txt, {
      nomeProprio: 'Atendente Sintetico',
      agora: AGORA,
    });

    expect(res.lgpdMinimizado).toBe(true);
    expect(res.totalMensagens).toBe(3);
    expect(res.totalEnviadas).toBe(1);
    expect(res.totalRecebidas).toBe(2);
    expect(res.linhasIgnoradas).toBe(3); // aviso sistema + continuação multilinha + data 31/02
    expect(res.ultimaEnviadaEm).toEqual(new Date('2026-10-20T17:32:05.000Z'));
    expect(res.ultimaRecebidaEm).toEqual(new Date('2026-10-22T17:05:00.000Z'));

    const serializado = JSON.stringify(res);
    expect(serializado).not.toContain(segredoCorpo1);
    expect(serializado).not.toContain(segredoCorpo2);
    expect(serializado).not.toContain(segredoMultilinha);
    expect(serializado).not.toContain('texto curto qualquer');
  });
});

describe('consolidarFontesContato e resumirMemoriaCarteira', () => {
  it('consolida tasks, fatOrders (só faturado), zapFunil, zapContatosEnviados e zapOptOuts', () => {
    const nomeHash = normalizarChaveMemoria({ nome: 'Contato Gama' })!.nomeHash!;
    const consolidado = consolidarFontesContato({
      contato: { telefone: '11912345678', nome: 'Contato Gama' },
      currentUserId: 11,
      tasks: [
        {
          id: 501,
          title: 'Contato Gama - Cidade - SP',
          phone: '11912345678',
          cnpj: '12345678000199',
          lastContactedAt: diasAtras(40),
          reminderDate: null,
          reminderEnabled: true,
          status: 'pending',
        },
      ],
      fatOrders: [
        // Pedido estimado nunca conta como compra
        {
          taskId: 501,
          cnpj: '12345678000199',
          status: 'estimado',
          faturadoEm: null,
          criadoEm: diasAtras(2).toISOString(),
        },
        // Pedido faturado conta
        {
          taskId: 501,
          cnpj: '12345678000199',
          status: 'faturado',
          faturadoEm: diasAtras(45).toISOString(),
          criadoEm: diasAtras(50).toISOString(),
        },
      ],
      zapFunil: [
        {
          telefone: '551112345678',
          nomeHash,
          responsavelUserId: 11,
          ultimaConversaEm: diasAtras(35),
          taskId: 501,
        },
      ],
      zapContatosEnviados: [
        // Outro atendente enviou há 4 dias: não ativa cooldown próprio de 14 dias!
        { telefone: '551112345678', nomeHash, userId: 99, tipo: 'campanha', enviadoEm: diasAtras(4) },
      ],
      zapOptOuts: [],
      agora: AGORA,
    });

    expect(consolidado).not.toBeNull();
    expect(consolidado!.chaveCanonica).toBe('tel:551112345678');
    expect(consolidado!.ultimaCompraEm).toEqual(diasAtras(45));
    expect(consolidado!.ultimaInteracaoEm).toEqual(diasAtras(35));
    expect(consolidado!.ultimoEnvioProprioEm).toBeNull();
    expect(consolidado!.optOutGlobal).toBe(false);
    expect(consolidado!.classificacao.categoria).toBe('elegivel_reativacao_30d');
  });

  it('resume carteira em todas as 7 categorias', () => {
    const resumo = resumirMemoriaCarteira(
      [
        { optOutGlobal: true, proximoAgendamentoEm: null, ultimaEnviadaEm: null, ultimaRecebidaEm: null, ultimaInteracaoEm: null, ultimaCampanhaEm: null, ultimaCompraEm: null, nivelHistorico: 'confirmado' },
        { optOutGlobal: false, proximoAgendamentoEm: diasAdiante(5), ultimaEnviadaEm: null, ultimaRecebidaEm: null, ultimaInteracaoEm: diasAtras(40), ultimaCampanhaEm: null, ultimaCompraEm: null, nivelHistorico: 'confirmado' },
        { optOutGlobal: false, proximoAgendamentoEm: null, ultimaEnviadaEm: diasAtras(3), ultimaRecebidaEm: null, ultimaInteracaoEm: diasAtras(3), ultimaCampanhaEm: null, ultimaCompraEm: null, nivelHistorico: 'confirmado' },
        { optOutGlobal: false, proximoAgendamentoEm: null, ultimaEnviadaEm: null, ultimaRecebidaEm: diasAtras(18), ultimaInteracaoEm: diasAtras(18), ultimaCampanhaEm: null, ultimaCompraEm: null, nivelHistorico: 'parcial' },
        { optOutGlobal: false, proximoAgendamentoEm: null, ultimaEnviadaEm: null, ultimaRecebidaEm: null, ultimaInteracaoEm: diasAtras(40), ultimaCampanhaEm: null, ultimaCompraEm: null, nivelHistorico: 'confirmado' },
        { optOutGlobal: false, proximoAgendamentoEm: null, ultimaEnviadaEm: null, ultimaRecebidaEm: null, ultimaInteracaoEm: null, ultimaCampanhaEm: null, ultimaCompraEm: null, nivelHistorico: 'nunca_contatado' },
        { optOutGlobal: false, proximoAgendamentoEm: null, ultimaEnviadaEm: null, ultimaRecebidaEm: null, ultimaInteracaoEm: null, ultimaCampanhaEm: null, ultimaCompraEm: null, nivelHistorico: 'desconhecido' },
      ],
      AGORA,
    );

    expect(resumo.totalContatos).toBe(7);
    expect(resumo.elegiveisReativacao30d).toBe(1);
    expect(resumo.bloqueadosOptOut).toBe(1);
    expect(resumo.bloqueadosAgendamento).toBe(1);
    expect(resumo.bloqueadosCooldown14d).toBe(1);
    expect(resumo.nuncaContatados).toBe(1);
    expect(resumo.historicoDesconhecido).toBe(1);
    expect(resumo.porCategoria.recente_menos_30d).toBe(1);
  });
});

describe('zapMemoriaRouter (contrato, fiação e permissões)', () => {
  it('está registrado no appRouter e mapeado em schemasNecessarios como SO_CRM', () => {
    const idx = readFileSync('server/routers/index.ts', 'utf8');
    expect(idx).toContain("import { zapMemoriaRouter } from './zapMemoria'");
    expect(idx).toMatch(/zapMemoria:\s*zapMemoriaRouter/);
    expect(
      schemasNecessarios({ metodo: 'POST', caminho: '/api/trpc/zapMemoria.sincronizarLote' }),
    ).toEqual(SO_CRM);
    expect(Object.keys(zapMemoriaRouter._def.procedures).sort()).toEqual([
      'enriquecerContatos',
      'importarMetadadosExportacao',
      'resumoCarteira',
      'sincronizarLote',
    ]);
  });

  it('recusa campos extras (como corpo de mensagem) via Zod strict', () => {
    const res = sincronizarLoteInput.safeParse({
      itens: [{ telefone: '11900000001', nome: 'Contato Teste', textoMensagem: 'nao pode existir' }],
    });
    expect(res.success).toBe(false);
  });

  it('exige autenticação e isola atendentes no resumoCarteira e enriquecerContatos', async () => {
    const anon = zapMemoriaRouter.createCaller({ user: null, req: { headers: {} }, res: {} } as never);
    await expect(anon.resumoCarteira()).rejects.toThrow();

    await expect(chamador('user', 11).resumoCarteira({ userId: 99 })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(
      chamador('user', 11).enriquecerContatos({ contatos: [{ telefone: '11900000001' }], userId: 99 }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    // Staff pode consultar outro atendente
    m.fila.push([]);
    const r = await chamador('admin', 1).resumoCarteira({ userId: 99 });
    expect(r.totalContatos).toBe(0);
  });

  it('sincronizarLote grava metadados e auditoria para o usuário da sessão', async () => {
    m.fila.push([], [{ id: 77, chaveCanonica: 'tel:551180000010' }]);
    const r = await chamador('user', 11).sincronizarLote({
      itens: [
        {
          telefone: '11980000010',
          nome: 'Contato Delta',
          ultimaRecebidaEm: diasAtras(40),
          origemPrincipal: 'whatsapp_dom',
          evento: {
            tipoEvento: 'recebida',
            ocorreuEm: diasAtras(40),
            resumoObjetivo: 'Cliente respondeu em historico DOM',
          },
        },
      ],
    });
    expect(r.ok).toBe(true);
    expect(r.gravados).toBe(1);
    expect(r.itens[0].classificacao.categoria).toBe('elegivel_reativacao_30d');
    expect(m.inserts.length).toBeGreaterThanOrEqual(2); // memoriaComercial + eventos/auditoria
  });

  it('importarMetadadosExportacao descarta texto de mensagem antes de persistir', async () => {
    const segredo = 'CORPO_PROIBIDO_BANCO_5544';
    m.fila.push([], [{ id: 88, chaveCanonica: 'tel:551180000020' }]);
    const r = await chamador('user', 11, 'Atendente Sintetico').importarMetadadosExportacao({
      conteudoTxt: `15/10/2026 10:00 - Contato Epsilon: ${segredo}`,
      contatoNome: 'Contato Epsilon',
      contatoTelefone: '11980000020',
      nomeProprio: 'Atendente Sintetico',
    });

    expect(r.ok).toBe(true);
    expect(r.lgpdMinimizado).toBe(true);
    expect(r.gravados).toBe(1);
    expect(JSON.stringify(m.inserts)).not.toContain(segredo);
  });

  it('enriquecerContatos consolida fontes do CRM e devolve classificação 30d+', async () => {
    // sellers (meusLeadsFilter), memoriaComercial, zapFunil, zapContatosEnviados, zapOptOuts, tasks, fatOrders
    m.fila.push(
      [{ name: 'Atendente Sintetico' }],
      [], // memoriaComercial
      [], // zapFunil
      [{ telefone: '551180000030', nomeHash: 'a'.repeat(64), userId: 99, tipo: 'campanha', enviadoEm: diasAtras(4) }],
      [], // zapOptOuts
      [{
        id: 700,
        title: 'Contato Zeta',
        phone: '11980000030',
        notes: null,
        cnpj: null,
        userId: 11,
        lastContactedAt: diasAtras(42),
        reminderDate: null,
        reminderEnabled: true,
        status: 'pending',
      }],
      [], // fatOrders
    );

    const r = await chamador('user', 11).enriquecerContatos({
      contatos: [{ telefone: '11980000030', nome: 'Contato Zeta' }],
    });

    expect(r.itens).toHaveLength(1);
    expect(r.itens[0].chaveCanonica).toBe('tel:551180000030');
    expect(r.itens[0].classificacao.categoria).toBe('elegivel_reativacao_30d');
    expect(r.itens[0].classificacao.elegivelReativacao30d).toBe(true);
  });
});
