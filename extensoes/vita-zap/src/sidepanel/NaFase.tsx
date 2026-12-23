// Blocos "Em negociação" e "Orçamento" da aba Hoje (0.7.70): quem está nessa fase do funil, há quantos dias, quando foi a
// última conversa e um botão para abrir a conversa. SÓ LEITURA do CRM local (nada é enviado; "Abrir conversa" só abre a conversa).

import { useEffect, useState } from 'react';
import { contatosNaFaseComAgendados, retornosAgendados, textoVoltaEm, type FontesAgendamento } from '../shared/agendados';
import { CHAVES_CRM, type LeadCrm } from '../shared/crm-remoto';
import { abrirConversaNoWhatsApp } from '../shared/crm-acoes';
import { corDaFase, type Fase } from '../shared/crm-tipos';
import type { CrmPainel } from './crm';
import { corEtq } from './cor-etiqueta';
import { Nome } from './Nome';
import { Repetidos } from './Repetidos';

export const LIMITE_NA_FASE = 20;

export function textoDiasNaFase(dias: number | null): string {
  if (dias == null) return '—';
  if (dias === 0) return 'hoje';
  return `${dias} ${dias === 1 ? 'dia' : 'dias'}`;
}

interface Props {
  crm: CrmPainel;
  fase: Fase;
  titulo: string;
  /** Quando não há ninguém: mostra o bloco com esta dica (true) ou não mostra nada (false). */
  mostrarVazio: boolean;
  verTodos: (fase: Fase) => void;
  /** 0.7.71: mostra o link "Abrir o Funil" (aba Funil, nesta etapa). */
  abrirFunil?: (fase: Fase) => void;
}

export function NaFase({ crm, fase, titulo, mostrarVazio, verTodos, abrirFunil }: Props) {
  const [msg, setMsg] = useState<string | null>(null);
  const [fontes, setFontes] = useState<FontesAgendamento>({});
  const dados = crm.dados;
  // 0.7.83: o que a extensão já guarda sobre retornos agendados (vínculos, cache de leads, lista Acompanhar, agendamentos do CRM). Só leitura local: nenhuma consulta ao CRM.
  // Relê quando os dados do CRM da extensão mudam (lembrete criado, concluído, excluído; lead reagendado), sem timer.
  useEffect(() => {
    let vivo = true;
    void (async () => {
      try {
        const [vinculos, cache, acomp, agend] = await Promise.all([
          crm.repo.lerChave<Record<string, number>>(CHAVES_CRM.vinculos),
          crm.repo.lerChave<Record<string, { lead?: LeadCrm }>>(CHAVES_CRM.leads),
          crm.repo.lerChave<{ leads?: LeadCrm[] }>(CHAVES_CRM.acompanhando),
          crm.repo.lerChave<{ itens?: Array<{ taskId?: number; venceEm?: number }> }>(CHAVES_CRM.agendamentos),
        ]);
        const porId = new Map<number, LeadCrm>();
        for (const e of Object.values(cache ?? {})) if (e?.lead) porId.set(e.lead.id, e.lead);
        for (const l of acomp?.leads ?? []) porId.set(l.id, l);
        const agendamentosCrm = (agend?.itens ?? []).filter((i): i is { taskId: number; venceEm: number } => typeof i?.taskId === 'number' && typeof i?.venceEm === 'number');
        if (vivo) setFontes({ ...(vinculos ? { vinculos } : {}), leads: [...porId.values()], agendamentosCrm });
      } catch {
        if (vivo) setFontes({});
      }
    })();
    return () => {
      vivo = false;
    };
  }, [crm.repo, dados]);
  if (!dados) return null;
  const { total, linhas, agendados } = contatosNaFaseComAgendados(dados, fase, crm.agora, LIMITE_NA_FASE, retornosAgendados(dados, crm.agora.getTime(), fontes));
  if (total === 0 && agendados.length === 0 && !mostrarVazio) return null;

  async function abrir(nome: string, telefone?: string) {
    setMsg(null);
    try {
      await abrirConversaNoWhatsApp(crm.repo, { nome, telefone });
    } catch {
      setMsg('Não consegui falar com a aba do WhatsApp Web. Abra web.whatsapp.com e recarregue a aba (F5).');
    }
  }

  return (
    <div className="cartao hoje-cartao" aria-label={titulo} data-fase-bloco={fase}>
      <div className="hoje-topo">
        <h3>
          <span className="linha-ponto" style={corEtq(corDaFase(fase))} aria-hidden="true" />
          {titulo} ({total})
          {agendados.length > 0 && <span className="suave" data-na-fase-agendados-contagem> · {agendados.length} {agendados.length === 1 ? 'agendado' : 'agendados'}</span>}
        </h3>
        {abrirFunil && (
          <button type="button" className="pequeno funil-link" onClick={() => abrirFunil(fase)}>
            Abrir o Funil
          </button>
        )}
      </div>
      {total === 0 && agendados.length > 0 ? (
        <p className="ajuda">Todos os desta fase já têm retorno agendado (veja em "Agendados").</p>
      ) : total === 0 ? (
        <p className="ajuda">Ninguém nesta fase. Para marcar, abra uma conversa no WhatsApp Web e use o painel Cliente (ícone de etiqueta no topo da conversa).</p>
      ) : (
        <ul className="lista" style={{ maxHeight: 'none' }}>
          {linhas.map((l) => (
            <li key={l.id} className="cliente-item" data-na-fase={l.id}>
              <div className="cliente-topo">
                <Nome nome={l.nome} />
                <button type="button" className="pequeno abrir" onClick={() => void abrir(l.nome, l.telefone)}>
                  Abrir conversa
                </button>
              </div>
              <div className="suave cliente-meta">
                <span className="na-fase-dias">Na fase: {textoDiasNaFase(l.diasNaFase)}</span>
                {' · '}
                <span className="na-fase-conversa">Última conversa: {l.ultimaInteracaoTexto || '—'}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
      {agendados.length > 0 && (
        <details data-na-fase-agendados>
          <summary>Agendados ({agendados.length})</summary>
          <ul className="lista" style={{ maxHeight: 'none' }}>
            {agendados.map((l) => (
              <li key={l.id} className="cliente-item" data-agendado={l.id}>
                <div className="cliente-topo">
                  <Nome nome={l.nome} />
                  <button type="button" className="pequeno" onClick={() => void abrir(l.nome, l.telefone)}>
                    Abrir conversa
                  </button>
                </div>
                <div className="suave cliente-meta">
                  <span className="na-fase-volta">{textoVoltaEm(l.voltaEm)}</span>
                </div>
              </li>
            ))}
          </ul>
        </details>
      )}
      <Repetidos crm={crm} escopo={[...linhas, ...agendados].map((l) => l.id)} />
      {msg && <p className="erro">{msg}</p>}
      {total > LIMITE_NA_FASE && (
        <p className="ajuda">Mostrando {LIMITE_NA_FASE} de {total}, os parados há mais tempo.</p>
      )}
      {(total > 0 || agendados.length > 0) && (
        <div className="botoes">
          <button type="button" className="pequeno" onClick={() => verTodos(fase)}>
            Ver todos na aba Clientes
          </button>
        </div>
      )}
    </div>
  );
}
