// Quem já tem retorno AGENDADO (0.7.83). Regras PURAS (sem DOM, sem chrome, sem rede) para o cartão "Em negociação" da aba Hoje: o contato que já tem um retorno
// marcado para o futuro sai da lista do dia (a fase NÃO muda) e fica numa linha recolhida "Agendados". No dia do retorno (o lembrete vence) ele volta.
// Caminhos de agendamento que a extensão conhece, todos já guardados localmente (nenhuma consulta nova ao CRM):
//  - lembrete local do Vita Zap (botão do sino no cabeçalho da conversa): pendente, com data futura, do contato;
//  - lembrete do lead do CRM (botão "Reagendar lembrete" da faixa): `lembreteEm`/`lembreteAtivo` do lead vinculado ao contato (cache de leads e lista Acompanhar);
//  - lembretes do CRM em cache (`tasks.reminders`) e a lista de agendamentos futuros do CRM (a trava), quando já existem no armazenamento.
// A mensagem programada pelo WhatsApp ("Programar mensagem") NÃO é registrada pela extensão (ela a recusa e fecha o diálogo): não há como saber dela.

import { taskIdDoContato } from './carteira-remoto';
import { contatosNaFase, type LinhaNaFase } from './crm-clientes';
import { partesNoFuso } from './datas';
import type { DadosCrm, Fase } from './crm-tipos';
import { ehLembreteCrm, taskIdDoLembrete, type LeadCrm } from './crm-remoto';

export interface FontesAgendamento {
  vinculos?: Record<string, number>;
  /** Leads que a extensão já conhece (cache da faixa e lista Acompanhar). */
  leads?: ReadonlyArray<Pick<LeadCrm, 'id' | 'lembreteEm' | 'lembreteAtivo' | 'status' | 'convertidoEm'>>;
  /** Agendamentos futuros do CRM já guardados (taskId + data). */
  agendamentosCrm?: ReadonlyArray<{ taskId: number; venceEm: number }>;
}

/** contatoId -> data (epoch ms) do PRÓXIMO retorno agendado no futuro. Só entra quem tem. */
export function retornosAgendados(dados: Pick<DadosCrm, 'contatos' | 'lembretes'>, agora: number, fontes: FontesAgendamento = {}): Map<string, number> {
  const mapa = new Map<string, number>();
  const poe = (contatoId: string, em: number): void => {
    if (!Number.isFinite(em) || em <= agora) return;
    const atual = mapa.get(contatoId);
    if (atual == null || em < atual) mapa.set(contatoId, em);
  };
  const porTask = new Map<number, string[]>();
  for (const c of Object.values(dados.contatos)) {
    const t = taskIdDoContato(c, fontes.vinculos);
    if (t != null) porTask.set(t, [...(porTask.get(t) ?? []), c.id]);
  }
  for (const l of dados.lembretes) {
    if (l.status !== 'pendente') continue; // concluído, excluído ou já disparado: não conta (volta para a lista)
    if (ehLembreteCrm(l.id)) {
      const t = taskIdDoLembrete(l.id);
      for (const id of (t != null ? porTask.get(t) : undefined) ?? []) poe(id, l.venceEm);
    } else poe(l.contatoId, l.venceEm);
  }
  for (const lead of fontes.leads ?? []) {
    if (!lead.lembreteAtivo || lead.lembreteEm == null || lead.convertidoEm || lead.status !== 'pending') continue;
    for (const id of porTask.get(lead.id) ?? []) poe(id, lead.lembreteEm);
  }
  for (const a of fontes.agendamentosCrm ?? []) for (const id of porTask.get(a.taskId) ?? []) poe(id, a.venceEm);
  return mapa;
}

export interface LinhaAgendada extends LinhaNaFase {
  /** Quando o retorno vence (epoch ms). */
  voltaEm: number;
}

export interface FaseComAgendados {
  /** Quem continua na lista do dia (sem retorno futuro). */
  total: number;
  linhas: LinhaNaFase[];
  agendados: LinhaAgendada[];
}

/** "volta em 14/12" (fuso de Fortaleza). */
export function textoVoltaEm(em: number): string {
  const p = partesNoFuso(new Date(em));
  return `volta em ${String(p.dia).padStart(2, '0')}/${String(p.mes).padStart(2, '0')}`;
}

/** Como `contatosNaFase`, mas quem tem retorno agendado no futuro vai para `agendados` (o título conta só os da lista principal). */
export function contatosNaFaseComAgendados(dados: DadosCrm, fase: Fase, agora: Date, limite: number, agendados: ReadonlyMap<string, number>): FaseComAgendados {
  const todos = contatosNaFase(dados, fase, agora, Number.MAX_SAFE_INTEGER);
  const principais = todos.linhas.filter((l) => !agendados.has(l.id));
  const fora = todos.linhas
    .filter((l) => agendados.has(l.id))
    .map((l): LinhaAgendada => ({ ...l, voltaEm: agendados.get(l.id) as number }))
    .sort((a, b) => a.voltaEm - b.voltaEm || a.nome.localeCompare(b.nome, 'pt-BR'));
  return { total: principais.length, linhas: principais.slice(0, limite), agendados: fora };
}
