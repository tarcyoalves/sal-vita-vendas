// Triagem (0.7.75): as AÇÕES de uma linha, sem React e sem envio. Cada função é UM clique do atendente. Nada daqui manda mensagem:
// "Abrir conversa" só abre; "Criar lembrete" grava um lembrete (no CRM, se o contato já tem lead ligado por telefone/vínculo; senão, aqui);
// "Mover etapa" usa o repositório do funil; "Não enviar mais" grava o bloqueio escolhido na caixa de prazo.

import { novoNaoEnviar, type EscolhaBloqueio } from './bloqueio';
import { marcarNaoEnviar, type Banco } from './banco';
import { instanteNoFuso, prazoRapido } from './crm-lembretes';
import type { Fase } from './crm-tipos';
import type { DataIso } from './datas';
import type { MovimentoFunil, RepositorioFunil } from './funil';
import type { LeadsCRM } from './leads';
import type { RepositorioContatos } from './repositorio';
import type { ItemTriagem } from './triagem';

export type AtalhoLembrete = 'uma_hora' | 'amanha' | 'tres_dias' | 'sete_dias';

export const ATALHOS_LEMBRETE: ReadonlyArray<{ id: AtalhoLembrete; rotulo: string }> = [
  { id: 'uma_hora', rotulo: 'Daqui a 1 hora' },
  { id: 'amanha', rotulo: 'Amanhã às 9h' },
  { id: 'tres_dias', rotulo: 'Em 3 dias' },
  { id: 'sete_dias', rotulo: 'Em 7 dias' },
];

/** O instante (epoch ms) de cada atalho. Os de dia caem às 9h de Fortaleza, como os prazos rápidos do restante da extensão. */
export function instanteDoAtalho(id: AtalhoLembrete, agora: Date): number {
  if (id === 'uma_hora') return agora.getTime() + 3_600_000;
  return prazoRapido(id === 'amanha' ? 'amanha9h' : id === 'tres_dias' ? '3dias' : '1semana', agora);
}

/** A data sugerida pela IA ('AAAA-MM-DD') vira lembrete às 9h daquele dia. */
export const instanteDaData = (data: DataIso): number => instanteNoFuso(data, 9, 0);

export type ResultadoLembreteTriagem = { ok: true; onde: 'crm' | 'aqui' } | { ok: false; erro: string };

/**
 * Cria o lembrete. Se a triagem achou um lead do CRM deste contato POR TELEFONE ou VÍNCULO, muda o lembrete dele no CRM (caminho que
 * a extensão já usa em "Adiar"). Casamento só por nome é fraco demais para alterar o CRM: nesse caso o lembrete é local.
 */
export async function criarLembreteDaTriagem(repo: Pick<RepositorioContatos, 'criarLembrete'> & Pick<LeadsCRM, 'reagendarTask'>, item: Pick<ItemTriagem, 'nome' | 'telefone' | 'taskId' | 'como'>, venceEm: number, agora: Date): Promise<ResultadoLembreteTriagem> {
  if (item.taskId != null && item.como !== undefined && item.como !== 'nome') {
    const r = await repo.reagendarTask(item.taskId, venceEm);
    return r.ok ? { ok: true, onde: 'crm' } : { ok: false, erro: r.erro.mensagem };
  }
  const r = await repo.criarLembrete({ ref: { nome: item.nome, ...(item.telefone ? { telefone: item.telefone } : {}) }, venceEm }, agora);
  return r.ok ? { ok: true, onde: 'aqui' } : { ok: false, erro: r.erro };
}

/** Move o contato de etapa pelo repositório do funil (local; com CRM quando o painel o montou assim). null = já estava nela. */
export function moverEtapaDaTriagem(funil: Pick<RepositorioFunil, 'mover'>, item: Pick<ItemTriagem, 'nome' | 'telefone'>, fase: Fase): Promise<MovimentoFunil | null> {
  return funil.mover({ nome: item.nome, ...(item.telefone ? { telefone: item.telefone } : {}) }, fase);
}

/** "Não enviar mais" (ou pausa), com o prazo escolhido na caixa. */
export async function naoEnviarDaTriagem(db: Banco, item: Pick<ItemTriagem, 'chave' | 'nome'>, escolha: EscolhaBloqueio, agora: Date): Promise<void> {
  await marcarNaoEnviar(db, novoNaoEnviar({ chave: item.chave, nome: item.nome, motivo: 'não enviar mais (Triagem)', origem: 'manual' }, escolha, agora));
}
