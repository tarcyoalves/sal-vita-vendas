// Abrir, concluir e adiar um lembrete, com desfazer: o mesmo comportamento na aba Lembretes e na fila "Agora" da aba Hoje (0.8.0).
// Abrir leva ao WhatsApp Web e COLA o rascunho (quem envia é você, com Enter).

import { useState } from 'react';
import { abrirConversaNoWhatsApp, abrirConversaPorTelefone, textoDaAbertura } from '../shared/crm-acoes';
import { PRAZOS_RAPIDOS, prazoRapido, type PrazoRapido } from '../shared/crm-lembretes';
import { ehLembreteCrm } from '../shared/crm-remoto';
import type { Lembrete } from '../shared/crm-tipos';
import { partesDoNome } from '../shared/nome-exibido';
import { telefoneDoNomeExibido } from '../shared/telefone';
import type { CrmPainel } from './crm';

export const ERRO_SEM_WHATSAPP = 'Não consegui falar com a aba do WhatsApp Web. Abra web.whatsapp.com e recarregue a aba (F5).';

export interface Recado {
  tipo: 'info' | 'erro';
  texto: string;
}

export function useAcoesLembrete(crm: CrmPainel) {
  const [msg, setMsg] = useState<Recado | null>(null);
  const [desfazer, setDesfazer] = useState<{ texto: string; antes: Lembrete } | null>(null);
  const curto = (l: Lembrete): string => partesDoNome(l.nome).principal;

  async function concluir(l: Lembrete): Promise<void> {
    const antes = { ...l };
    setMsg(null);
    await crm.fazer((r) => r.atualizarLembrete(l.id, { status: 'concluido' }));
    // Lembrete do CRM: a extensão só deixa de mostrar; a tarefa continua aberta lá (ver repositorio-crm.ts). A tela diz isso.
    setDesfazer({ texto: ehLembreteCrm(l.id) ? `Concluído só na extensão (no CRM continua aberto): ${curto(l)}` : `Concluído: ${curto(l)}`, antes });
  }

  /** true = a data mudou. */
  async function adiar(l: Lembrete, prazo: PrazoRapido): Promise<boolean> {
    const antes = { ...l };
    setMsg(null);
    await crm.fazer((r) => r.adiarLembrete(l.id, prazoRapido(prazo, new Date()), new Date()));
    // Lembrete do CRM que continua pendente = o CRM não aceitou a data nova: não dizer que adiou.
    if (ehLembreteCrm(l.id) && (await crm.repo.listarLembretes()).some((x) => x.id === l.id && x.status !== 'concluido')) {
      setMsg({ tipo: 'erro', texto: 'Não consegui adiar no CRM. O lembrete continua como estava.' });
      return false;
    }
    setDesfazer({ texto: `Adiado (${PRAZOS_RAPIDOS.find((p) => p.id === prazo)?.rotulo}): ${curto(l)}`, antes });
    return true;
  }

  async function desfazerAgora(): Promise<void> {
    if (!desfazer) return;
    const { antes } = desfazer;
    setDesfazer(null);
    if (!(await crm.fazer((r) => r.restaurarLembrete(antes)))) setMsg({ tipo: 'erro', texto: 'Não consegui desfazer no CRM. Confira a data do lembrete lá.' });
  }

  /** true = o pedido chegou à aba do WhatsApp. */
  async function abrir(l: Lembrete): Promise<boolean> {
    setMsg(null);
    try {
      const tel = l.telefone ?? telefoneDoNomeExibido(l.nome) ?? undefined;
      const nomeDica = (l as { nomeDica?: string }).nomeDica ?? l.nome;
      if (ehLembreteCrm(l.id) && tel) {
        const porTelefone = await abrirConversaPorTelefone(tel, nomeDica, false);
        if (porTelefone && porTelefone.via === 'busca') {
          setMsg({ tipo: 'info', texto: textoDaAbertura(porTelefone, nomeDica) });
          return true;
        }
      }
      await abrirConversaNoWhatsApp(crm.repo, { nome: nomeDica, telefone: tel, rascunho: l.rascunho, lembreteId: l.id });
      setMsg({ tipo: 'info', texto: l.rascunho ? 'Abrindo no WhatsApp. O rascunho vai para a caixa: confira e aperte Enter.' : 'Abrindo no WhatsApp.' });
      return true;
    } catch {
      setMsg({ tipo: 'erro', texto: ERRO_SEM_WHATSAPP });
      return false;
    }
  }

  return { msg, setMsg, desfazer, concluir, adiar, desfazerAgora, abrir };
}
