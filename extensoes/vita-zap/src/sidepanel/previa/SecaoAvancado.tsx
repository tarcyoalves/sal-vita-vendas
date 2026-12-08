// 0.7.87: seção "Avançado": contatos da agenda, última compra (CRM), conversa que saiu do WhatsApp Web e tempo sem conversa. Mesma lógica de antes.

import { FiltroCompra, FiltroSaiuDoWhatsapp, FiltroTempoSemConversa, type SituacaoDasCompras } from '../FiltrosAvancados';
import { Dica } from './SecaoFiltro';
import type { EstadoFiltrosPrevia } from './resumo-filtros';

interface Props {
  estado: EstadoFiltrosPrevia;
  mudar: (p: Partial<EstadoFiltrosPrevia>) => void;
  comLogin: boolean;
  compras: SituacaoDasCompras;
  aoConsultarCompras: () => void;
}

export function SecaoAvancado({ estado, mudar, comLogin, compras, aoConsultarCompras }: Props) {
  const aoMudarExtras = (extras: EstadoFiltrosPrevia['extras']) => mudar({ extras });
  return (
    <>
      <label className="check" style={{ margin: '4px 0 0', display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13, fontWeight: 500 }}>
        <input type="checkbox" checked={estado.incluirSemConversa} onChange={(e) => mudar({ incluirSemConversa: e.target.checked })} />
        <span>Incluir contatos salvos da agenda (mesmo se a busca do WhatsApp não exibir a data da conversa)</span>
      </label>
      <Dica curta="Contatos da agenda sem conversa anterior ficam de fora, a não ser que você marque." />
      <FiltroCompra valor={estado.extras} aoMudar={aoMudarExtras} comLogin={comLogin} compras={compras} aoConsultarCompras={aoConsultarCompras} />
      <FiltroSaiuDoWhatsapp valor={estado.extras} aoMudar={aoMudarExtras} />
      <FiltroTempoSemConversa valor={estado.extras} aoMudar={aoMudarExtras} />
    </>
  );
}
