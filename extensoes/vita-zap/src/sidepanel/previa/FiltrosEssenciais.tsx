// 0.7.87: o que fica SEMPRE visível nos filtros da Prévia: "Nome contém", região (UF ou DDD), período da última conversa (com atalhos de 21/45/60/90 dias)
// e a regra de segurança "Só contatos com conversa já feita por mim". Mesma lógica de antes; só mudou de lugar.

import { diferencaDias, formatarDataBr, hojeNoFuso, somarDias } from '../../shared/datas';
import { DDDS_POR_UF, ddsDaUf, incluirDddsDaUf, lerRegiao } from '../../shared/regiao';
import { Dica } from './SecaoFiltro';
import { ATALHOS_DIAS_SEM_CONVERSA, type EstadoFiltrosPrevia } from './resumo-filtros';

interface Props {
  estado: EstadoFiltrosPrevia;
  mudar: (p: Partial<EstadoFiltrosPrevia>) => void;
  /** Quantos contatos varridos têm região a conferir (só então aparece "Mostrar para revisar..."). */
  temRegiao: boolean;
}

export function FiltrosEssenciais({ estado, mudar, temRegiao }: Props) {
  const regiaoLida = lerRegiao(estado.regiao);
  const hoje = hojeNoFuso(new Date());
  return (
    <div data-filtros-essenciais>
      <label>
        Nome contém (separe por vírgula)
        <input value={estado.contem} onChange={(e) => mudar({ contem: e.target.value })} />
      </label>
      <label>
        Região (UF ou DDD, separados por vírgula)
        <input aria-label="Região" value={estado.regiao} onChange={(e) => mudar({ regiao: e.target.value })} placeholder="ex.: PR, 41, 45, 46" aria-invalid={regiaoLida.erros.length > 0} />
      </label>
      {regiaoLida.erros.length > 0 && (
        <p className="aviso" role="alert" style={{ margin: '4px 0' }}>
          Região inválida: {regiaoLida.erros.join('; ')}. Use a sigla do estado (PR) ou o DDD de 2 dígitos (45).
        </p>
      )}
      {regiaoLida.ufs
        .filter((uf) => ddsDaUf(uf).some((d) => !regiaoLida.ddds.includes(d)))
        .map((uf) => (
          <button key={uf} type="button" className="pequeno" style={{ fontSize: 11, padding: '2px 8px', margin: '2px 6px 2px 0' }} onClick={() => mudar({ regiao: incluirDddsDaUf(estado.regiao, uf) })}>
            + incluir os DDDs de {uf} ({DDDS_POR_UF[uf].join(', ')})
          </button>
        ))}
      <Dica
        curta="Vale a sigla no nome ou o DDD do telefone. Vazio = sem filtro de região."
        longa={'Atende quem tem a UF como palavra no nome ("... SALTO DO LONTRA PR") ou o DDD no telefone que a extensão já conhece. Sem a UF no nome e sem telefone conhecido, o contato fica FORA (o motivo aparece na lista). Vazio = sem filtro de região.'}
      />
      {temRegiao && (
        <label className="check" style={{ margin: '4px 0', display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13, fontWeight: 500 }}>
          <input type="checkbox" aria-label="Mostrar para revisar quem não dá para conferir a região" checked={estado.regiaoMostrarIncertos} onChange={(e) => mudar({ regiaoMostrarIncertos: e.target.checked })} />
          <span>Mostrar para revisar quem não dá para conferir a região</span>
        </label>
      )}

      <div className="atalhos-dias" role="group" aria-label="Atalhos do período da última conversa">
        <span>Sem conversa há:</span>
        {ATALHOS_DIAS_SEM_CONVERSA.map((n) => {
          const data = somarDias(hoje, -n);
          return (
            <button key={n} type="button" className="pequeno" aria-pressed={estado.antesDe === data} title={`Última conversa até ${formatarDataBr(data)}`} onClick={() => mudar({ antesDe: estado.antesDe === data ? '' : data })}>
              {n} dias ou mais
            </button>
          );
        })}
      </div>
      <div className="linha2">
        <label>
          Última conversa até o dia (inclusive)
          <input type="date" value={estado.antesDe} onChange={(e) => mudar({ antesDe: e.target.value })} />
        </label>
        <label>
          Última conversa a partir de (inclusive)
          <input type="date" value={estado.depoisDe} onChange={(e) => mudar({ depoisDe: e.target.value })} />
        </label>
      </div>
      {estado.antesDe && (
        <p style={{ margin: '2px 0 8px 0', fontSize: 11, color: '#0369a1', background: '#f0f9ff', padding: '4px 8px', borderRadius: 4 }}>
          Filtra contatos cuja última conversa ocorreu até {formatarDataBr(estado.antesDe)} (mais de {diferencaDias(hoje, estado.antesDe)} dias atrás). Conversas mais recentes ficam de fora.
        </p>
      )}
      <label className="check" style={{ margin: '8px 0 0 0', display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 12, fontWeight: 500 }}>
        <input type="checkbox" checked={estado.soMinha} onChange={(e) => mudar({ soMinha: e.target.checked })} />
        <span>Só contatos com conversa já feita por mim (atendente)</span>
      </label>
    </div>
  );
}
