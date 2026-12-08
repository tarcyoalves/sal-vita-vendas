// Base de transportadoras e motoristas do Vita Zap (contrato 0786, 08/12/2026). Lógica pura: validação, regiões, identidade,
// plano da sincronização e CSV. Base ÚNICA da empresa (todo usuário logado lê). A sincronização nunca apaga.
import { z } from 'zod';
import { neutralizarFormulaCsv } from '../../shared/csvSeguro';
import { chaveTelefone, mesmoContato } from './zapContatos';

export const TIPOS_TRANSPORTE = ['motorista', 'transportadora'] as const;
export type TipoTransporte = (typeof TIPOS_TRANSPORTE)[number];

/** Regiões do IBGE e suas UFs (contrato 0786). */
export const REGIOES_UF = {
  N: ['AC', 'AM', 'AP', 'PA', 'RO', 'RR', 'TO'],
  NE: ['AL', 'BA', 'CE', 'MA', 'PB', 'PE', 'PI', 'RN', 'SE'],
  CO: ['DF', 'GO', 'MS', 'MT'],
  SE: ['ES', 'MG', 'RJ', 'SP'],
  S: ['PR', 'RS', 'SC'],
} as const;
export type Regiao = keyof typeof REGIOES_UF;
export const NOMES_REGIAO: Record<Regiao, string> = { N: 'Norte', NE: 'Nordeste', CO: 'Centro-Oeste', SE: 'Sudeste', S: 'Sul' };
export const REGIOES = Object.keys(REGIOES_UF) as Regiao[];
export const TODAS_UFS: readonly string[] = REGIOES.flatMap((r) => REGIOES_UF[r]);

export const ufValida = (s: string): boolean => TODAS_UFS.includes(s);
export const ufsDaRegiao = (r: Regiao): readonly string[] => REGIOES_UF[r];
export const regiaoDaUf = (uf: string | null | undefined): Regiao | null => REGIOES.find((r) => (REGIOES_UF[r] as readonly string[]).includes(uf ?? '')) ?? null;

export const LIMITE_LOTE_TRANSPORTE = 200;
export const LIMITE_LISTA_PADRAO = 50;
export const LIMITE_LISTA_MAX = 100;
export const LIMITE_EXPORTACAO_TRANSPORTE = 20_000;

const uf = z.string().refine(ufValida, 'UF inválida');
const regioesUf = z.array(uf).max(27);

export const itemSincronizarInput = z
  .object({
    nomeHash: z.string().min(1).max(128),
    telefone: z.string().regex(/^\d{10,15}$/, 'telefone: só dígitos, 10 a 15').optional(),
    nome: z.string().trim().min(1).max(200),
    nomeLimpo: z.string().trim().max(120).optional(),
    tipo: z.enum(TIPOS_TRANSPORTE),
    cidade: z.string().trim().max(80).optional(),
    uf: uf.optional(),
    regioes: regioesUf,
    notas: z.string().max(2000).optional(),
    origem: z.enum(['nome', 'manual']),
  })
  .strict();
export type ItemSincronizar = z.infer<typeof itemSincronizarInput>;
export const sincronizarTransporteInput = z.object({ itens: z.array(itemSincronizarInput).min(1).max(LIMITE_LOTE_TRANSPORTE) }).strict();

const filtrosShape = {
  tipo: z.enum(TIPOS_TRANSPORTE).optional(),
  uf: uf.optional(),
  regiao: z.enum(['N', 'NE', 'CO', 'SE', 'S']).optional(),
  interesse: uf.optional(),
  busca: z.string().trim().max(80).optional(),
};
export const listarTransporteInput = z
  .object({ ...filtrosShape, cursor: z.number().int().min(0).max(1_000_000).optional(), limite: z.number().int().min(1).max(LIMITE_LISTA_MAX).optional() })
  .strict();
export const exportarTransporteInput = z.object(filtrosShape).strict().optional();
export type FiltrosTransporte = z.infer<z.ZodObject<typeof filtrosShape>>;

const textoOuNulo = (max: number) => z.string().trim().max(max).nullable().optional();
export const editarTransporteInput = z
  .object({
    id: z.number().int().positive(),
    tipo: z.enum(TIPOS_TRANSPORTE).optional(),
    nomeLimpo: textoOuNulo(120),
    cidade: textoOuNulo(80),
    uf: uf.nullable().optional(),
    regioes: regioesUf.optional(),
    notas: textoOuNulo(2000),
  })
  .strict();
export const removerTransporteInput = z.object({ id: z.number().int().positive() }).strict();

/** Lista sem repetição, na ordem das regiões do Brasil (N, NE, CO, SE, S). */
export function normalizarRegioes(lista: ReadonlyArray<string>): string[] {
  const set = new Set(lista);
  return TODAS_UFS.filter((u) => set.has(u));
}

/** Pode editar quem é staff ou quem criou o registro. */
export const podeEditarTransporte = (ator: { id: number; papel: string }, criadoPor: number | null): boolean =>
  ator.papel === 'admin' || ator.papel === 'manager' || (criadoPor !== null && criadoPor === ator.id);

// ─── Sincronização ───────────────────────────────────────────────────────────────────────────────────────────────

export interface LinhaTransporte {
  id: number;
  nomeHash: string;
  telefone: string | null;
  nome: string;
  nomeLimpo: string | null;
  tipo: string;
  cidade: string | null;
  uf: string | null;
  regioes: string[];
  notas: string | null;
  origem: string;
  editadoNoCrmEm: Date | null;
}
export interface NovoTransporte {
  nomeHash: string;
  telefone: string | null;
  nome: string;
  nomeLimpo: string | null;
  tipo: TipoTransporte;
  cidade: string | null;
  uf: string | null;
  regioes: string[];
  notas: string | null;
  origem: 'nome' | 'manual';
}
export type MudancaTransporte = Partial<Omit<NovoTransporte, 'nomeHash'>>;
export interface PlanoSincronia {
  inserir: NovoTransporte[];
  atualizar: Array<{ id: number; mudanca: MudancaTransporte }>;
}

const vazioParaNulo = (s: string | undefined | null): string | null => (s && s.trim() ? s.trim() : null);

/** Telefone do contrato (10..15 dígitos) → forma canônica da Carteira; inválido → null (a identidade passa a ser o hash do nome). */
export const telefoneCanonico = (bruto: string | undefined): string | null => chaveTelefone(bruto);

function acharExistente(ref: { telefone: string | null; nomeHash: string }, linhas: ReadonlyArray<LinhaTransporte>): LinhaTransporte | undefined {
  if (ref.telefone) {
    const porTelefone = linhas.find((l) => l.telefone === ref.telefone);
    if (porTelefone) return porTelefone;
  }
  return linhas.find((l) => mesmoContato(ref, l));
}

/**
 * Casamento por telefone OU hash do nome (mesma regra da Carteira: se os dois têm telefone, vale o telefone). Registro novo é inserido;
 * existente recebe só os campos enviados. Regras de proteção:
 *  - `regioes` vazio = "ainda não definido": nunca apaga as regiões já gravadas;
 *  - depois de editado no CRM (`editadoNoCrmEm`), `regioes` e `notas` não são mais sobrescritos pela extensão;
 *  - o que o atendente marcou à mão (`origem` manual) não é desfeito por uma detecção só pelo nome (`origem` nome).
 */
export function planejarSincronia(itens: ReadonlyArray<ItemSincronizar>, existentes: ReadonlyArray<LinhaTransporte>): PlanoSincronia {
  const inserir: NovoTransporte[] = [];
  const mudancas = new Map<number, MudancaTransporte>();
  const novos: Array<{ telefone: string | null; nomeHash: string; item: NovoTransporte }> = [];

  for (const it of itens) {
    const ref = { telefone: telefoneCanonico(it.telefone), nomeHash: it.nomeHash };
    const regioes = normalizarRegioes(it.regioes);
    const ja = acharExistente(ref, existentes);
    if (ja) {
      const m = mudancas.get(ja.id) ?? {};
      const protegerTipo = ja.origem === 'manual' && it.origem === 'nome';
      m.nome = it.nome;
      if (it.nomeLimpo !== undefined && vazioParaNulo(it.nomeLimpo)) m.nomeLimpo = vazioParaNulo(it.nomeLimpo);
      if (!protegerTipo) { m.tipo = it.tipo; m.origem = it.origem; }
      if (it.cidade !== undefined && vazioParaNulo(it.cidade)) m.cidade = vazioParaNulo(it.cidade);
      if (it.uf) m.uf = it.uf;
      // Só ganha o telefone se nenhum OUTRO registro já o tiver (o índice único recusaria o lote inteiro).
      if (ref.telefone && !ja.telefone && !existentes.some((e) => e.id !== ja.id && e.telefone === ref.telefone)) m.telefone = ref.telefone;
      if (!ja.editadoNoCrmEm) {
        if (regioes.length > 0) m.regioes = regioes;
        if (it.notas !== undefined && vazioParaNulo(it.notas)) m.notas = it.notas.trim();
      }
      mudancas.set(ja.id, m);
      continue;
    }
    // Repetido dentro do próprio lote: junta no primeiro (o último valor enviado vence).
    const igualNoLote = novos.find((n) => mesmoContato(n, ref));
    const dados: NovoTransporte = {
      nomeHash: it.nomeHash, telefone: ref.telefone, nome: it.nome, nomeLimpo: vazioParaNulo(it.nomeLimpo), tipo: it.tipo,
      cidade: vazioParaNulo(it.cidade), uf: it.uf ?? null, regioes, notas: vazioParaNulo(it.notas), origem: it.origem,
    };
    if (igualNoLote) {
      const alvo = igualNoLote.item;
      Object.assign(alvo, { ...dados, telefone: dados.telefone ?? alvo.telefone, regioes: dados.regioes.length > 0 ? dados.regioes : alvo.regioes });
      igualNoLote.telefone = alvo.telefone;
    } else {
      novos.push({ telefone: ref.telefone, nomeHash: it.nomeHash, item: dados });
    }
  }
  for (const n of novos) inserir.push(n.item);
  return { inserir, atualizar: [...mudancas.entries()].map(([id, mudanca]) => ({ id, mudanca })) };
}

// ─── Telefone e CSV ──────────────────────────────────────────────────────────────────────────────────────────────

/** Telefone canônico (55 + DDD + 8 dígitos, sem o 9) → número para o wa.me (celular recebe o 9 de volta). */
export function telefoneParaWhatsappTransporte(tel: string | null | undefined): string | null {
  const d = (tel ?? '').replace(/\D/g, '');
  if (!d) return null;
  const m = /^55(\d{2})([6-9]\d{7})$/.exec(d);
  return m ? `55${m[1]}9${m[2]}` : d;
}

export const CABECALHO_CSV_TRANSPORTE = ['Nome', 'Nome limpo', 'Tipo', 'Telefone', 'Cidade', 'UF', 'Regiões de interesse', 'Notas', 'Cadastrado por', 'Atualizado em'] as const;

function celula(valor: unknown): string {
  const s = neutralizarFormulaCsv(valor);
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** CSV em UTF-8 com BOM, separador ponto e vírgula, CRLF (abre direto no Excel em português). Células protegidas contra fórmula. */
export function montarCsvTransporte(linhas: ReadonlyArray<ReadonlyArray<unknown>>): string {
  return `﻿${[CABECALHO_CSV_TRANSPORTE, ...linhas].map((l) => l.map(celula).join(';')).join('\r\n')}\r\n`;
}
