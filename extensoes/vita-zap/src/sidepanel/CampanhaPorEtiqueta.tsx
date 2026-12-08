// "Nova campanha por etiqueta" (0.7.80), no topo da aba 3. Envio. Escolhe 1 ou mais etiquetas (internas ou de cliente), o modo (qualquer uma ou todas) e,
// se quiser, etiquetas que o contato NÃO pode ter. A lista passa a ser de TODOS os contatos anotados com elas (mesmo os que a varredura nunca viu), sem os filtros de
// nome, região, data e "só conversa minha" (só para esta campanha: a Prévia normal não muda). O resto (texto com variações, anexos, prévia com entram/fora e o motivo,
// todas as travas, envio manual ou automático, histórico e relatório) é a própria Prévia. Nada aqui envia mensagem.

import { agruparPorAba, grupoDaEtiqueta } from '../shared/grupos-etiqueta';
import { useEffect, useMemo, useState, type ComponentProps } from 'react';
import { contatosDaCampanhaPorEtiqueta, descreverModoEtiqueta, MODO_ETIQUETA_VAZIO, type ModoEtiqueta } from '../shared/campanha-etiqueta';
import { origemDaEtiqueta, ROTULO_ORIGEM } from '../shared/carteira-remoto';
import type { ModoTags } from '../shared/filtros-avancados';
import { Previa } from './Previa';

type PropsPrevia = ComponentProps<typeof Previa> & {
  /** 0.7.86: a aba Transportes pede uma campanha para a lista filtrada (o `nonce` muda a cada pedido). */
  listaExterna?: { nonce: number; modo: ModoEtiqueta } | null;
};

export function PreviaComCampanhaPorEtiqueta(todas: PropsPrevia) {
  const { listaExterna, ...props } = todas;
  const { crm, dados } = props;
  const [escolhendo, setEscolhendo] = useState(false);
  const [modo, setModo] = useState<ModoEtiqueta | null>(null);
  const [marcadas, setMarcadas] = useState<string[]>([]);
  const [modoTags, setModoTags] = useState<ModoTags>('qualquer');
  const [naoTem, setNaoTem] = useState<string[]>([]);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (listaExterna) {
      setModo(listaExterna.modo);
      setEscolhendo(false);
    }
  }, [listaExterna]);

  const etiquetas = crm?.dados?.etiquetas ?? [];
  const personalizados = crm?.dados?.config.gruposEtiqueta ?? [];
  const contagem = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of Object.values(crm?.dados?.contatos ?? {})) for (const id of c.etiquetas) m.set(id, (m.get(id) ?? 0) + 1);
    return m;
  }, [crm?.dados?.contatos]);

  const dadosEfetivos = useMemo(
    () => (modo && crm?.dados ? { ...dados, contatos: contatosDaCampanhaPorEtiqueta(crm.dados, dados.contatos, modo, new Date()) } : dados),
    [modo, crm?.dados, dados],
  );

  function alternar(lista: string[], id: string, definir: (l: string[]) => void) {
    definir(lista.includes(id) ? lista.filter((x) => x !== id) : [...lista, id]);
  }

  function montar() {
    if (marcadas.length === 0) {
      setErro('Escolha pelo menos uma etiqueta.');
      return;
    }
    const nomeDe = (id: string) => etiquetas.find((e) => e.id === id)?.nome ?? '';
    const sem = naoTem.filter((id) => !marcadas.includes(id));
    setModo({ ...MODO_ETIQUETA_VAZIO, etiquetas: marcadas, nomes: marcadas.map(nomeDe).filter(Boolean), modo: modoTags, naoTem: sem.map(nomeDe).filter(Boolean) });
    setEscolhendo(false);
    setErro(null);
  }

  const chave = modo ? JSON.stringify([modo.etiquetas, modo.modo, modo.naoTem, modo.listaNomes ?? null]) : 'normal';

  return (
    <>
      <div className="cartao" aria-label="Campanha por etiqueta" data-testid="campanha-etiqueta">
        {modo ? (
          <>
            <h3>Campanha por etiqueta</h3>
            <p data-testid="campanha-etiqueta-banner">
              <strong>{descreverModoEtiqueta(modo)}</strong>. {modo.listaNomes ? `A lista vem da aba Transportes (${modo.listaNomes.length} ${modo.listaNomes.length === 1 ? 'contato' : 'contatos'}). ` : 'A lista tem todos os contatos que você anotou com essas etiquetas, mesmo os que a varredura nunca viu. '}Nome, região, data e "só conversa minha" não valem nesta campanha; as travas de proteção valem e o envio continua sendo feito por você, um a um.
            </p>
            <div className="botoes">
              <button type="button" onClick={() => { setEscolhendo(true); }} data-testid="campanha-etiqueta-mudar">Mudar etiquetas</button>
              <button type="button" onClick={() => { setModo(null); setEscolhendo(false); }} data-testid="campanha-etiqueta-sair">Voltar à Prévia normal</button>
            </div>
          </>
        ) : (
          <>
            <p className="ajuda">Quer escrever só para quem tem certas etiquetas?</p>
            <div className="botoes">
              <button type="button" onClick={() => setEscolhendo(true)} disabled={etiquetas.length === 0} data-testid="campanha-etiqueta-nova">Nova campanha por etiqueta</button>
            </div>
            {etiquetas.length === 0 && <p className="ajuda">Você ainda não criou etiquetas (botão Cliente, no cabeçalho de uma conversa).</p>}
          </>
        )}
        {escolhendo && (
          <div data-testid="campanha-etiqueta-escolha">
            <h4>Etiquetas da campanha</h4>
            {agruparPorAba(etiquetas, (e) => grupoDaEtiqueta(e, personalizados), personalizados).map((g) => (
              <div key={g.aba.id} data-aba-etiquetas={g.aba.id}>
                <h5 className="ajuda" style={{ margin: '8px 0 2px' }}>{g.aba.nome}</h5>
                <ul className="lista-simples">
                  {g.itens.map((e) => (
                    <li key={e.id}>
                      <label>
                        <input type="checkbox" checked={marcadas.includes(e.id)} onChange={() => alternar(marcadas, e.id, setMarcadas)} data-etiqueta-escolha={e.nome} /> <span className="amostra-cor" style={{ background: e.cor }} aria-hidden="true" /> {e.nome} ({ROTULO_ORIGEM[origemDaEtiqueta(e)].toLowerCase()}, {contagem.get(e.id) ?? 0} {(contagem.get(e.id) ?? 0) === 1 ? 'contato' : 'contatos'})
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <label>
              Quem entra
              <select value={modoTags} onChange={(e) => setModoTags(e.target.value === 'todas' ? 'todas' : 'qualquer')} data-testid="campanha-etiqueta-modo">
                <option value="qualquer">quem tem pelo menos uma das etiquetas</option>
                <option value="todas">só quem tem todas as etiquetas</option>
              </select>
            </label>
            <details>
              <summary>Não pode ter (opcional)</summary>
              <ul className="lista-simples">
                {etiquetas.filter((e) => !marcadas.includes(e.id)).map((e) => (
                  <li key={e.id}>
                    <label>
                      <input type="checkbox" checked={naoTem.includes(e.id)} onChange={() => alternar(naoTem, e.id, setNaoTem)} data-etiqueta-nao-tem={e.nome} /> {e.nome}
                    </label>
                  </li>
                ))}
              </ul>
            </details>
            {erro && <p className="erro">{erro}</p>}
            <div className="botoes">
              <button type="button" onClick={montar} data-testid="campanha-etiqueta-montar">Montar a lista</button>
              <button type="button" onClick={() => setEscolhendo(false)}>Cancelar</button>
            </div>
          </div>
        )}
      </div>
      <Previa key={chave} {...props} dados={dadosEfetivos} campanhaEtiqueta={modo} />
    </>
  );
}
