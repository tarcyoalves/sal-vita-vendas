// Lógica pura da ponte Hermes comercial → CRM Lembretes (sem banco). Contrato: docs/CONTRATO-HERMES-COMERCIAL.md.
import { z } from 'zod';
import { normalizeBrPhone } from '../../../shared/phone';
import { isBlockedEmail } from '../../../shared/blockedEmailDomains';

export const TOTAL_TONELADAS_GRANDE = 30;
export const NOTES_MAX = 5000;
export const TAGS_MAX = 10;
export const TAG_LEN_MAX = 40;
export const TAG_HERMES = 'hermes';
/** Marca a linha criada por /tarefa: o upsert de lead a ignora (nunca é "o lead" do número). */
export const TAG_TAREFA = 'hermes-tarefa';
export const LIMITE_CORPO_HERMES = 4 * 1024;
export const SEGREDO_ENV = 'HERMES_COMERCIAL_SECRET';
export const DESLIGADO_ENV = 'HERMES_COMERCIAL_DESLIGADO';

export const TIPOS_TAREFA = ['triagem_grande', 'orcamento', 'follow_up', 'retorno'] as const;
export type TipoTarefa = (typeof TIPOS_TAREFA)[number];

const chatId = z.string().trim().min(1).max(64);
const telefone = z.string().trim().min(8).max(30).refine((v) => normalizeBrPhone(v) !== null, 'telefone inválido');
const tagsCampo = z.array(z.string().trim().min(1).max(TAG_LEN_MAX)).max(TAGS_MAX).optional();
const opt = (n: number) => z.string().trim().max(n).optional();

export const leadBodySchema = z.object({
  chat_id: chatId, telefone,
  nome: opt(120), empresa: opt(120), cnpj: opt(20), cidade: opt(80),
  uf: z.string().trim().length(2).optional(),
  interesse: opt(300),
  toneladas_mes: z.number().finite().min(0).max(1_000_000).optional(),
  tags: tagsCampo,
  email: z.string().trim().max(120).optional(),
  consentimento_email: z.boolean().optional(),
}).strict();

export const tarefaBodySchema = z.object({
  chat_id: chatId, telefone,
  tipo: z.enum(TIPOS_TAREFA),
  resumo: z.string().trim().min(1).max(1000),
  toneladas: z.number().finite().min(0).max(1_000_000).optional(),
  prazo: z.string().trim().max(40).refine((v) => !Number.isNaN(Date.parse(v)), 'prazo inválido').optional(),
  tags: tagsCampo,
}).strict();

export const interacaoBodySchema = z.object({
  chat_id: chatId, telefone,
  resumo: z.string().trim().min(1).max(1000),
  categoria: z.string().trim().min(1).max(40),
}).strict();

export type LeadBody = z.infer<typeof leadBodySchema>;
export type TarefaBody = z.infer<typeof tarefaBodySchema>;
export type InteracaoBody = z.infer<typeof interacaoBodySchema>;

export const soDigitos = (v: string | undefined | null): string => (v ?? '').replace(/\D/g, '');

/** CNPJ só dígitos (14); outro tamanho → null (não grava lixo). */
export function cnpjValido(v: string | undefined): string | null {
  const d = soDigitos(v);
  return d.length === 14 ? d : null;
}

/** Regra das 30 t: toneladas ≥ 30 ou tipo triagem_grande. */
export function ehGrande(tipo: TipoTarefa, toneladas: number | undefined): boolean {
  return tipo === 'triagem_grande' || (toneladas !== undefined && toneladas >= TOTAL_TONELADAS_GRANDE);
}

const fmtT = (t: number) => `${Number.isInteger(t) ? t : Number(t.toFixed(1))} t`;
const umaLinha = (s: string) => s.replace(/\s+/g, ' ').trim();

export interface PlanoTarefa {
  grande: boolean;
  priority: 'high' | 'medium';
  hotLead: boolean;
  prazo: Date;
  titulo: string;
}

export function planejarTarefa(b: Pick<TarefaBody, 'tipo' | 'toneladas' | 'prazo'>, agora: Date, nomeLead: string): PlanoTarefa {
  const grande = ehGrande(b.tipo, b.toneladas);
  const prazo = b.prazo ? new Date(b.prazo) : new Date(agora.getTime() + (grande ? 3_600_000 : 86_400_000));
  const rotulo: Record<TipoTarefa, string> = { triagem_grande: 'Triagem', orcamento: 'Orçamento', follow_up: 'Follow-up', retorno: 'Retorno' };
  const t = b.toneladas !== undefined ? ` ${fmtT(b.toneladas)}` : '';
  const nome = nomeLead.trim() || 'cliente';
  const titulo = (grande ? `[≥30 t]${t} ` : '') + `${rotulo[b.tipo]} - ${nome}`;
  return { grande, priority: grande ? 'high' : 'medium', hotLead: grande, prazo, titulo: titulo.slice(0, 200) };
}

export const chaveIdempotencia = (chat: string, tipo: TipoTarefa): string => `${chat}:${tipo}`;

/** Acrescenta uma linha às notas mantendo ≤ NOTES_MAX: descarta as linhas mais antigas inteiras (a nova nunca é cortada). */
export function anexarNota(notes: string | null | undefined, linha: string, max = NOTES_MAX): string {
  const nova = linha.length > max ? linha.slice(0, max) : linha;
  const antigas = (notes ?? '').split('\n').filter((l) => l.trim() !== '');
  while (antigas.length > 0 && [...antigas, nova].join('\n').length > max) antigas.shift();
  return [...antigas, nova].join('\n');
}

export function linhaInteracao(agora: Date, categoria: string, resumo: string): string {
  return `[${agora.toISOString()}] hermes/${categoria}: ${umaLinha(resumo)}`;
}

export function linhaEmail(agora: Date): string {
  return `[${agora.toISOString()}] hermes: e-mail coletado pelo Hermes com consentimento em ${agora.toISOString()}`;
}

export function notasDoLead(b: LeadBody, agora: Date): string {
  if (!b.interesse && b.toneladas_mes === undefined && !b.empresa) return '';
  const partes = [`interesse: ${b.interesse ?? '-'}`];
  if (b.toneladas_mes !== undefined) partes.push(`${fmtT(b.toneladas_mes)}/mês`);
  if (b.empresa) partes.push(`empresa: ${b.empresa}`);
  return umaLinha(`[${agora.toISOString()}] hermes/lead: ${partes.join(' | ')}`);
}

// ── Tags ─────────────────────────────────────────────────────────────────────

export interface ResultadoTags { aplicar: string[]; rejeitadas: { tag: string; motivo: string }[] }

/**
 * Só tags do catálogo do CRM (tabela `tags`; comparação sem diferenciar caixa). Devolve a grafia do
 * catálogo. Sempre inclui "hermes". Tag fora do catálogo é rejeitada com motivo (não falha a chamada).
 */
export function validarTags(pedidas: readonly string[] | undefined, catalogo: readonly string[]): ResultadoTags {
  const mapa = new Map(catalogo.map((c) => [c.trim().toLowerCase(), c]));
  const aplicar = new Set<string>([TAG_HERMES]);
  const rejeitadas: { tag: string; motivo: string }[] = [];
  for (const t of pedidas ?? []) {
    const k = t.trim().toLowerCase();
    if (k === TAG_TAREFA) { rejeitadas.push({ tag: t, motivo: 'tag reservada' }); continue; }
    const real = mapa.get(k);
    if (real) aplicar.add(real); else rejeitadas.push({ tag: t, motivo: 'fora do catálogo do CRM' });
  }
  return { aplicar: [...aplicar], rejeitadas };
}

/** União sem duplicar (sem diferenciar caixa) e sem nunca remover: as existentes vêm primeiro, intactas. */
export function mesclarTags(existentes: readonly string[] | null | undefined, novas: readonly string[]): string[] {
  const out = [...(existentes ?? [])];
  const vistos = new Set(out.map((t) => t.trim().toLowerCase()));
  for (const t of novas) {
    const k = t.trim().toLowerCase();
    if (!vistos.has(k)) { vistos.add(k); out.push(t); }
  }
  return out;
}

// ── E-mail ───────────────────────────────────────────────────────────────────

const EMAIL_RX = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;
export const emailValido = (v: string): boolean => v.length <= 120 && EMAIL_RX.test(v);

export type DecisaoEmail =
  | { gravar: true; email: string }
  | { gravar: false; aviso?: string };

/** E-mail só entra com consentimento === true, formato válido, domínio permitido e fora da lista de supressão. */
export function decidirEmail(email: string | undefined, consentimento: boolean | undefined, suprimido: boolean): DecisaoEmail {
  if (!email) return { gravar: false };
  if (consentimento !== true) return { gravar: false, aviso: 'email ignorado: consentimento_email ausente ou falso' };
  const e = email.trim().toLowerCase();
  if (!emailValido(e)) return { gravar: false, aviso: 'email ignorado: formato inválido' };
  if (isBlockedEmail(e)) return { gravar: false, aviso: 'email ignorado: domínio bloqueado' };
  if (suprimido) return { gravar: false, aviso: 'email ignorado: descadastrado/suprimido no CRM' };
  return { gravar: true, email: e };
}

/** Peso de um pedido em toneladas a partir de itens[].pesoKg. */
export function toneladasDosItens(itens: unknown): number {
  if (!Array.isArray(itens)) return 0;
  let kg = 0;
  for (const i of itens) { const p = Number((i as { pesoKg?: unknown })?.pesoKg); if (Number.isFinite(p) && p > 0) kg += p; }
  return kg / 1000;
}

// ── Fila de atendentes (16/12/2026: fila única, sorteio aleatório) ─────────────
export interface Atendente { nome: string; userId: number }

export type ModoAtendente = 'dono' | 'fila';
export const MODO_ATENDENTE_ENV = 'HERMES_ATENDENTE_MODO';
/** `HERMES_ATENDENTE_MODO`: `dono` (padrão, ausente ou qualquer valor ≠ "fila") = o dono define o atendente; `fila` = sorteio antigo. */
export const modoAtendente = (env: Record<string, string | undefined> = process.env): ModoAtendente =>
  (env[MODO_ATENDENTE_ENV] ?? '').trim().toLowerCase() === 'fila' ? 'fila' : 'dono';

/**
 * Lead que já tem atendente continua com ele (é o "atendente certo", mesmo que o nome não esteja no cadastro de vendedores).
 * Lead sem atendente: modo `fila` sorteia entre os vendedores ativos; modo `dono` NÃO sorteia (null: nasce sem responsável
 * até o dono definir por POST /api/hermes/atendente). Sem ninguém na fila: null.
 */
export function escolherAtendente(atual: string | null | undefined, ativos: readonly Atendente[], sorteio: () => number = Math.random, modo: ModoAtendente = 'fila'): Atendente | null {
  const a = (atual ?? '').trim();
  if (a) return ativos.find((x) => x.nome.trim().toLowerCase() === a.toLowerCase()) ?? { nome: a, userId: 0 };
  if (modo === 'dono' || ativos.length === 0) return null;
  const i = Math.floor(sorteio() * ativos.length);
  return ativos[Math.min(ativos.length - 1, Math.max(0, i))];
}

const semAcento = (v: string): string => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

export type EscolhaDono = { ok: true; atendente: Atendente } | { ok: false; motivo: 'atendente_ambiguo' | 'atendente_nao_encontrado' };
/** Nome digitado pelo dono → vendedor ativo. Sem acento/caixa; nome completo vence; só o primeiro nome vale se for único entre os ativos. */
export function resolverAtendenteDono(digitado: string, ativos: readonly Atendente[]): EscolhaDono {
  const alvo = semAcento(digitado);
  if (!alvo) return { ok: false, motivo: 'atendente_nao_encontrado' };
  const completos = ativos.filter((x) => semAcento(x.nome) === alvo);
  const achados = completos.length ? completos : ativos.filter((x) => semAcento(x.nome).split(' ')[0] === alvo);
  if (achados.length === 1) return { ok: true, atendente: achados[0] };
  return { ok: false, motivo: achados.length > 1 ? 'atendente_ambiguo' : 'atendente_nao_encontrado' };
}

export const atendenteBodySchema = z.object({
  telefone,
  atendente: z.string().trim().min(1).max(80),
}).strict();
export type AtendenteBody = z.infer<typeof atendenteBodySchema>;

/** `HERMES_FILA_ATENDENTES` = ids de `sellers` separados por vírgula; vazio = todos os vendedores ativos. */
export function idsDaFila(env: string | undefined): number[] {
  return [...new Set((env ?? '').split(/[,;\s]+/).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
}

export const ORIGEM_HERMES = 'WhatsApp comercial (Hermes)';
export const linhaOrigem = (agora: Date, atendente: string): string =>
  `[${agora.toISOString()}] hermes/origem: lead do ${ORIGEM_HERMES}; atendente pela fila aleatória: ${atendente}`;

export const linhaAtendenteDono = (agora: Date, atendente: string): string =>
  `[${agora.toISOString()}] hermes/origem: atendente definido pelo dono em ${agora.toISOString().slice(0, 10)}: ${atendente}`;
