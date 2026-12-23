// Nome do contato em destaque, com o lugar em segundo plano (0.8.0). O texto completo continua no elemento (title e leitor de tela).
import { partesDoNome } from '../shared/nome-exibido';

export function Nome({ nome, className }: { nome: string; className?: string }) {
  const p = partesDoNome(nome);
  return (
    <b className={className ? `nome ${className}` : 'nome'} title={nome}>
      {p.prefixo && <span className="so-leitor">{p.prefixo}</span>}
      {p.principal}
      {p.resto && <span className="nome-resto">{p.resto}</span>}
    </b>
  );
}
