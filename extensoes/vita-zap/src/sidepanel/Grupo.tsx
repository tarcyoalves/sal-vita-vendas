// Parte da aba Dados que abre e fecha (0.8.0): a aba mostra só os títulos; nada foi tirado, cada controle continua dentro do seu grupo.
// O id fica no grupo, então quem leva a uma parte (índice antigo, "restaurar") continua achando pelo mesmo nome.

import { useEffect, useState, type ReactNode, type Ref } from 'react';

interface Props {
  id: string;
  titulo: string;
  /** Texto curto ao lado do título (situação); com `alerta`, em destaque. */
  situacao?: string | null;
  alerta?: boolean;
  /** Abre sozinho quando vira verdadeiro (ex.: pedido de restauração). */
  abrir?: boolean;
  refGrupo?: Ref<HTMLDetailsElement>;
  children: ReactNode;
}

export function Grupo({ id, titulo, situacao, alerta, abrir, refGrupo, children }: Props) {
  const [aberto, setAberto] = useState(Boolean(abrir));
  useEffect(() => {
    if (abrir) setAberto(true);
  }, [abrir]);
  return (
    <details className="grupo" id={id} ref={refGrupo} open={aberto} onToggle={(e) => e.target === e.currentTarget && setAberto(e.currentTarget.open)}>
      <summary data-indice={id}>
        <span className="linha-titulo">{titulo}</span>
        {situacao && <span className={alerta ? 'grupo-situacao grupo-alerta' : 'grupo-situacao'}>{situacao}</span>}
      </summary>
      {children}
    </details>
  );
}
