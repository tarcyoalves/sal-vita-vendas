// 0.7.87: o bloco "Conferir um contato" da Prévia (digite parte do nome e veja em qual regra ele entrou ou ficou de fora). Só leitura do que já foi varrido.

import { conferirContatos, formatarDataHoraBr, resumoDaVarredura, TEXTO_NENHUM_CONTATO_VARRIDO } from '../../shared/conferir-contato';
import { formatarDataBr } from '../../shared/datas';

interface Props {
  valor: string;
  aoMudar: (v: string) => void;
  resumoVarredura: ReturnType<typeof resumoDaVarredura>;
  resultado: ReturnType<typeof conferirContatos>;
}

export function ConferirUmContato({ valor, aoMudar, resumoVarredura, resultado }: Props) {
  return (
    <div style={{ marginTop: 10, padding: '8px 10px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 6, fontSize: 12 }}>
      <label style={{ fontWeight: 600 }}>
        Conferir um contato
        <input aria-label="Conferir um contato" value={valor} onChange={(e) => aoMudar(e.target.value)} placeholder="digite parte do nome (mínimo 2 letras)" />
      </label>
      <p className="ajuda" style={{ margin: '4px 0' }}>
        {resumoVarredura.total} contato{resumoVarredura.total === 1 ? ' varrido' : 's varridos'}
        {resumoVarredura.ultimaVarreduraEm ? ` · última varredura em ${formatarDataHoraBr(resumoVarredura.ultimaVarreduraEm)}` : ''}
      </p>
      {resultado.valida && resultado.total === 0 && (
        <p className="aviso" style={{ margin: '4px 0' }}>
          {TEXTO_NENHUM_CONTATO_VARRIDO}
        </p>
      )}
      {resultado.total > 0 && (
        <>
          <ul className="lista" aria-label="Resultado da conferência">
            {resultado.itens.map((i) => (
              <li key={i.chave}>
                <b>{i.nome}</b> — <b>{i.rotulo}</b>
                <br />
                <small>
                  {i.motivo}
                  {i.ultimaConversa ? ` · última conversa ${formatarDataBr(i.ultimaConversa)}` : ' · última conversa sem data'}
                </small>
              </li>
            ))}
          </ul>
          {resultado.total > resultado.itens.length && (
            <p className="ajuda" style={{ margin: '4px 0' }}>
              Mostrando {resultado.itens.length} de {resultado.total}; digite mais letras para afinar.
            </p>
          )}
        </>
      )}
    </div>
  );
}
