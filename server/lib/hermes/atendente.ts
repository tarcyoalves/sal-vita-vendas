// Dono define o atendente do lead (POST /api/hermes/atendente). Sem banco aqui: o armazém é injetado (testável).
// Contrato: docs/CONTRATO-HERMES-COMERCIAL.md. Diferente do CAS do sorteio, AQUI pode trocar atendente já definido.
import { linhaAtendenteDono, resolverAtendenteDono, type Atendente, type AtendenteBody } from './puro';

export interface RespostaAtendente { http: number; corpo: Record<string, unknown> }
export interface LeadDoDono { id: number; cnpj: string | null }
export interface ArmazemAtendente {
  achar(telefone: string): Promise<LeadDoDono | null>;
  ativos(): Promise<Atendente[]>;
  /** Grava assigned_to/user_id no lead e nas tarefas ABERTAS do Hermes desse contato; devolve quantas tarefas mudaram. */
  aplicar(lead: LeadDoDono, atendente: Atendente, telefone: string): Promise<number>;
  nota(id: number, linha: string): Promise<void>;
}

export async function definirAtendente(b: AtendenteBody, arm: ArmazemAtendente, agora: Date = new Date()): Promise<RespostaAtendente> {
  const lead = await arm.achar(b.telefone);
  if (!lead) return { http: 404, corpo: { ok: false, motivo: 'lead_nao_encontrado' } };
  const ativos = await arm.ativos();
  const esc = resolverAtendenteDono(b.atendente, ativos);
  if (!esc.ok) return { http: 422, corpo: { ok: false, motivo: esc.motivo, opcoes: ativos.map((a) => a.nome) } };
  const tarefas = await arm.aplicar(lead, esc.atendente, b.telefone);
  await arm.nota(lead.id, linhaAtendenteDono(agora, esc.atendente.nome));
  return { http: 200, corpo: { ok: true, atendente: esc.atendente.nome, lead_id: lead.id, tarefas_atualizadas: tarefas } };
}
