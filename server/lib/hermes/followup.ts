// Lógica pura do follow-up Hermes (F3, sem banco). O CRM NÃO envia mensagem: só diz ao Hermes quem acompanhar.
// Regra do dono: lembretes em +2 e +5 dias após o orçamento, máx. 2; depois "sem resposta". Dia útil, 8h–18h America/Fortaleza.
// Contador de tentativas = TAGS na linha da tarefa (as notas podem perder linhas antigas): hermes-fu1, hermes-fu2, hermes-fu-fim.
import { z } from 'zod';

export const FOLLOWUP_ATIVO_ENV = 'HERMES_FOLLOWUP_ATIVO';
export const MOTIVOS_PERDA = ['preco', 'frete', 'prazo', 'concorrente', 'sem_resposta', 'outro'] as const;
export type MotivoPerda = (typeof MOTIVOS_PERDA)[number];
export const TAG_FU = (n: 1 | 2): string => `hermes-fu${n}`;
export const TAG_FU_FIM = 'hermes-fu-fim';
export const TAG_PERDA = (m: MotivoPerda): string => `perda-${m}`;
export const PREFIXO_TAG_PERDA = 'perda-';
/** Dias após o orçamento para a 1ª e a 2ª tentativa. */
export const DIAS_TENTATIVA: Record<1 | 2, number> = { 1: 2, 2: 5 };
export const MAX_ITENS_FOLLOWUP = 50;
const DIA_MS = 86_400_000;
/** America/Fortaleza = UTC-3 fixo (sem horário de verão desde 2019). */
const OFFSET_FORTALEZA_MS = -3 * 3_600_000;

export const resultadoBodySchema = z.object({
  tentativa: z.union([z.literal(1), z.literal(2)]),
  enviado: z.boolean(),
  resposta_cliente: z.boolean().optional(),
  motivo_perda: z.enum(MOTIVOS_PERDA).optional(),
}).strict();
export type ResultadoBody = z.infer<typeof resultadoBodySchema>;

export const simulacaoFollowup = (env: Record<string, string | undefined> = process.env): boolean => env[FOLLOWUP_ATIVO_ENV] !== '1';

/** Segunda a sexta, 8h00 ≤ hora < 18h00 em America/Fortaleza. (Feriados não são tratados.) */
export function dentroDaJanela(agora: Date): boolean {
  const l = new Date(agora.getTime() + OFFSET_FORTALEZA_MS);
  const dow = l.getUTCDay();
  const h = l.getUTCHours();
  return dow >= 1 && dow <= 5 && h >= 8 && h < 18;
}

export interface TarefaFollowup {
  id: number; titulo: string; tags: readonly string[]; hotLead: boolean; criadoEm: Date;
}
const tem = (tags: readonly string[], t: string) => tags.some((x) => x.toLowerCase() === t.toLowerCase());

export function tentativasFeitas(tags: readonly string[]): 0 | 1 | 2 {
  return tem(tags, TAG_FU(2)) ? 2 : tem(tags, TAG_FU(1)) ? 1 : 0;
}
/** ≥30 t: a linha de tarefa grande leva hotLead e o prefixo do título; follow-up automático NUNCA vai para elas. */
export function tarefaGrande(t: Pick<TarefaFollowup, 'titulo' | 'hotLead'>): boolean {
  return t.hotLead || t.titulo.startsWith('[≥30 t]');
}
export const followupEncerrado = (tags: readonly string[]): boolean =>
  tem(tags, TAG_FU_FIM) || tags.some((x) => x.toLowerCase().startsWith(PREFIXO_TAG_PERDA));

/** Tentativa devida agora (1 ou 2) ou null. Não olha janela/opt-out (a rota faz). */
export function tentativaDevida(t: TarefaFollowup, agora: Date): 1 | 2 | null {
  if (tarefaGrande(t) || followupEncerrado(t.tags)) return null;
  const feitas = tentativasFeitas(t.tags);
  if (feitas >= 2) return null;
  const prox = (feitas + 1) as 1 | 2;
  return agora.getTime() >= t.criadoEm.getTime() + DIAS_TENTATIVA[prox] * DIA_MS ? prox : null;
}

export type DecisaoResultado =
  | { tipo: 'ordem_invalida'; esperada: 1 | 2 | null }
  | { tipo: 'registrar'; tags: string[]; fechar: MotivoPerda | null; nota: string };

/** Efeito de POST resultado sobre a tarefa (puro). Tentativa só avança de 1 em 1; envio que falhou não conta. */
export function decidirResultado(tags: readonly string[], b: ResultadoBody, agora: Date): DecisaoResultado {
  const feitas = tentativasFeitas(tags);
  const esperada = feitas >= 2 ? null : ((feitas + 1) as 1 | 2);
  if (b.tentativa !== esperada) return { tipo: 'ordem_invalida', esperada };
  const ts = agora.toISOString();
  const base = `[${ts}] hermes/followup-resultado: tentativa ${b.tentativa}, enviado=${b.enviado ? 'sim' : 'nao'}`;
  if (!b.enviado) return { tipo: 'registrar', tags: [], fechar: null, nota: `${base} (não conta como tentativa)` };
  const novas = [TAG_FU(b.tentativa)];
  let fechar: MotivoPerda | null = b.motivo_perda ?? null;
  const respondeu = b.resposta_cliente === true;
  if (respondeu) novas.push(TAG_FU_FIM);
  if (!fechar && !respondeu && b.tentativa === 2) fechar = 'sem_resposta';
  if (fechar) novas.push(TAG_FU_FIM, TAG_PERDA(fechar));
  const extra = `, resposta=${respondeu ? 'sim' : 'nao'}${fechar ? `, perda=${fechar}` : ''}`;
  return { tipo: 'registrar', tags: [...new Set(novas)], fechar, nota: `${base}${extra}` };
}
export const NOTA_SIMULACAO = (agora: Date, b: ResultadoBody): string =>
  `[${agora.toISOString()}] hermes/followup-resultado: [simulação] tentativa ${b.tentativa}, enviado=${b.enviado ? 'sim' : 'nao'} (nada contado)`;

export interface ItemFollowup { task_id: number; chat_id: string; telefone: string; tentativa: 1 | 2; resumo_curto: string }
export const resumoCurto = (titulo: string): string => titulo.replace(/\s+/g, ' ').trim().slice(0, 120);
