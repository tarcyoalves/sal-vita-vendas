import { LIMITE_CONFERENCIA_AUTOMATICA } from '../shared/conversa-minha';
import { pararConferenciaAuto, useConferenciaAuto } from './conferencia-automatica';

interface Props {
  /** Clique em "Conferir os próximos N": quem chama inicia a rodada (origem "proximos"). */
  aoConferirProximos: () => void;
  /** Por que não dá para ler conversas agora (WhatsApp ocupado com outra coisa), ou null. */
  bloqueio?: string | null;
}

/** Progresso, Parar, resumo e "Conferir os próximos N" da conferência automática (a mesma coisa na Varredura e na Prévia). */
export function ConferenciaAuto({ aoConferirProximos, bloqueio = null }: Props) {
  const e = useConferenciaAuto();
  if (!e.rodando && !e.resumo && !e.aviso && e.restantes === 0) return null;
  return (
    <div data-conferencia-auto>
      {e.rodando && (
        <p role="status" className="aviso" style={{ fontSize: 12, margin: '6px 0', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span>
            Conferindo automaticamente {e.feitos} de {e.total}
            {e.nome ? `: ${e.nome}` : ''} (só leitura: nada é digitado nem enviado)
          </span>
          <button type="button" className="pequeno" onClick={pararConferenciaAuto}>
            Parar
          </button>
        </p>
      )}
      {!e.rodando && e.resumo && (
        <p role="status" className="info" style={{ fontSize: 12, margin: '6px 0' }} data-conferencia-resumo>
          {e.resumo}
        </p>
      )}
      {!e.rodando && e.aviso && <p className="aviso" style={{ fontSize: 12, margin: '6px 0' }}>{e.aviso}</p>}
      {!e.rodando && e.restantes > 0 && (
        <p style={{ fontSize: 12, margin: '6px 0' }}>
          <button type="button" className="pequeno" onClick={aoConferirProximos} disabled={bloqueio != null} title={bloqueio ? `Agora não: ${bloqueio}.` : `Abre cada conversa só para ler (até ${LIMITE_CONFERENCIA_AUTOMATICA} por vez). Não escreve nem envia nada.`}>
            Conferir os próximos {Math.min(e.restantes, LIMITE_CONFERENCIA_AUTOMATICA)}
          </button>
        </p>
      )}
    </div>
  );
}
