// Aba "Funil" (0.7.71): o quadro por etapa (Novo, Orçamento, Negociando, Fechado, Perdido) com os contatos como cartões.
// Padrão: UMA etapa por vez (abas com contador no topo, lista de cartões embaixo): cabe nos ~360 px do painel sem rolar para o lado.
// "Ver todas as colunas": colunas lado a lado (rolam na horizontal), para quem abre o painel largo; nele dá para arrastar o cartão.
// Toda leitura e gravação de etapa passa por shared/funil.ts. "Abrir conversa" só abre: nada é escrito nem enviado.
// 0.7.72: sincronizada com o CRM (shared/funil-sync.ts): mover/tirar/desfazer gravam aqui na hora e enviam ao CRM; ao abrir a aba o CRM é conferido
// (no máximo 1 listagem completa a cada 10 min) e o botão "Atualizar do CRM" confere sempre. Cada cartão mostra o responsável; dá para transferir e ver o
// histórico; o gestor (admin/gerente) escolhe "Meus", "Todos" ou um atendente. Nenhuma chamada ao CRM acontece sozinha: só por ação do usuário.

import { corEtq } from './cor-etiqueta';
import { Nome } from './Nome';
import { motivoDoCrm } from '../shared/aviso-crm';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { aoMarcarNaoEnviar, lerEstadoFunil, listarNaoEnviar, salvarEstadoFunil, type Banco } from '../shared/banco';
import { abrirConversaNoWhatsApp } from '../shared/crm-acoes';
import { corDaFase, rotuloDaFase, type Fase, type RefContato } from '../shared/crm-tipos';
import { CampoBusca } from './CampoBusca';
import { LembrarDeNovo } from './LembrarDeNovo';
import type { NaoEnviar } from '../shared/exportar';
import {
  atendentesDosCartoes,
  cartoesDe,
  idDoRemoto,
  agruparPorEtapa,
  ehFiltroResponsavel,
  FILTRO_MEUS,
  FILTRO_TODOS,
  filtrarPorResponsavel,
  repositorioFunilComCrm,
  type FiltroResponsavel,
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
import { ESTADO_FUNIL_VAZIO, textoEvento, textoPendentes, textoResponsavel, MAX_OBS_TRANSFERENCIA, type Atendente, type EstadoFunilSync, type EventoHistorico } from '../shared/funil-remoto';
import {
  ehGestorCrm,
  subirPendentes,
  historicoDoContato,
  listarAtendentes,
  moverContatoRemoto,
  registrarEnvioNoEstado,
  repoDoFunil,
  situacaoDoFunil,
  sincronizarFunil,
  transferirContato,
  type DepsFunil,
  type RecusadoFunil,
  type ResultadoEnvio,
  type ResultadoSincronia,
} from '../shared/funil-sync';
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
function lerFiltroResponsavel(): FiltroResponsavel {
  const v = lerPreferencia('funil.responsavel', FILTRO_MEUS);
  return ehFiltroResponsavel(v) ? v : FILTRO_MEUS;
}

const horaDe = (iso: string): string => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Fortaleza' });
const quandoDe = (ms: number): string => new Date(ms).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Fortaleza' });


interface EquipeProps {
  c: CartaoFunil;
  dep: DepsFunil;
  gestor: boolean;
  aoTransferir: (c: CartaoFunil, destino: Atendente, obs: string) => Promise<string | null>;
}

/** Transferir e Histórico de um cartão. O seletor de atendentes e o histórico só vão ao CRM quando abertos. */
function AcoesEquipe({ c, dep, gestor, aoTransferir }: EquipeProps) {
  const [modo, setModo] = useState<'fechado' | 'transferir' | 'confirmar' | 'historico'>('fechado');
  const [atendentes, setAtendentes] = useState<Atendente[] | null>(null);
  const [escolhido, setEscolhido] = useState('');
  const [obs, setObs] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [eventos, setEventos] = useState<EventoHistorico[] | null>(null);
  const destino = atendentes?.find((a) => String(a.id) === escolhido) ?? null;

  async function abrirTransferir() {
    setErro(null);
    setModo('transferir');
    if (atendentes) return;
    const r = await listarAtendentes(dep);
    if (r.ok) setAtendentes(r.itens);
    else setErro(`Não consegui buscar os atendentes: ${motivoDoCrm(r.motivo)}.`);
  }
  async function abrirHistorico() {
    setErro(null);
    if (modo === 'historico') return setModo('fechado');
    setModo('historico');
    setEventos(null);
    const r = await historicoDoContato(dep, { nome: c.nome, telefone: c.telefone, ref: c.ref });
    if (r.ok) setEventos(r.itens);
    else {
      setEventos([]);
      setErro(`Não consegui buscar o histórico: ${motivoDoCrm(r.motivo)}.`);
    }
  }
  async function confirmar() {
    if (!destino) return;
    setOcupado(true);
    const falha = await aoTransferir(c, destino, obs);
    setOcupado(false);
    if (falha) {
      setErro(falha);
      setModo('transferir');
    } else setModo('fechado');
  }

  return (
    <div className="funil-equipe">
      <div className="funil-acoes">
        <button type="button" className="pequeno" aria-expanded={modo === 'transferir' || modo === 'confirmar'} onClick={() => (modo === 'transferir' || modo === 'confirmar' ? setModo('fechado') : void abrirTransferir())}>Transferir</button>
        <button type="button" className="pequeno" aria-expanded={modo === 'historico'} onClick={() => void abrirHistorico()}>Histórico</button>
      </div>
      {(modo === 'transferir' || modo === 'confirmar') && (
        <div className="funil-transferir" role="group" aria-label={`Transferir ${c.nome}`}>
          {!atendentes && !erro && <p className="ajuda">Buscando atendentes…</p>}
          {atendentes && (
            <>
              <label className="rotulo-campo" htmlFor={`tr-${c.id}`}>Passar para</label>
              <select id={`tr-${c.id}`} value={escolhido} disabled={modo === 'confirmar'} onChange={(ev) => setEscolhido(ev.target.value)}>
                <option value="">Escolha o atendente</option>
                {atendentes.filter((a) => a.id !== c.responsavel?.userId).map((a) => (
                  <option key={a.id} value={a.id}>{a.nome}</option>
                ))}
              </select>
              <label className="rotulo-campo" htmlFor={`ob-${c.id}`}>Observação (opcional)</label>
              <input id={`ob-${c.id}`} type="text" value={obs} maxLength={MAX_OBS_TRANSFERENCIA} disabled={modo === 'confirmar'} placeholder="Por que está passando" onChange={(ev) => setObs(ev.target.value)} />
              <p className="ajuda">{obs.length}/{MAX_OBS_TRANSFERENCIA}{gestor ? '' : ' Depois de transferir, o contato sai do seu quadro.'}</p>
              {modo === 'transferir' ? (
                <button type="button" className="pequeno primario" disabled={!destino} onClick={() => setModo('confirmar')}>Transferir…</button>
              ) : (
                <div className="funil-confirma" role="alert">
                  <span>Transferir {c.nome} para {destino?.nome}?</span>
                  <button type="button" className="pequeno primario" disabled={ocupado} onClick={() => void confirmar()}>Confirmar</button>
                  <button type="button" className="pequeno" disabled={ocupado} onClick={() => setModo('transferir')}>Voltar</button>
                </div>
              )}
            </>
          )}
        </div>
      )}
      {modo === 'historico' && (
        <div className="funil-historico" aria-label={`Histórico de ${c.nome}`}>
          {eventos === null ? (
            <p className="ajuda">Buscando o histórico…</p>
          ) : eventos.length === 0 ? (
            <p className="ajuda">{erro ? 'Sem histórico para mostrar.' : 'Nada registrado no CRM para este contato ainda.'}</p>
          ) : (
            <ul>
              {eventos.map((e, i) => (
                <li key={`${e.quando}-${i}`}>
                  <b>{textoEvento(e, (f) => rotuloDaFase(f ?? undefined) || 'sem etapa')}</b>
                  <span className="suave"> {quandoDe(e.quando)}{e.autorNome ? ` por ${e.autorNome}` : ''}</span>
                  {e.obs && <div className="suave">Obs.: {e.obs}</div>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {erro && <p className="erro" role="alert">{erro}</p>}
    </div>
  );
}

interface CartaoProps {
  c: CartaoFunil;
  arrastavel: boolean;
  /** Presente com login no CRM: liga Transferir e Histórico. */
  dep: DepsFunil | null;
  gestor: boolean;
  aoAbrir: (c: CartaoFunil) => void;
  aoMover: (c: CartaoFunil, destino: Fase | 'tirar') => void;
  aoComecarArrasto: (c: CartaoFunil, ev: React.DragEvent) => void;
  aoTransferir: (c: CartaoFunil, destino: Atendente, obs: string) => Promise<string | null>;
}

function CartaoDoFunil({ c, arrastavel, dep, gestor, aoAbrir, aoMover, aoComecarArrasto, aoTransferir }: CartaoProps) {
  const resp = textoResponsavel(c.responsavel);
  return (
    <li
      className="funil-cartao"
      data-cartao-funil={c.id}
      data-origem={c.origem}
      draggable={arrastavel && c.origem === 'local' ? true : undefined}
      onDragStart={arrastavel && c.origem === 'local' ? (ev) => aoComecarArrasto(c, ev) : undefined}
    >
      <div className="funil-cartao-topo">
        <Nome className="funil-nome" nome={c.nome} />
        {c.local && <span className="funil-local">{c.local}</span>}
      </div>
      <div className="suave funil-meta">
        <span className="funil-dias">Na etapa: {textoDiasNaEtapa(c.diasNaEtapa)}</span>
        <span className="funil-conversa">Última conversa: {dataDaConversa(c.ultimaConversaEm)}</span>
        {resp && <span className="funil-resp" data-meu={c.responsavel?.meu ? 'sim' : 'nao'}>{resp}</span>}
      </div>
      {(c.etiquetas.length > 0 || c.lembreteVencido || c.envio || c.pendente) && (
        <div className="funil-selos">
          {c.etiquetas.map((e) => (
            <span key={e.id} className="etq" style={corEtq(e.cor)}>{e.nome}</span>
          ))}
          {c.maisEtiquetas > 0 && <span className="funil-mais" title="Há mais etiquetas neste contato">+{c.maisEtiquetas}</span>}
          {c.lembreteVencido && <span className="funil-selo funil-selo-alerta">Lembrete vencido</span>}
          {c.envio === 'naoEnviar' && <span className="funil-selo funil-selo-bloqueio">Não enviar mais</span>}
          {c.envio === 'pausa' && <span className="funil-selo funil-selo-bloqueio">Em pausa</span>}
          {c.pendente && <span className="funil-selo funil-selo-pendente" title="Ainda não confirmado pelo CRM: sobe na próxima ação ou ao abrir a aba">Pendente de envio</span>}
        </div>
      )}
      {c.recusa && <p className="erro funil-recusa" role="alert">O CRM não aceitou: {c.recusa}</p>}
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
      {dep && <AcoesEquipe c={c} dep={dep} gestor={gestor} aoTransferir={aoTransferir} />}
    </li>
  );
}

export function Funil({ crm, db, etapaInicial }: { crm: CrmPainel; db: Banco; etapaInicial?: Fase | null }) {
  const dep0 = repoDoFunil(crm.repo) != null;
  const [etapa, setEtapa] = useState<Fase>(etapaInicial ?? lerEtapa());
  const [modo, setModo] = useState<Modo>(lerPreferencia('funil.modo', 'etapa') === 'todas' ? 'todas' : 'etapa');
  const [ordem, setOrdem] = useState<OrdemFunil>(lerOrdem());
  const [limiar, setLimiar] = useState<LimiarParado>(lerLimiar());
  const [filtroResp, setFiltroResp] = useState<FiltroResponsavel>(lerFiltroResponsavel());
  const [busca, setBusca] = useState('');
  // 0.7.97: "Lembrar de novo?" depois de ir para Orçamento ou Fechado.
  const [lembrar, setLembrar] = useState<RefContato | null>(null);
  const [soVencidos, setSoVencidos] = useState(false);
  const [limites, setLimites] = useState<Partial<Record<Fase, number>>>({});
  const [naoEnviar, setNaoEnviar] = useState<NaoEnviar[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [resumo, setResumo] = useState<string | null>(null);
  const [recusas, setRecusas] = useState<RecusadoFunil[]>([]);
  const [estado, setEstado] = useState<EstadoFunilSync>(ESTADO_FUNIL_VAZIO);
  /** undefined = ainda conferindo o login (leitura local, sem rede); null = sem login. */
  const [usuario, setUsuario] = useState<{ id: number; role: string } | null | undefined>(dep0 ? undefined : null);
  const [ocupado, setOcupado] = useState(false);
  const [desfazer, setDesfazer] = useState<{ texto: string; movimento: MovimentoFunil } | null>(null);
  const [colunaSobre, setColunaSobre] = useState<Fase | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const arrastando = useRef<CartaoFunil | null>(null);
  const ativo = useRef(true);
  /** Só com o serviço do CRM disponível; sem ele o quadro é só local. */
  const dep = useMemo<DepsFunil | null>(() => {
    const repo = repoDoFunil(crm.repo);
    return repo ? { repo, agora: () => Date.now() } : null;
  }, [crm.repo]);

  /** Conferir o CRM (abrir a aba ou "Atualizar do CRM"): envia o pendente, lista (no máx. 1 a cada 10 min ao abrir) e mescla. */
  const sincronizar = useCallback(
    async (motivo: 'abrir' | 'botao') => {
      if (!dep) return;
      setOcupado(true);
      let r: ResultadoSincronia | null = null;
      try {
        r = await sincronizarFunil({ ...dep, db }, { motivo });
      } catch (e) {
        if (ativo.current) setMsg(`Não consegui sincronizar agora: ${e instanceof Error ? e.message : String(e)}`);
      } finally {
        if (ativo.current) setOcupado(false);
      }
      await crm.recarregar();
      const novo = await lerEstadoFunil(db);
      if (!ativo.current) return;
      setEstado(novo);
      if (r && r.tipo !== 'sem-login' && r.recusados.length > 0) setRecusas(r.recusados);
      setResumo(r && r.tipo === 'ok' && (r.consultou || r.resumo.enviados + r.resumo.recusados > 0) ? r.texto : null);
    },
    [dep, db, crm],
  );

  /** O que o CRM respondeu a uma mudança de etapa (aceito, recusado ou fora do ar). */
  const tratarEnvio = useCallback(
    (p: Promise<ResultadoEnvio>) => {
      if (!dep) return;
      void p
        .then(async (r) => {
          const novo = await registrarEnvioNoEstado({ ...dep, db }, r);
          await crm.recarregar();
          if (!ativo.current) return;
          setEstado(novo);
          if (r.recusados.length > 0) setRecusas(r.recusados);
          // Corrida ("atualize a lista"): recarrega a lista do CRM (acontece por uma ação do usuário, não sozinha).
          if (r.precisaListar) void sincronizar('botao');
        })
        .catch(() => undefined);
    },
    [dep, db, crm, sincronizar],
  );

  const funil = useMemo(() => {
    const local = repositorioFunilLocal(crm.repo);
    return dep ? repositorioFunilComCrm<ResultadoEnvio>(local, () => subirPendentes(dep), tratarEnvio) : local;
  }, [crm.repo, dep, tratarEnvio]);

  useEffect(() => {
    ativo.current = true;
    void lerEstadoFunil(db).then((e) => ativo.current && setEstado(e), () => undefined);
    if (dep) {
      void dep.repo.conta().then(
        (c) => ativo.current && setUsuario(c.usuario ? { id: c.usuario.id, role: c.usuario.role } : null),
        () => ativo.current && setUsuario(null),
      );
      void sincronizar('abrir');
    }
    return () => {
      ativo.current = false;
    };
    // Só ao abrir a aba: nada de refazer sozinho.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  const logado = usuario != null;
  const conferindo = usuario === undefined;
  const gestor = ehGestorCrm(usuario?.role, estado.viuDeOutros);
  const filtroEfetivo = gestor ? filtroResp : FILTRO_MEUS;

  const todosCartoes = useMemo(() => {
    if (!crm.dados) return null;
    const colunasTodas = montarFunil({ dados: crm.dados, naoEnviar, outros: gestor ? estado.outros : [] }, crm.agora);
    // Sem login nada "pende": o selo só aparece para quem usa o CRM.
    return cartoesDe(colunasTodas).map((c) => (c.pendente && !logado ? { ...c, pendente: false } : c));
  }, [crm.dados, crm.agora, naoEnviar, gestor, estado.outros, logado]);
  const colunas = useMemo(() => (todosCartoes ? agruparPorEtapa(filtrarPorResponsavel(todosCartoes, filtroEfetivo, usuario?.id ?? null)) : null), [todosCartoes, filtroEfetivo, usuario]);
  const opcoesAtendente = useMemo(() => (todosCartoes ? atendentesDosCartoes(todosCartoes) : []), [todosCartoes]);
  const visiveis = useMemo(() => {
    if (!colunas) return null;
    return Object.fromEntries(ETAPAS.map((e) => [e.id, ordenarCartoes(filtrarCartoes(colunas[e.id], { busca, soLembreteVencido: soVencidos }), ordem)])) as Record<Fase, CartaoFunil[]>;
  }, [colunas, busca, soVencidos, ordem]);

  if (!colunas || !visiveis || !crm.dados) return <div className="carregando">Carregando…</div>;
  const quadro = visiveis;
  const totais = totalPorEtapa(colunas);
  const parados = contarParados(colunas.negociando, limiar);
  const filtrando = busca.trim() !== '' || soVencidos;
  const situacao = situacaoDoFunil(crm.dados, estado, logado);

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

  /** Contato de outro atendente (gestor): sem contato local, vai direto ao CRM. */
  async function moverRemoto(c: CartaoFunil, destino: Fase | 'tirar') {
    const item = estado.outros.find((o) => idDoRemoto(o) === c.id);
    if (!dep || !item) return;
    const r = await moverContatoRemoto(dep, item, destino === 'tirar' ? null : destino);
    if (!r.ok) {
      setMsg(`O CRM não aceitou mudar ${c.nome}: ${r.motivo}`);
      return;
    }
    const novoItem = r.item;
    const outros = novoItem ? estado.outros.map((o) => (o === item ? novoItem : o)) : estado.outros.filter((o) => o !== item);
    const novo = { ...estado, outros };
    await salvarEstadoFunil(db, novo);
    setEstado(novo);
    setAviso(destino === 'tirar' ? `${c.nome} saiu do funil.` : `${c.nome} foi para ${rotuloDaFase(destino)}.`);
  }

  async function mover(c: CartaoFunil, destino: Fase | 'tirar') {
    setMsg(null);
    setAviso(null);
    if (c.origem === 'remoto') return moverRemoto(c, destino);
    try {
      const m = destino === 'tirar' ? await funil.tirar(refDoCartao(c)) : await funil.mover(refDoCartao(c), destino);
      await crm.recarregar();
      if (!m) return;
      setLembrar(destino === 'orcamento' || destino === 'fechado' ? refDoCartao(c) : null);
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
    setLembrar(null);
    if (timer.current) clearTimeout(timer.current);
    setDesfazer(null);
    try {
      await funil.desfazer(atual.movimento);
      await crm.recarregar();
    } catch {
      setMsg('Não consegui desfazer. Mude a etapa de novo pelo botão Mover para….');
    }
  }

  /** Devolve null se transferiu, ou o texto do erro (em português) para o cartão mostrar. */
  async function transferir(c: CartaoFunil, destinatario: Atendente, obs: string): Promise<string | null> {
    if (!dep) return 'Entre no CRM para transferir.';
    const alvo = c.origem === 'local' ? { contatoId: c.id, nome: c.nome, telefone: c.telefone } : { nome: c.nome, telefone: c.telefone, ref: c.ref };
    const r = await transferirContato(dep, alvo, destinatario, obs, gestor);
    if (!r.ok) return r.motivo;
    if (c.origem === 'remoto') {
      const novo = { ...estado, outros: estado.outros.map((o) => (idDoRemoto(o) === c.id ? { ...o, responsavelUserId: r.responsavel.userId, responsavelNome: r.responsavel.nome, meu: r.responsavel.meu } : o)) };
      await salvarEstadoFunil(db, novo);
      if (ativo.current) setEstado(novo);
    }
    await crm.recarregar();
    setAviso(r.mensagem);
    return null;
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
                dep={logado ? dep : null}
                gestor={gestor}
                aoAbrir={(x) => void abrir(x)}
                aoMover={(x, d) => void mover(x, d)}
                aoTransferir={transferir}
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

  const statusSync = (() => {
    if (conferindo) return 'Conferindo o login no CRM…';
    switch (situacao.tipo) {
      case 'sem-login':
        return 'Sem login no CRM: o quadro funciona só neste computador. Entre na aba Dados para sincronizar.';
      case 'indisponivel':
        return `CRM indisponível: funcionando só neste computador.${situacao.pendentes > 0 ? ` ${textoPendentes(situacao.pendentes)}.` : ''}`;
      case 'pendentes':
        return `${textoPendentes(situacao.pendentes)}.${situacao.sincronizadoEm ? ` Última sincronização com o CRM às ${horaDe(situacao.sincronizadoEm)}.` : ''}`;
      case 'sincronizado':
        return `Sincronizado com o CRM às ${horaDe(situacao.sincronizadoEm ?? '')}`;
      default:
        return 'Ainda não sincronizado com o CRM.';
    }
  })();

  return (
    <section aria-label="Funil">
      <div className="vz-titulo">
        <h2>Funil de vendas</h2>
      </div>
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

        <div className="funil-sync" data-sync={situacao.tipo}>
          <p className="funil-sync-status" role="status">{statusSync}</p>
          {situacao.tipo === 'indisponivel' && estado.ultimoErro && <p className="ajuda funil-sync-motivo">Motivo: {estado.ultimoErro.motivo}</p>}
          <button type="button" className="pequeno" disabled={!logado || ocupado} onClick={() => void sincronizar('botao')}>
            {ocupado ? 'Atualizando…' : 'Atualizar do CRM'}
          </button>
        </div>
        {resumo && <p className="ajuda funil-resumo" role="status">{resumo}</p>}
        {gestor && (
          <label className="funil-campo" htmlFor="funil-resp">
            Ver
            <select id="funil-resp" value={filtroResp} onChange={(ev) => guardar('funil.responsavel', ev.target.value, setFiltroResp)}>
              <option value={FILTRO_MEUS}>Meus</option>
              <option value={FILTRO_TODOS}>Todos</option>
              {opcoesAtendente.map((a) => (
                <option key={a.id} value={`u:${a.id}`}>{a.nome}</option>
              ))}
            </select>
          </label>
        )}

        <CampoBusca id="funil-busca" rotulo="Buscar por nome" value={busca} onChange={setBusca} placeholder="nome, telefone ou cidade" />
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
      {aviso && <p className="ajuda funil-aviso" role="status">{aviso}</p>}
      {recusas.length > 0 && (
        <div className="aviso funil-recusados" role="alert">
          <b>O CRM não aceitou {recusas.length === 1 ? 'este contato' : 'estes contatos'} (a marcação foi desfeita):</b>
          <ul>
            {recusas.map((r) => (
              <li key={r.contatoId}>{r.nome}: {r.motivo}</li>
            ))}
          </ul>
          <button type="button" className="pequeno" onClick={() => setRecusas([])}>Entendi</button>
        </div>
      )}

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
                <i className="funil-ponto" aria-hidden="true" style={{ background: e.cor }} />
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
                  <i className="funil-ponto" aria-hidden="true" style={{ background: corDaFase(e.id) }} />
                  {e.rotulo} <b>{totais[e.id]}</b>
                </h3>
                {lista(e.id, true)}
              </div>
            ))}
          </div>
        </>
      )}

      {lembrar && <LembrarDeNovo key={lembrar.nome} crm={crm} contato={lembrar} aoFechar={() => setLembrar(null)} />}
      {desfazer && (
        <div className="funil-desfazer" role="status">
          <span>{desfazer.texto}</span>
          <button type="button" className="pequeno" onClick={() => void desfazerAgora()}>Desfazer</button>
        </div>
      )}
    </section>
  );
}
