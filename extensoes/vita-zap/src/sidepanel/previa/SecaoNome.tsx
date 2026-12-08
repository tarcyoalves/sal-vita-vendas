// 0.7.87: seção "Mais filtros de nome": "Nome NÃO contém" e "Palavra inteira" (a explicação longa virou dica de uma linha com "?").

import { Dica } from './SecaoFiltro';
import type { EstadoFiltrosPrevia } from './resumo-filtros';

export function SecaoNome({ estado, mudar }: { estado: EstadoFiltrosPrevia; mudar: (p: Partial<EstadoFiltrosPrevia>) => void }) {
  return (
    <>
      <label>
        Nome NÃO contém
        <input value={estado.naoContem} onChange={(e) => mudar({ naoContem: e.target.value })} placeholder="ex.: FORNECEDOR" />
      </label>
      <label className="check" style={{ margin: '4px 0', display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13, fontWeight: 500 }}>
        <input type="checkbox" aria-label="Palavra inteira" checked={estado.palavraInteira} onChange={(e) => mudar({ palavraInteira: e.target.checked })} />
        <span>Palavra inteira</span>
      </label>
      <Dica
        curta={'Ligado: "PR" casa só com a palavra PR, não com "COMPRAS".'}
        longa={'Ligado: "PR" só casa com a palavra PR ("CLIENTE (PR)", "X-PR"), não com "COMPRAS". Vários termos separados por vírgula precisam estar todos no nome; "salto do lontra" casa como sequência. Desligado: casa por pedaço do nome.'}
      />
    </>
  );
}
