// "Não enviar mais": escolher o prazo (0.7.68). Por 30/60/90 dias, até uma data, ou nunca mais (definitivo), com observação opcional.
// O padrão é "Nunca mais" (o comportamento de sempre). Pausa com prazo vale só neste computador.

import { useState } from 'react';
import { erroDaEscolha, ESCOLHA_DEFINITIVA, MAX_OBS, TEXTO_PAUSA_SO_AQUI, type EscolhaBloqueio, type PrazoEscolhido } from '../shared/bloqueio';
import { hojeNoFuso } from '../shared/datas';

type Opcao = 'definitivo' | '30' | '60' | '90' | 'data';

export const ROTULO_OPCAO: Record<Opcao, string> = {
  '30': 'Por 30 dias',
  '60': 'Por 60 dias',
  '90': 'Por 90 dias',
  data: 'Até uma data',
  definitivo: 'Nunca mais (definitivo)',
};

interface Props {
  titulo: string;
  /** Quem será bloqueado (nomes ou "N contatos"). */
  alvo: string;
  aoConfirmar: (escolha: EscolhaBloqueio) => void | Promise<void>;
  aoCancelar: () => void;
  /** Valor inicial (edição). */
  inicial?: EscolhaBloqueio;
  rotuloConfirmar?: string;
  /** 0.7.91 (aba Clientes): "Nunca mais (lista negra)" vem primeiro e em destaque. */
  listaNegra?: boolean;
}

function opcaoDe(p: PrazoEscolhido): Opcao {
  return p.tipo === 'definitivo' ? 'definitivo' : p.tipo === 'dias' ? (String(p.dias) as Opcao) : 'data';
}

export function EscolherBloqueio({ titulo, alvo, aoConfirmar, aoCancelar, inicial = ESCOLHA_DEFINITIVA, rotuloConfirmar = 'Confirmar', listaNegra = false }: Props) {
  const [opcao, setOpcao] = useState<Opcao>(opcaoDe(inicial.prazo));
  const [data, setData] = useState(inicial.prazo.tipo === 'data' ? inicial.prazo.data : '');
  const [obs, setObs] = useState(inicial.obs ?? '');
  const [erro, setErro] = useState<string | null>(null);
  const hoje = hojeNoFuso(new Date());

  function montar(): EscolhaBloqueio {
    const prazo: PrazoEscolhido = opcao === 'definitivo' ? { tipo: 'definitivo' } : opcao === 'data' ? { tipo: 'data', data } : { tipo: 'dias', dias: Number(opcao) as 30 | 60 | 90 };
    return { prazo, obs };
  }

  return (
    <div className="cartao" role="dialog" aria-label={titulo} data-escolher-bloqueio>
      <h3>{titulo}</h3>
      <p className="ajuda">{alvo}</p>
      <label>
        Prazo
        <select value={opcao} onChange={(e) => setOpcao(e.target.value as Opcao)}>
          {(listaNegra ? (['definitivo', '30', '60', '90', 'data'] as const) : (['30', '60', '90', 'data', 'definitivo'] as const)).map((o) => (
            <option key={o} value={o}>
              {listaNegra && o === 'definitivo' ? 'Nunca mais (lista negra)' : ROTULO_OPCAO[o]}
            </option>
          ))}
        </select>
      </label>
      {opcao === 'data' && (
        <label>
          Não enviar até (inclusive)
          <input type="date" min={hoje} value={data} onChange={(e) => setData(e.target.value)} />
        </label>
      )}
      <label>
        Observação (opcional, até {MAX_OBS} caracteres)
        <input value={obs} maxLength={MAX_OBS} onChange={(e) => setObs(e.target.value)} placeholder="ex.: pediu para falar só em março" />
      </label>
      {opcao === 'definitivo' ? (
        <p className="ajuda">Definitivo: bloqueia campanha, cobrança, reativação e Pedir à IA para sempre; vale para a equipe depois que o CRM confirmar.</p>
      ) : (
        <p className="aviso">
          Pausa: bloqueia as mesmas coisas até o fim do dia escolhido (Fortaleza) e depois o contato volta a ser avaliado sozinho. {TEXTO_PAUSA_SO_AQUI}
        </p>
      )}
      {erro && <p className="erro">{erro}</p>}
      <div className="botoes">
        <button
          type="button"
          className="perigo"
          onClick={() => {
            const e = montar();
            const mensagem = erroDaEscolha(e, new Date());
            if (mensagem) {
              setErro(mensagem);
              return;
            }
            setErro(null);
            void aoConfirmar(e);
          }}
        >
          {rotuloConfirmar}
        </button>
        <button type="button" onClick={aoCancelar}>
          Cancelar
        </button>
      </div>
    </div>
  );
}
