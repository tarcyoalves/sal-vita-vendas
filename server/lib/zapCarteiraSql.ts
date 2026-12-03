// Fragmentos SQL da Carteira do Vita Zap (03/12/2026). Só montam condições; não abrem conexão (importáveis por qualquer router).
// Regra do dono: um contato da extensão está na carteira se tem FASE no funil, OU pelo menos uma ETIQUETA comercial (id do catálogo
// `tags`), OU lead/tarefa vinculado. É derivada das colunas (não há flag guardada), então zapFunil.salvar (extensão antiga) e a
// carteira nunca discordam.
import { sql } from 'drizzle-orm';
import { zapFunil } from '../db/schema';

export const NA_CARTEIRA = sql`(${zapFunil.fase} IS NOT NULL OR cardinality(${zapFunil.etiquetas}) > 0 OR ${zapFunil.taskId} IS NOT NULL)`;
export const FORA_DA_CARTEIRA = sql`(${zapFunil.fase} IS NULL AND cardinality(${zapFunil.etiquetas}) = 0 AND ${zapFunil.taskId} IS NULL)`;
