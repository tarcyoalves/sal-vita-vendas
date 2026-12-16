// Lógica pura da ponte Hermes comercial (server/lib/hermes/puro.ts): regra ≥30 t, idempotência, notes, telefone, tags, e-mail.
import { describe, expect, it } from 'vitest';
import {
  NOTES_MAX, anexarNota, chaveIdempotencia, cnpjValido, decidirEmail, ehGrande, interacaoBodySchema, leadBodySchema, linhaEmail,
  mesclarTags, planejarTarefa, tarefaBodySchema, toneladasDosItens, validarTags,
  escolherAtendente, idsDaFila, linhaOrigem,
} from '../server/lib/hermes/puro';
import { normalizeBrPhone } from '../shared/phone';
import { phoneVariants } from '../server/lib/whatsappLead';

const AGORA = new Date('2026-12-15T12:00:00.000Z');

describe('regra das 30 t', () => {
  it('≥ 30 t ou triagem_grande → grande', () => {
    expect(ehGrande('orcamento', 30)).toBe(true);
    expect(ehGrande('orcamento', 29.9)).toBe(false);
    expect(ehGrande('follow_up', undefined)).toBe(false);
    expect(ehGrande('triagem_grande', 1)).toBe(true);
  });
  it('grande: prioridade alta, hotLead, prazo +1h, título com [≥30 t] e as toneladas', () => {
    const p = planejarTarefa({ tipo: 'orcamento', toneladas: 45 }, AGORA, 'Padaria X');
    expect(p).toMatchObject({ grande: true, priority: 'high', hotLead: true });
    expect(p.prazo.getTime() - AGORA.getTime()).toBe(3_600_000);
    expect(p.titulo.startsWith('[≥30 t]')).toBe(true);
    expect(p.titulo).toContain('45 t');
  });
  it('normal: prioridade média, prazo +24h, sem marca; prazo informado vence o padrão', () => {
    const p = planejarTarefa({ tipo: 'retorno', toneladas: 5 }, AGORA, 'Fulano');
    expect(p).toMatchObject({ grande: false, priority: 'medium', hotLead: false });
    expect(p.prazo.getTime() - AGORA.getTime()).toBe(86_400_000);
    expect(p.titulo.startsWith('[≥30 t]')).toBe(false);
    expect(planejarTarefa({ tipo: 'retorno', prazo: '2026-12-20T10:00:00Z' }, AGORA, '').prazo.toISOString()).toBe('2026-12-20T10:00:00.000Z');
  });
});

describe('idempotência e notas', () => {
  it('chave = chat_id:tipo', () => {
    expect(chaveIdempotencia('5584999990000@c.us', 'orcamento')).toBe('5584999990000@c.us:orcamento');
    expect(chaveIdempotencia('a', 'follow_up')).not.toBe(chaveIdempotencia('a', 'retorno'));
  });
  it('notas ≤ 5000: trunca as linhas mais antigas e mantém a nova inteira', () => {
    let n: string | null = null;
    for (let i = 0; i < 200; i++) n = anexarNota(n, `linha-${i}-${'x'.repeat(100)}`);
    expect(n!.length).toBeLessThanOrEqual(NOTES_MAX);
    expect(n!.endsWith(`linha-199-${'x'.repeat(100)}`)).toBe(true);
    expect(n!.includes('linha-0-')).toBe(false);
  });
  it('notas curtas só acumulam; linha gigante é cortada em 5000', () => {
    expect(anexarNota('a', 'b')).toBe('a\nb');
    expect(anexarNota(null, 'b')).toBe('b');
    expect(anexarNota('a', 'z'.repeat(9000)).length).toBe(NOTES_MAX);
  });
});

describe('telefone e validação do corpo', () => {
  it('normaliza e gera variantes (com/sem 9 e 55)', () => {
    expect(normalizeBrPhone('+55 (84) 99999-0000')).toBe('84999990000');
    expect(normalizeBrPhone('123')).toBeNull();
    const v = phoneVariants('84999990000');
    expect(v).toEqual(expect.arrayContaining(['84999990000', '8499990000', '5584999990000']));
  });
  it('/lead: limites, campos extras e telefone inválido', () => {
    const ok = { chat_id: 'c1', telefone: '(84) 99999-0000', toneladas_mes: 40 };
    expect(leadBodySchema.safeParse(ok).success).toBe(true);
    expect(leadBodySchema.safeParse({ ...ok, interesse: 'x'.repeat(301) }).success).toBe(false);
    expect(leadBodySchema.safeParse({ ...ok, uf: 'RNN' }).success).toBe(false);
    expect(leadBodySchema.safeParse({ ...ok, toneladas_mes: -1 }).success).toBe(false);
    expect(leadBodySchema.safeParse({ ...ok, chat_id: 'x'.repeat(65) }).success).toBe(false);
    expect(leadBodySchema.safeParse({ ...ok, telefone: '12' }).success).toBe(false);
    expect(leadBodySchema.safeParse({ ...ok, outro: 1 }).success).toBe(false);
    expect(leadBodySchema.safeParse({ ...ok, tags: Array(11).fill('a') }).success).toBe(false);
    expect(leadBodySchema.safeParse({ ...ok, tags: ['x'.repeat(41)] }).success).toBe(false);
  });
  it('/tarefa e /interacao: tipo, resumo ≤1000, categoria ≤40, prazo ISO', () => {
    const t = { chat_id: 'c', telefone: '84999990000', tipo: 'orcamento', resumo: 'ok' };
    expect(tarefaBodySchema.safeParse(t).success).toBe(true);
    expect(tarefaBodySchema.safeParse({ ...t, tipo: 'outro' }).success).toBe(false);
    expect(tarefaBodySchema.safeParse({ ...t, resumo: 'x'.repeat(1001) }).success).toBe(false);
    expect(tarefaBodySchema.safeParse({ ...t, prazo: 'ontem' }).success).toBe(false);
    expect(tarefaBodySchema.safeParse({ ...t, assignedTo: 'Maria' }).success).toBe(false);
    const i = { chat_id: 'c', telefone: '84999990000', resumo: 'r', categoria: 'duvida' };
    expect(interacaoBodySchema.safeParse(i).success).toBe(true);
    expect(interacaoBodySchema.safeParse({ ...i, categoria: 'x'.repeat(41) }).success).toBe(false);
  });
  it('cnpj só com 14 dígitos', () => {
    expect(cnpjValido('12.345.678/0001-90')).toBe('12345678000190');
    expect(cnpjValido('123')).toBeNull();
    expect(cnpjValido(undefined)).toBeNull();
  });
  it('toneladas dos itens = soma de pesoKg / 1000', () => {
    expect(toneladasDosItens([{ pesoKg: 25000 }, { pesoKg: 5000 }, { pesoKg: 'x' }])).toBe(30);
    expect(toneladasDosItens(null)).toBe(0);
  });
});

describe('tags: só o catálogo do CRM, sempre "hermes", merge sem remover', () => {
  const catalogo = ['cliente ativo', 'compra muito', 'compra sal moído 25 kg'];
  it('aceita as do catálogo (sem diferenciar caixa, devolve a grafia do catálogo) e rejeita as outras com motivo', () => {
    const r = validarTags(['Cliente Ativo', 'inventada', 'hermes-tarefa'], catalogo);
    expect(r.aplicar).toEqual(['hermes', 'cliente ativo']);
    expect(r.rejeitadas.map((x) => x.tag)).toEqual(['inventada', 'hermes-tarefa']);
    expect(r.rejeitadas.every((x) => x.motivo.length > 0)).toBe(true);
  });
  it('sem tags pedidas: só "hermes"', () => {
    expect(validarTags(undefined, catalogo)).toEqual({ aplicar: ['hermes'], rejeitadas: [] });
  });
  it('merge nunca remove nem duplica; as existentes ficam intactas', () => {
    const m = mesclarTags(['Compra Muito', 'vip'], ['hermes', 'compra muito', 'cliente ativo']);
    expect(m).toEqual(['Compra Muito', 'vip', 'hermes', 'cliente ativo']);
    expect(mesclarTags(null, ['hermes'])).toEqual(['hermes']);
  });
});

describe('e-mail: só com consentimento', () => {
  it('sem consentimento (ausente ou false) → ignora e avisa', () => {
    for (const c of [undefined, false]) {
      const d = decidirEmail('fulano@empresa.com.br', c, false);
      expect(d.gravar).toBe(false);
      expect((d as { aviso?: string }).aviso).toMatch(/consentimento/);
    }
  });
  it('sem e-mail → nada a fazer, sem aviso', () => {
    expect(decidirEmail(undefined, true, false)).toEqual({ gravar: false });
  });
  it('com consentimento: normaliza (minúsculas) e grava', () => {
    expect(decidirEmail(' Fulano@Empresa.com.br ', true, false)).toEqual({ gravar: true, email: 'fulano@empresa.com.br' });
  });
  it('formato inválido, domínio bloqueado e e-mail suprimido (descadastrado) → ignora', () => {
    expect(decidirEmail('sem-arroba', true, false).gravar).toBe(false);
    expect(decidirEmail('a@b', true, false).gravar).toBe(false);
    expect(decidirEmail('fulano@empresa.com.br', true, true)).toMatchObject({ gravar: false, aviso: expect.stringMatching(/descadastrado/) });
  });
  it('nota de consentimento carrega a data ISO', () => {
    expect(linhaEmail(AGORA)).toContain('e-mail coletado pelo Hermes com consentimento em 2026-12-15T12:00:00.000Z');
  });
});

describe('fila de atendentes (fila única aleatória)', () => {
  const fila = [{ nome: 'Ana', userId: 7 }, { nome: 'Bruno', userId: 0 }, { nome: 'Carla', userId: 9 }];

  it('lead que já tem atendente continua com ele (casa sem diferenciar maiúsculas)', () => {
    expect(escolherAtendente('carla', fila, () => 0)).toEqual({ nome: 'Carla', userId: 9 });
  });
  it('atendente fora do cadastro é mantido, sem login', () => {
    expect(escolherAtendente('Vendedor Antigo', fila, () => 0)).toEqual({ nome: 'Vendedor Antigo', userId: 0 });
  });
  it('sem atendente: sorteia na fila', () => {
    expect(escolherAtendente(null, fila, () => 0)?.nome).toBe('Ana');
    expect(escolherAtendente('  ', fila, () => 0.5)?.nome).toBe('Bruno');
    expect(escolherAtendente(undefined, fila, () => 0.9999)?.nome).toBe('Carla');
    expect(escolherAtendente(null, fila, () => 1)?.nome).toBe('Carla');
  });
  it('fila vazia: sem responsável', () => {
    expect(escolherAtendente(null, [], () => 0)).toBeNull();
  });
  it('sorteio usa todos da fila', () => {
    const vistos = new Set<string>();
    for (let i = 0; i < 300; i++) vistos.add(escolherAtendente(null, fila)!.nome);
    expect([...vistos].sort()).toEqual(['Ana', 'Bruno', 'Carla']);
  });
  it('HERMES_FILA_ATENDENTES aceita lista de ids e ignora lixo', () => {
    expect(idsDaFila(undefined)).toEqual([]);
    expect(idsDaFila('3, 5;5 x -1 0 8')).toEqual([3, 5, 8]);
  });
  it('linha de origem diz de onde veio o lead e quem recebeu', () => {
    expect(linhaOrigem(AGORA, 'Ana')).toBe('[2026-12-15T12:00:00.000Z] hermes/origem: lead do WhatsApp comercial (Hermes); atendente pela fila aleatória: Ana');
  });
});
