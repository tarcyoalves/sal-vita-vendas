// 0.7.87: seção "Fase e funil": fase do funil do CRM, "aguardando resposta" e grupo da Triagem. Mesma lógica de antes.

import { FASES } from '../../shared/crm-tipos';
import { FiltroGrupoTriagem } from '../FiltrosAvancados';
import type { EstadoFiltrosPrevia } from './resumo-filtros';

export function SecaoFase({ estado, mudar }: { estado: EstadoFiltrosPrevia; mudar: (p: Partial<EstadoFiltrosPrevia>) => void }) {
  const fases = estado.fasesSelecionadas;
  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
        <span style={{ fontWeight: 600, fontSize: 13 }}>Fase do Funil do CRM (opcional)</span>
        {fases.length > 0 && (
          <button type="button" onClick={() => mudar({ fasesSelecionadas: [] })} style={{ background: 'none', border: 'none', color: '#dc2626', fontSize: 11, cursor: 'pointer', textDecoration: 'underline' }}>
            Limpar fases
          </button>
        )}
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {FASES.map((f) => {
          const ativa = fases.includes(f.id);
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => mudar({ fasesSelecionadas: ativa ? fases.filter((x) => x !== f.id) : [...fases, f.id] })}
              style={{ fontSize: 11, padding: '2px 8px', borderRadius: 12, border: `1px solid ${f.cor}`, background: ativa ? f.cor : '#fff', color: ativa ? '#fff' : f.cor, fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4 }}
            >
              <span style={{ width: 7, height: 7, borderRadius: '50%', background: ativa ? '#fff' : f.cor }} />
              <span>{f.rotulo}</span>
              {ativa && <span>✓</span>}
            </button>
          );
        })}
      </div>
      <label className="check" style={{ margin: '10px 0 8px 0', display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 12, fontWeight: 500 }}>
        <input type="checkbox" checked={estado.aguardandoResposta} onChange={(e) => mudar({ aguardandoResposta: e.target.checked })} />
        <span>Apenas quem está aguardando resposta (você falou por último)</span>
      </label>
      <FiltroGrupoTriagem valor={estado.extras} aoMudar={(extras) => mudar({ extras })} />
    </>
  );
}
