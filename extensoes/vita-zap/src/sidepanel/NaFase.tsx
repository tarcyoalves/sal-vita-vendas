// Blocos "Em negociação" e "Orçamento" da aba Hoje (0.7.70): quem está nessa fase do funil, há quantos dias, quando foi a
// última conversa e um botão para abrir a conversa. SÓ LEITURA do CRM local (nada é enviado; "Abrir conversa" só abre a conversa).

import { useState } from 'react';
import { abrirConversaNoWhatsApp } from '../shared/crm-acoes';
import { contatosNaFase } from '../shared/crm-clientes';
import { corDaFase, type Fase } from '../shared/crm-tipos';
import type { CrmPainel } from './crm';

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
  if (!crm.dados) return null;
  const { total, linhas } = contatosNaFase(crm.dados, fase, crm.agora, LIMITE_NA_FASE);
  if (total === 0 && !mostrarVazio) return null;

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
          <span className="etq etq-fase" style={{ background: corDaFase(fase), marginRight: 6 }} aria-hidden="true">&nbsp;</span>
          {titulo} ({total})
        </h3>
        {abrirFunil && (
          <button type="button" className="pequeno funil-link" onClick={() => abrirFunil(fase)}>
            Abrir o Funil
          </button>
        )}
      </div>
      {total === 0 ? (
        <p className="ajuda">Ninguém nesta fase. Para marcar, abra uma conversa no WhatsApp Web e use o painel Cliente (ícone de etiqueta no topo da conversa).</p>
      ) : (
        <ul className="lista" style={{ maxHeight: 'none' }}>
          {linhas.map((l) => (
            <li key={l.id} className="cliente-item" data-na-fase={l.id}>
              <div className="cliente-topo">
                <b title={l.nome}>{l.nome}</b>
                <button type="button" className="pequeno primario" onClick={() => void abrir(l.nome, l.telefone)}>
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
      {msg && <p className="erro">{msg}</p>}
      {total > LIMITE_NA_FASE && (
        <p className="ajuda">Mostrando {LIMITE_NA_FASE} de {total}, os parados há mais tempo.</p>
      )}
      {total > 0 && (
        <div className="botoes">
          <button type="button" className="pequeno" onClick={() => verTodos(fase)}>
            Ver todos na aba Clientes
          </button>
        </div>
      )}
    </div>
  );
}
