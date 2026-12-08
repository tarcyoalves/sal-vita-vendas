// Liga a sincronização com a equipe (sincronia-equipe.ts) ao CRM e ao painel. Mesmo desenho da trava de agendamento (trava.ts):
// o telefone que a extensão já conhece do contato vem do registro da reativação e do índice local do CRM.

import { useMemo, useRef, useSyncExternalStore } from 'react';
import type { Banco } from '../shared/banco';
import type { Campanha, ItemCampanha } from '../shared/campanha';
import type { CrmPainel } from './crm';
import {
  aoEnviar,
  aoMudarEquipe,
  conferirEquipeAntesDeEnviar,
  desmarcarNaEquipe,
  preparar,
  sincronizarOptOuts,
  sincronizarTudo,
  versaoDaEquipe,
  type ContatoParaEquipe,
  type DependenciasEquipe,
  type ResultadoDesmarcar,
  type ResultadoEquipe,
  type ResultadoSincronia,
} from './sincronia-equipe';
import { telefoneConhecidoDe } from './trava';
import { hashDoNome } from '../shared/equipe';
import { registrarAtividade } from '../shared/zap-extras';
import { guardarTelefoneLido } from './memoria-crm';
import { pedir } from './whatsapp';
import type { PedidoConteudo, RespostaConteudo } from '../shared/mensagens';

export interface EquipeDoPainel {
  /** Para o Executor: conferida antes de abrir cada contato (opt-out e contato recente de qualquer atendente). */
  executor: (item: ItemCampanha, campanha: Campanha, limiteDias: number) => Promise<ResultadoEquipe>;
  /** Para o Executor: depois de cada envio confirmado. */
  aoEnviar: (item: ItemCampanha, campanha: Campanha, enviadoEm: string) => Promise<void>;
  /**
   * 0.7.89: para o Executor, depois que o contato ficou completo e com a conversa dele ainda aberta: se o número dele ainda não é conhecido, lê (só leitura,
   * abre e fecha "Dados do contato") e guarda. Assim a campanha também capta os números, sem ninguém clicar em nada.
   */
  aposConcluir: (item: ItemCampanha, campanha: Campanha) => Promise<void>;
  /** Para os motores e a prévia: opt-out fresco e contato da equipe para estes contatos (nunca lança). */
  preparar: (contatos: ReadonlyArray<ContatoParaEquipe>, opcoes?: { forcar?: boolean }) => Promise<{ mudouLista: boolean }>;
  /** Ao abrir o painel e quando alguém marca "não enviar mais" aqui. */
  sincronizar: (opcoes?: { forcar?: boolean; soOptOuts?: boolean }) => Promise<ResultadoSincronia>;
  /** Desfaz o "não enviar mais" aqui E no CRM. */
  desmarcar: (chave: string) => Promise<ResultadoDesmarcar>;
}

/** A equipe ligada ao CRM do painel. */
export function useEquipe(db: Banco | null, crm: CrmPainel | undefined): EquipeDoPainel | null {
  const dados = useRef(crm?.dados ?? null);
  dados.current = crm?.dados ?? null;
  const repo = crm?.repo;
  return useMemo(() => {
    if (!repo || !db) return null;
    const d: DependenciasEquipe = { db, repo, telefoneDe: telefoneConhecidoDe(db, () => dados.current), agora: () => new Date() };
    return {
      executor: (item, _campanha, limiteDias) => conferirEquipeAntesDeEnviar(d, item, limiteDias),
      aoEnviar: async (item, campanha, enviadoEm) => {
        // 0.7.86: o envio da campanha conta na atividade do atendente (sem duplicar a mensagem que a conversa aberta também viu).
        await registrarAtividade(repo, { tipo: 'mensagem', chave: hashDoNome(item.nome), cliente: false, fonte: 'campanha', em: Date.parse(enviadoEm) || Date.now() });
        return aoEnviar(d, item, campanha, enviadoEm);
      },
      aposConcluir: (item) => lerNumeroDepoisDoEnvio({ repo, telefoneDe: d.telefoneDe, pedir }, item),
      preparar: (contatos, opcoes) => preparar(d, contatos, opcoes),
      sincronizar: (opcoes) => (opcoes?.soOptOuts ? sincronizarOptOuts(d, opcoes) : sincronizarTudo(d, opcoes)),
      desmarcar: (chave) => desmarcarNaEquipe(d, chave),
    };
  }, [db, repo]);
}

/** Muda quando a sincronização com a equipe atualiza o contato recente (a prévia recalcula). */
export function useVersaoEquipe(): number {
  return useSyncExternalStore(aoMudarEquipe, versaoDaEquipe);
}

/** Dependências da leitura do número depois do envio (os testes trocam o pedido ao WhatsApp). */
export interface DepsNumeroDepoisDoEnvio {
  repo: Parameters<typeof guardarTelefoneLido>[0] & { registrarVistos?: (itens: Array<{ ref: { nome: string; telefone?: string } }>) => Promise<void> };
  telefoneDe: (nome: string, chave: string) => string | null | Promise<string | null>;
  pedir: (p: PedidoConteudo) => Promise<RespostaConteudo>;
}

/**
 * 0.7.89: lê o número do contato que acabou de receber a mensagem da campanha (a conversa dele está aberta). Número já conhecido: não abre nada.
 * Guarda no contato do CRM local (cliente ou já anotado, mesmas salvaguardas da 0.7.82); senão, só na memória de telefones (como a leitura ao abrir
 * a conversa da 0.7.85). Nunca lança.
 */
export async function lerNumeroDepoisDoEnvio(d: DepsNumeroDepoisDoEnvio, item: Pick<ItemCampanha, 'nome' | 'chave'>): Promise<void> {
  try {
    if (await d.telefoneDe(item.nome, item.chave)) return;
    const r = await d.pedir({ tipo: 'lerTelefone', nome: item.nome });
    const tel = r.ok && 'telefone' in r && typeof r.telefone === 'string' ? r.telefone : null;
    if (!tel) return;
    const desfecho = await guardarTelefoneLido(d.repo, item.nome, tel);
    if (desfecho === 'fora-do-escopo' && d.repo.registrarVistos) await d.repo.registrarVistos([{ ref: { nome: item.nome, telefone: tel } }]);
  } catch {
    /* melhor esforço: a campanha segue */
  }
}
