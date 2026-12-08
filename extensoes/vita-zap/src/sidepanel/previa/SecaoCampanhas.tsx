// 0.7.87: seção "Campanhas anteriores": prazo sem repetir campanha e resultado de campanha anterior. Mesma lógica de antes.

import { DIAS_SEM_REPETIR } from '../../shared/constantes';
import { FiltroCampanhaAnterior, type CampanhaParaEscolher } from '../FiltrosAvancados';
import type { EstadoFiltrosPrevia } from './resumo-filtros';

interface Props {
  estado: EstadoFiltrosPrevia;
  mudar: (p: Partial<EstadoFiltrosPrevia>) => void;
  campanhas: CampanhaParaEscolher[];
  nomeDaUltima: string | null;
}

export function SecaoCampanhas({ estado, mudar, campanhas, nomeDaUltima }: Props) {
  return (
    <>
      <label>
        Excluir quem recebeu campanha há menos de (dias, mínimo {DIAS_SEM_REPETIR})
        <input type="number" min={DIAS_SEM_REPETIR} value={estado.dias} onChange={(e) => mudar({ dias: Math.max(DIAS_SEM_REPETIR, Number(e.target.value) || DIAS_SEM_REPETIR) })} />
      </label>
      <div style={{ height: 8 }} />
      <FiltroCampanhaAnterior valor={estado.extras} aoMudar={(extras) => mudar({ extras })} campanhas={campanhas} nomeDaUltima={nomeDaUltima} />
    </>
  );
}
