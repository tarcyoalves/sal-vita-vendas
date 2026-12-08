// 0.7.87: o cartão "Filtros" da Prévia. No topo, só o essencial (nome, região, período da última conversa, "só minha") e um resumo de uma linha com
// "Limpar"; o resto fica em seções recolhíveis, fechadas por padrão (abrem sozinhas quando têm filtro ativo, com um selo da quantidade). Todos os
// controles são os mesmos de antes e mexem nos mesmos estados da Prévia: só a organização mudou. A lógica de quem entra continua em shared/filtros*.ts.

import type { ReactNode } from 'react';
import type { GrupoEtiqueta } from '../../shared/crm-tipos';
import { ContadorAoVivo, type CampanhaParaEscolher, type SituacaoDasCompras } from '../FiltrosAvancados';
import { FiltrosEssenciais } from './FiltrosEssenciais';
import { SecaoAvancado } from './SecaoAvancado';
import { SecaoCampanhas } from './SecaoCampanhas';
import { SecaoFase } from './SecaoFase';
import { SecaoFiltro } from './SecaoFiltro';
import { SecaoNome } from './SecaoNome';
import { SecaoTags, type TagDoCatalogo } from './SecaoTags';
import { contarPorSecao, haFiltroParaLimpar, textoDoResumo, type EstadoFiltrosPrevia, type IdSecao } from './resumo-filtros';

interface Props {
  estado: EstadoFiltrosPrevia;
  mudar: (p: Partial<EstadoFiltrosPrevia>) => void;
  /** "Limpar" do resumo: volta os filtros ao padrão (menos "Só conversa minha" e "Palavra inteira"). */
  aoLimpar: () => void;
  contador: { entram: number; revisar: number; aviso: string | null };
  /** Há contato com região a conferir (mostra "Mostrar para revisar..."). */
  temRegiao: boolean;
  catalogoTags: TagDoCatalogo[];
  gruposEtiqueta: GrupoEtiqueta[];
  criarEtiqueta?: (nome: string, cor: string) => Promise<{ erro: string } | { nome: string }>;
  comLogin: boolean;
  compras: SituacaoDasCompras;
  aoConsultarCompras: () => void;
  campanhas: CampanhaParaEscolher[];
  nomeDaUltima: string | null;
  /** O resto do cartão (contagem, conferência, motivos de exclusão...), que continua na Prévia. */
  children?: ReactNode;
}

export function FiltrosPrevia({ estado, mudar, aoLimpar, contador, temRegiao, catalogoTags, gruposEtiqueta, criarEtiqueta, comLogin, compras, aoConsultarCompras, campanhas, nomeDaUltima, children }: Props) {
  const n: Record<IdSecao, number> = contarPorSecao(estado);
  return (
    <div className="cartao" data-filtros-previa>
      <h3>Filtros</h3>
      <ContadorAoVivo entram={contador.entram} revisar={contador.revisar} aviso={contador.aviso} />
      <div className="resumo-filtros" role="status" data-resumo-filtros>
        <span>{textoDoResumo(estado)}</span>
        {haFiltroParaLimpar(estado) && (
          <button type="button" className="pequeno" data-limpar-filtros onClick={aoLimpar}>
            Limpar
          </button>
        )}
      </div>
      <FiltrosEssenciais estado={estado} mudar={mudar} temRegiao={temRegiao} />

      <SecaoFiltro id="nome" titulo="Mais filtros de nome" ativos={n.nome}>
        <SecaoNome estado={estado} mudar={mudar} />
      </SecaoFiltro>
      <SecaoFiltro id="tags" titulo="Tags e etiquetas" ativos={n.tags}>
        <SecaoTags estado={estado} mudar={mudar} catalogoTags={catalogoTags} gruposEtiqueta={gruposEtiqueta} {...(criarEtiqueta ? { criarEtiqueta } : {})} />
      </SecaoFiltro>
      <SecaoFiltro id="fase" titulo="Fase e funil" ativos={n.fase}>
        <SecaoFase estado={estado} mudar={mudar} />
      </SecaoFiltro>
      <SecaoFiltro id="campanhas" titulo="Campanhas anteriores" ativos={n.campanhas}>
        <SecaoCampanhas estado={estado} mudar={mudar} campanhas={campanhas} nomeDaUltima={nomeDaUltima} />
      </SecaoFiltro>
      <SecaoFiltro id="avancado" titulo="Avançado" ativos={n.avancado}>
        <SecaoAvancado estado={estado} mudar={mudar} comLogin={comLogin} compras={compras} aoConsultarCompras={aoConsultarCompras} />
      </SecaoFiltro>
      {children}
    </div>
  );
}
