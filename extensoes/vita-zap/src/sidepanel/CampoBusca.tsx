// Campo de busca único do painel (0.7.97): Clientes, Funil e Transportes usam o mesmo desenho (lupa, limpar).

interface Props {
  id: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  rotulo?: string;
  'aria-label'?: string;
  'data-testid'?: string;
}

export function CampoBusca({ id, value, onChange, placeholder, rotulo, ...resto }: Props) {
  return (
    <div className="busca-bloco">
      {rotulo && (
        <label htmlFor={id} className="rotulo-campo">
          {rotulo}
        </label>
      )}
      <div className="campo-com-icone">
        <span className="icone-busca" aria-hidden="true">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
        </span>
        <input id={id} type="search" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} {...resto} />
        {value && (
          <button type="button" className="btn-limpar-busca" onClick={() => onChange('')} title="Limpar busca" aria-label="Limpar busca">
            ✕
          </button>
        )}
      </div>
    </div>
  );
}
