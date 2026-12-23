// Navegação do painel (0.8.0): áreas com ícone numa linha e, embaixo, as abas da área aberta. Voltar a uma área abre a última aba usada nela
// (uma campanha em andamento não obriga a refazer o caminho). "Dados" é uma área como as outras: fica no fim, como configuração.

import { useEffect, useRef } from 'react';
import { ABAS, AREAS, areaDaAba, type Aba, type AreaId } from './abas';
import { IconeNav } from './icones';

interface Props {
  aba: Aba;
  aoIr: (aba: Aba) => void;
  /** Lembretes vencidos (número no ícone). */
  vencidos: number;
  /** Há cliente em acompanhamento com lembrete vencido. */
  alertaAcompanhar: boolean;
  rotuloAcompanhar: string;
}

export function Navegacao({ aba, aoIr, vencidos, alertaAcompanhar, rotuloAcompanhar }: Props) {
  const area = areaDaAba(aba);
  const ultima = useRef<Partial<Record<AreaId, Aba>>>({});
  useEffect(() => {
    ultima.current[area] = aba;
  }, [area, aba]);

  return (
    <nav className="abas" aria-label="Navegação do painel">
      <div className="areas">
        {AREAS.map((a) => {
          const ativa = a.id === area;
          const alerta = a.id === 'clientes' && alertaAcompanhar;
          return (
            <button key={a.id} type="button" data-area={a.id} className={ativa ? 'ativa' : ''} aria-current={ativa ? 'page' : undefined} title={alerta ? 'Há cliente em acompanhamento com lembrete vencido' : undefined} onClick={() => aoIr(ativa ? a.abas[0] : (ultima.current[a.id] ?? a.abas[0]))}>
              <span className="area-icone">
                <IconeNav id={a.id} />
                {a.id === 'lembretes' && vencidos > 0 && <span className="area-selo" aria-hidden="true">{vencidos > 99 ? '99+' : vencidos}</span>}
                {alerta && <span className="area-ponto" aria-hidden="true" />}
              </span>
              <span className="area-rotulo">{a.rotulo}</span>
            </button>
          );
        })}
      </div>
      {AREAS.filter((a) => a.abas.length > 1).map((a) => (
        <div key={a.id} className="subabas" data-subabas={a.id} hidden={a.id !== area}>
          {a.abas.map((id) => {
            const alerta = id === 'acompanhar' && alertaAcompanhar;
            return (
              <button key={id} type="button" data-aba={id} className={`${id === aba ? 'ativa' : ''}${alerta ? ' alerta' : ''}`.trim()} aria-current={id === aba ? 'page' : undefined} onClick={() => aoIr(id)}>
                {id === 'acompanhar' ? rotuloAcompanhar : id === 'clientes' ? 'Todos' : ABAS.find((x) => x.id === id)!.rotulo}
              </button>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
