// 0.7.87: peças de tela dos filtros da Prévia. `SecaoFiltro` é uma seção recolhível (<details>): fechada por padrão, mostra um selo com a quantidade de
// filtros ativos e abre sozinha quando há algum ativo ao carregar (ou quando uma rotina/restauração passa a ativar um). `Dica` é a explicação de UMA linha com
// um "?" que abre a explicação completa (o texto completo continua na tela, só recolhido).

import { useEffect, useRef, useState, type ReactNode } from 'react';

interface PropsSecao {
  id: string;
  titulo: string;
  /** Quantos filtros desta seção estão ativos (0 = nenhum). */
  ativos: number;
  children: ReactNode;
}

export function SecaoFiltro({ id, titulo, ativos, children }: PropsSecao) {
  const [aberta, setAberta] = useState(ativos > 0);
  const antes = useRef(ativos);
  // Ativou um filtro por fora (rotina aplicada, filtros restaurados): abre. Nunca fecha sozinha.
  useEffect(() => {
    if (antes.current === 0 && ativos > 0) setAberta(true);
    antes.current = ativos;
  }, [ativos]);
  return (
    <details className="secao-filtro" data-secao-filtro={id} open={aberta} onToggle={(e) => setAberta((e.currentTarget as HTMLDetailsElement).open)}>
      <summary>
        <span>{titulo}</span>
        {ativos > 0 && (
          <span className="selo-filtros" data-selo-secao={id} aria-label={`${ativos} ${ativos === 1 ? 'filtro ativo' : 'filtros ativos'}`}>
            {ativos}
          </span>
        )}
      </summary>
      <div className="secao-filtro-corpo">{children}</div>
    </details>
  );
}

export function Dica({ curta, longa }: { curta: string; longa?: ReactNode }) {
  return (
    <div className="dica-filtro">
      <span className="ajuda">{curta}</span>
      {longa != null && (
        <details className="dica-mais">
          <summary aria-label="Mais explicação" title="Mais explicação">
            ?
          </summary>
          <div className="ajuda">{longa}</div>
        </details>
      )}
    </div>
  );
}
