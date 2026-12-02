// Aba "Funil" (0.7.71): o quadro por etapa (Novo, Orçamento, Negociando, Fechado, Perdido) com os contatos como cartões.
// Padrão: UMA etapa por vez (abas com contador no topo, lista de cartões embaixo): cabe nos ~360 px do painel sem rolar para o lado.
// "Ver todas as colunas": colunas lado a lado (rolam na horizontal), para quem abre o painel largo; nele dá para arrastar o cartão.
// Toda leitura e gravação de etapa passa por shared/funil.ts. "Abrir conversa" só abre: nada é escrito nem enviado.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { aoMarcarNaoEnviar, listarNaoEnviar, type Banco } from '../shared/banco';
import { abrirConversaNoWhatsApp } from '../shared/crm-acoes';
import { corDaFase, rotuloDaFase, type Fase } from '../shared/crm-tipos';
import type { NaoEnviar } from '../shared/exportar';
import {
  contarParados,
  dataDaConversa,
  ehEtapa,
  ehLimiar,
  ehOrdem,
  ETAPA_PADRAO,
  ETAPAS,
  filtrarCartoes,
  LIMIAR_PADRAO,
  LIMIARES_PARADO,
  montarFunil,
  ORDENS_FUNIL,
  ordenarCartoes,
  refDoCartao,
  repositorioFunilLocal,
  textoDiasNaEtapa,
  textoDoMovimento,
  totalNoFunil,
  totalPorEtapa,
  type CartaoFunil,
  type LimiarParado,
  type MovimentoFunil,
  type OrdemFunil,
} from '../shared/funil';
import type { CrmPainel } from './crm';
import { lerPreferencia, salvarPreferencia } from './preferencias';

/** Cartões desenhados por coluna antes de "Mostrar mais". */
export const POR_COLUNA = 50;
/** Quanto tempo o "Desfazer" fica à vista. */
export const MS_DESFAZER = 8000;

export const TEXTO_COLUNA_VAZIA = 'Para colocar alguém aqui, abra a conversa e marque a fase no botão Cliente, ou use Mover para… em outro cartão.';

type Modo = 'etapa' | 'todas';

function lerLimiar(): LimiarParado {
  const n = Number(lerPreferencia('funil.limiar', String(LIMIAR_PADRAO)));
  return ehLimiar(n) ? n : LIMIAR_PADRAO;
}
function lerOrdem(): OrdemFunil {
  const v = lerPreferencia('funil.ordem', 'parados');
  return ehOrdem(v) ? v : 'parados';
}
function lerEtapa(): Fase {
  const v = lerPreferencia('funil.etapa', ETAPA_PADRAO);
  return ehEtapa(v) ? v : ETAPA_PADRAO;
}

interface CartaoProps {
  c: CartaoFunil;
  arrastavel: boolean;
  aoAbrir: (c: CartaoFunil) => void;
  aoMover: (c: CartaoFunil, destino: Fase | 'tirar') => void;
  aoComecarArrasto: (c: CartaoFunil, ev: React.DragEvent) => void;
}

function CartaoDoFunil({ c, arrastavel, aoAbrir, aoMover, aoComecarArrasto }: CartaoProps) {
  return (
    <li
      className="funil-cartao"
      data-cartao-funil={c.id}
      draggable={arrastavel || undefined}
      onDragStart={arrastavel ? (ev) => aoComecarArrasto(c, ev) : undefined}
    >
      <div className="funil-cartao-topo">
        <b className="funil-nome" title={c.nome}>{c.nome}</b>
        {c.local && <span className="funil-local">{c.local}</span>}
      </div>
      <div className="suave funil-meta">
        <span className="funil-dias">Na etapa: {textoDiasNaEtapa(c.diasNaEtapa)}</span>
        <span className="funil-conversa">Última conversa: {dataDaConversa(c.ultimaConversaEm)}</span>
      </div>
      {(c.etiquetas.length > 0 || c.lembreteVencido || c.envio) && (
        <div className="funil-selos">
          {c.etiquetas.map((e) => (
            <span key={e.id} className="etq" style={{ background: e.cor }}>{e.nome}</span>
          ))}
          {c.maisEtiquetas > 0 && <span className="funil-mais" title="Há mais etiquetas neste contato">+{c.maisEtiquetas}</span>}
          {c.lembreteVencido && <span className="funil-selo funil-selo-alerta">Lembrete vencido</span>}
          {c.envio === 'naoEnviar' && <span className="funil-selo funil-selo-bloqueio">Não enviar mais</span>}
          {c.envio === 'pausa' && <span className="funil-selo funil-selo-bloqueio">Em pausa</span>}
        </div>
      )}
      <div className="funil-acoes">
        <button type="button" className="pequeno primario" onClick={() => aoAbrir(c)}>Abrir conversa</button>
        <select
          className="funil-mover"
          aria-label={`Mover ${c.nome} para…`}
          value=""
          onChange={(ev) => {
            const v = ev.target.value;
            if (v) aoMover(c, v === 'tirar' ? 'tirar' : (v as Fase));
          }}
        >
          <option value="">Mover para…</option>
          {ETAPAS.filter((e) => e.id !== c.etapa).map((e) => (
            <option key={e.id} value={e.id}>{e.rotulo}</option>
          ))}
          <option value="tirar">Tirar do funil</option>
        </select>
      </div>
    </li>
  );
}

export function Funil({ crm, db, etapaInicial }: { crm: CrmPainel; db: Banco; etapaInicial?: Fase | null }) {
  const [etapa, setEtapa] = useState<Fase>(etapaInicial ?? lerEtapa());
  const [modo, setModo] = useState<Modo>(lerPreferencia('funil.modo', 'etapa') === 'todas' ? 'todas' : 'etapa');
  const [ordem, setOrdem] = useState<OrdemFunil>(lerOrdem());
  const [limiar, setLimiar] = useState<LimiarParado>(lerLimiar());
  const [busca, setBusca] = useState('');
  const [soVencidos, setSoVencidos] = useState(false);
  const [limites, setLimites] = useState<Partial<Record<Fase, number>>>({});
  const [naoEnviar, setNaoEnviar] = useState<NaoEnviar[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [desfazer, setDesfazer] = useState<{ texto: string; movimento: MovimentoFunil } | null>(null);
  const [colunaSobre, setColunaSobre] = useState<Fase | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const arrastando = useRef<CartaoFunil | null>(null);
  const funil = useMemo(() => repositorioFunilLocal(crm.repo), [crm.repo]);

  // "Não enviar mais" e pausas (aba Dados, campanhas): lidos do banco local; refaz quando algo é marcado.
  const lerNaoEnviar = useCallback(() => {
    void listarNaoEnviar(db).then(setNaoEnviar, () => undefined);
  }, [db]);
  useEffect(() => {
    lerNaoEnviar();
    return aoMarcarNaoEnviar(lerNaoEnviar);
  }, [lerNaoEnviar]);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const colunas = useMemo(() => (crm.dados ? montarFunil({ dados: crm.dados, naoEnviar }, crm.agora) : null), [crm.dados, crm.agora, naoEnviar]);
  const visiveis = useMemo(() => {
    if (!colunas) return null;
    return Object.fromEntries(ETAPAS.map((e) => [e.id, ordenarCartoes(filtrarCartoes(colunas[e.id], { busca, soLembreteVencido: soVencidos }), ordem)])) as Record<Fase, CartaoFunil[]>;
  }, [colunas, busca, soVencidos, ordem]);

  if (!colunas || !visiveis) return <div className="carregando">Carregando…</div>;
  const quadro = visiveis;
  const totais = totalPorEtapa(colunas);
  const parados = contarParados(colunas.negociando, limiar);
  const filtrando = busca.trim() !== '' || soVencidos;

  function guardar<T extends string>(chave: string, valor: T, set: (v: T) => void) {
    set(valor);
    salvarPreferencia(chave, valor);
  }

  async function abrir(c: CartaoFunil) {
    setMsg(null);
    try {
      await abrirConversaNoWhatsApp(crm.repo, { nome: c.nome, telefone: c.telefone });
    } catch {
      setMsg('Não consegui falar com a aba do WhatsApp Web. Abra web.whatsapp.com e recarregue a aba (F5).');
    }
  }

  async function mover(c: CartaoFunil, destino: Fase | 'tirar') {
    setMsg(null);
    try {
      const m = destino === 'tirar' ? await funil.tirar(refDoCartao(c)) : await funil.mover(refDoCartao(c), destino);
      await crm.recarregar();
      if (!m) return;
      if (timer.current) clearTimeout(timer.current);
      setDesfazer({ texto: textoDoMovimento(m), movimento: m });
      timer.current = setTimeout(() => setDesfazer(null), MS_DESFAZER);
    } catch {
      setMsg('Não consegui mudar a etapa agora. Tente de novo.');
    }
  }

  async function desfazerAgora() {
    const atual = desfazer;
    if (!atual) return;
    if (timer.current) clearTimeout(timer.current);
    setDesfazer(null);
    try {
      await funil.desfazer(atual.movimento);
      await crm.recarregar();
    } catch {
      setMsg('Não consegui desfazer. Mude a etapa de novo pelo botão Mover para….');
    }
  }

  function lista(e: Fase, comTitulo: boolean) {
    const todos = quadro[e];
    const limite = limites[e] ?? POR_COLUNA;
    const ajudaVazia = totais[e] === 0 ? TEXTO_COLUNA_VAZIA : 'Ninguém com esses filtros nesta etapa.';
    return (
      <div className={`funil-lista-bloco${comTitulo ? '' : ' unica'}`}>
        {filtrando && totais[e] > 0 && <p className="ajuda funil-filtrando">Mostrando {todos.length} de {totais[e]}.</p>}
        {todos.length === 0 ? (
          <p className="ajuda funil-vazio">{ajudaVazia}</p>
        ) : (
          <ul className="lista funil-cartoes">
            {todos.slice(0, limite).map((c) => (
              <CartaoDoFunil
                key={c.id}
                c={c}
                arrastavel={comTitulo}
                aoAbrir={(x) => void abrir(x)}
                aoMover={(x, d) => void mover(x, d)}
                aoComecarArrasto={(x, ev) => {
                  arrastando.current = x;
                  ev.dataTransfer?.setData('text/plain', x.id);
                  if (ev.dataTransfer) ev.dataTransfer.effectAllowed = 'move';
                }}
              />
            ))}
          </ul>
        )}
        {todos.length > limite && (
          <button type="button" className="btn-mostrar-mais" onClick={() => setLimites({ ...limites, [e]: limite + POR_COLUNA })}>
            Mostrar mais ({todos.length - limite})
          </button>
        )}
      </div>
    );
  }

  return (
    <section aria-label="Funil">
      <div className="cartao funil-topo">
        <p className="funil-total">
          <strong>{totalNoFunil(colunas)}</strong> {totalNoFunil(colunas) === 1 ? 'contato' : 'contatos'} no funil
        </p>
        <p className="funil-parados" data-parados={parados}>
          {parados === 0 ? 'Ninguém parado' : parados === 1 ? '1 parado' : `${parados} parados`} há mais de{' '}
          <select
            aria-label="Dias para considerar parado"
            value={limiar}
            onChange={(ev) => {
              const n = Number(ev.target.value);
              if (ehLimiar(n)) {
                setLimiar(n);
                salvarPreferencia('funil.limiar', String(n));
              }
            }}
          >
            {LIMIARES_PARADO.map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>{' '}
          dias em Negociando
          {parados > 0 && (
            <>
              {' '}
              <button
                type="button"
                className="pequeno"
                onClick={() => {
                  guardar('funil.etapa', 'negociando', setEtapa);
                  guardar('funil.ordem', 'parados', setOrdem);
                }}
              >
                Ver quem é
              </button>
            </>
          )}
        </p>

        <label htmlFor="funil-busca" className="rotulo-campo">Buscar por nome</label>
        <input id="funil-busca" type="search" value={busca} placeholder="nome, telefone ou cidade" onChange={(ev) => setBusca(ev.target.value)} />
        <div className="funil-controles">
          <label className="funil-campo" htmlFor="funil-ordem">
            Ordenar
            <select id="funil-ordem" value={ordem} onChange={(ev) => guardar('funil.ordem', ev.target.value as OrdemFunil, setOrdem)}>
              {ORDENS_FUNIL.map((o) => (
                <option key={o.id} value={o.id}>{o.rotulo}</option>
              ))}
            </select>
          </label>
          <label className="check funil-vencidos">
            <input type="checkbox" checked={soVencidos} onChange={(ev) => setSoVencidos(ev.target.checked)} />
            <span>Só com lembrete vencido</span>
          </label>
        </div>
        <div className="funil-modo" role="group" aria-label="Como mostrar o quadro">
          <button type="button" className={modo === 'etapa' ? 'ativa' : ''} aria-pressed={modo === 'etapa'} onClick={() => guardar('funil.modo', 'etapa', setModo)}>
            Uma etapa por vez
          </button>
          <button type="button" className={modo === 'todas' ? 'ativa' : ''} aria-pressed={modo === 'todas'} onClick={() => guardar('funil.modo', 'todas', setModo)}>
            Ver todas as colunas
          </button>
        </div>
      </div>

      {msg && <p className="erro" role="alert">{msg}</p>}

      {modo === 'etapa' ? (
        <>
          <div className="funil-abas" role="tablist" aria-label="Etapas do funil">
            {ETAPAS.map((e) => (
              <button
                key={e.id}
                type="button"
                role="tab"
                aria-selected={e.id === etapa}
                className={e.id === etapa ? 'ativa' : ''}
                style={e.id === etapa ? { borderColor: e.cor } : undefined}
                onClick={() => guardar('funil.etapa', e.id, setEtapa)}
              >
                <span className="funil-aba-nome">{e.rotulo}</span> <b className="funil-aba-n">{totais[e.id]}</b>
              </button>
            ))}
          </div>
          <div role="tabpanel" aria-label={rotuloDaFase(etapa)} data-etapa={etapa} className="funil-painel">
            {lista(etapa, false)}
          </div>
        </>
      ) : (
        <>
          <p className="ajuda funil-dica">Arraste um cartão para outra coluna, ou use Mover para… no cartão. Role para o lado para ver todas as colunas.</p>
          <div className="funil-colunas" data-modo="todas">
            {ETAPAS.map((e) => (
              <div
                key={e.id}
                className={`funil-coluna${colunaSobre === e.id ? ' sobre' : ''}`}
                data-coluna={e.id}
                aria-label={`Coluna ${e.rotulo}`}
                onDragOver={(ev) => {
                  ev.preventDefault();
                  if (colunaSobre !== e.id) setColunaSobre(e.id);
                }}
                onDragLeave={() => setColunaSobre((s) => (s === e.id ? null : s))}
                onDrop={(ev) => {
                  ev.preventDefault();
                  setColunaSobre(null);
                  const c = arrastando.current;
                  arrastando.current = null;
                  if (c && c.etapa !== e.id) void mover(c, e.id);
                }}
              >
                <h3 style={{ borderBottomColor: corDaFase(e.id) }}>
                  {e.rotulo} <b>{totais[e.id]}</b>
                </h3>
                {lista(e.id, true)}
              </div>
            ))}
          </div>
        </>
      )}

      {desfazer && (
        <div className="funil-desfazer" role="status">
          <span>{desfazer.texto}</span>
          <button type="button" className="pequeno" onClick={() => void desfazerAgora()}>Desfazer</button>
        </div>
      )}
    </section>
  );
}
