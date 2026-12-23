// "Triagem da última varredura" (0.7.75), no topo da aba Hoje: separa quem precisa de contato SEM abrir conversa nenhuma (camada 1, regras
// em shared/triagem.ts) e, só se o atendente pedir, lê até 30 conversas dos grupos "Cliente esperando" e "Negociação parada" e deixa a IA
// dizer o que fazer (camada 2). NADA é enviado, marcado ou agendado sem um clique: "Abrir conversa" só abre, os lembretes e as etapas são
// gravados só no clique, e "Não enviar mais" abre a escolha de prazo.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Banco } from '../shared/banco';
import type { EscolhaBloqueio } from '../shared/bloqueio';
import { abrirConversaNoWhatsApp } from '../shared/crm-acoes';
import { FASES, rotuloDaFase, type Fase } from '../shared/crm-tipos';
import { formatarDataBr, hojeNoFuso, somarDias } from '../shared/datas';
import { repositorioFunilComCrm, repositorioFunilLocal } from '../shared/funil';
import { registrarEnvioNoEstado, repoDoFunil, subirPendentes, type DepsFunil, type ResultadoEnvio } from '../shared/funil-sync';
import {
  avisoDoCrm,
  doGrupo,
  ehLimiarParada,
  ehLimiarSumido,
  LIMIARES_PARADA,
  LIMIARES_SUMIDO,
  normalizarConfigTriagem,
  ORDEM_NA_TELA,
  resumoDaTriagem,
  ROTULO_GRUPO,
  type ConfigTriagem,
  type GrupoTriagem,
  type ItemTriagem,
} from '../shared/triagem';
import { ATALHOS_LEMBRETE, criarLembreteDaTriagem, instanteDaData, instanteDoAtalho, moverEtapaDaTriagem, naoEnviarDaTriagem, type AtalhoLembrete } from '../shared/triagem-acoes';
import { GRUPOS_COM_IA, MAX_ANALISE, ROTULO_PRECISA, resultadoVigente, type ResultadoIaContato } from '../shared/triagem-estado';
import type { CrmPainel } from './crm';
import { EscolherBloqueio } from './EscolherBloqueio';
import { lerConfigTriagem, salvarConfigTriagem } from './preferencias';
import { assinarTrava, donoDaTrava, liberar, ROTULO_DONO, tentarTravar } from './trava-whatsapp';
import { atualizarCrmDaTriagem, montarTriagem, MotorTriagemIa, type ResumoAnalise, type TriagemMontada } from './triagem-motor';
import { pedir } from './whatsapp';
import { IconeSeta } from './icones';
import { Nome } from './Nome';
import { RetornosSugeridos } from './RetornosSugeridos';

interface Props {
  db: Banco;
  crm: CrmPainel;
  /** A aba está à vista: recarrega a triagem (a varredura grava com a aba escondida). */
  ativa?: boolean;
  /** 0.8.0: entrega a triagem montada (a fila "Agora" usa a mesma). */
  aoMontar?: (m: TriagemMontada) => void;
  /** A pausa entre uma conversa e a próxima. Só os testes trocam (o padrão é esperar de verdade). */
  esperar?: (ms: number) => Promise<void>;
}

const POR_PAGINA = 50;

const TEXTO_BOTAO_IA = `Analisar com IA (até ${MAX_ANALISE})`;

const ROTULO_ACAO_IA = { responder: 'Abrir conversa para responder', lembrete: 'Criar lembrete', fase: 'Mover etapa', nao_enviar: 'Escolher Não enviar mais', nada: '' } as const;

function dataCurta(iso: string | null): string {
  return iso ? formatarDataBr(iso) : 'não lida';
}

export function Triagem({ db, crm, ativa, aoMontar, esperar }: Props) {
  const [config, setConfig] = useState<ConfigTriagem>(lerConfigTriagem);
  const [montada, setMontada] = useState<TriagemMontada | null>(null);
  const [aberto, setAberto] = useState<GrupoTriagem | null>(null);
  const [limites, setLimites] = useState<Partial<Record<GrupoTriagem, number>>>({});
  const [ajustes, setAjustes] = useState(false);
  const [atualizando, setAtualizando] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ chave: string; tipo: 'lembrete' | 'etapa' } | null>(null);
  const [bloqueando, setBloqueando] = useState<ItemTriagem | null>(null);
  const [dono, setDono] = useState(donoDaTrava());
  const [progresso, setProgresso] = useState<{ feitos: number; total: number; nome: string } | null>(null);
  const [resumoIa, setResumoIa] = useState<ResumoAnalise | null>(null);
  const pararRef = useRef(false);
  const vivo = useRef(true);

  useEffect(() => {
    vivo.current = true;
    return () => {
      vivo.current = false;
    };
  }, []);
  useEffect(() => assinarTrava(() => setDono(donoDaTrava())), []);

  const recarregar = useCallback(async () => {
    try {
      const m = await montarTriagem(db, crm.repo, config, new Date());
      if (vivo.current) {
        setMontada(m);
        aoMontar?.(m);
      }
    } catch (e) {
      if (vivo.current) setErro(e instanceof Error ? e.message : String(e));
    }
  }, [db, crm.repo, config, aoMontar]);

  // Recalcula ao abrir a aba, quando o CRM local muda (lembretes, etapas) e quando os ajustes mudam. Nunca consulta o CRM sozinho.
  useEffect(() => {
    void recarregar();
  }, [recarregar, ativa, crm.dados]);

  // Funil: a mesma gravação da aba Funil (local na hora, CRM em seguida).
  const dep = useMemo<DepsFunil | null>(() => {
    const repo = repoDoFunil(crm.repo);
    return repo ? { repo, agora: () => Date.now() } : null;
  }, [crm.repo]);
  const funil = useMemo(() => {
    const local = repositorioFunilLocal(crm.repo);
    if (!dep) return local;
    return repositorioFunilComCrm<ResultadoEnvio>(local, () => subirPendentes(dep), (p) => {
      void p.then((r) => registrarEnvioNoEstado({ ...dep, db }, r)).then(() => crm.recarregar()).catch(() => undefined);
    });
  }, [crm, dep, db]);

  const motor = useMemo(
    () => new MotorTriagemIa({ db, pedir, ia: crm.repo, agora: () => new Date(), aleatorio: Math.random, esperar: esperar ?? ((ms) => new Promise((r) => setTimeout(r, ms))) }),
    [db, crm.repo, esperar],
  );

  function mudarConfig(c: Partial<ConfigTriagem>) {
    const nova = normalizarConfigTriagem({ ...config, ...c });
    setConfig(nova);
    salvarConfigTriagem(nova);
  }

  async function atualizar() {
    setAtualizando(true);
    setErro(null);
    setMsg(null);
    try {
      await atualizarCrmDaTriagem(db, crm.repo, new Date());
      await recarregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      if (vivo.current) setAtualizando(false);
    }
  }

  const bloqueadoPor = dono ? ROTULO_DONO[dono] : null;
  const analisando = dono === 'triagem';

  async function analisar(grupo: GrupoTriagem, refazer?: string) {
    if (!montada) return;
    const d0 = donoDaTrava();
    if (d0 && d0 !== 'triagem') {
      setErro(`Agora não: ${ROTULO_DONO[d0]}.`);
      return;
    }
    if (!tentarTravar('triagem')) return;
    pararRef.current = false;
    setErro(null);
    setMsg(null);
    setResumoIa(null);
    try {
      const itens = doGrupo(montada.resultado, grupo);
      const r = await motor.analisar(itens, {
        parar: () => pararRef.current,
        aoProgredir: (feitos, total, nome) => vivo.current && setProgresso({ feitos, total, nome }),
        ...(refazer ? { refazer: new Set([refazer]) } : {}),
      });
      if (vivo.current) setResumoIa(r);
      await recarregar();
    } catch (e) {
      if (vivo.current) setErro(e instanceof Error ? e.message : String(e));
    } finally {
      if (vivo.current) setProgresso(null);
      liberar('triagem');
    }
  }

  async function abrir(i: ItemTriagem) {
    setErro(null);
    try {
      await abrirConversaNoWhatsApp(crm.repo, { nome: i.nome, ...(i.telefone ? { telefone: i.telefone } : {}) });
    } catch {
      setErro('Não consegui falar com a aba do WhatsApp Web. Abra web.whatsapp.com e recarregue a aba (F5).');
    }
  }

  async function lembrete(i: ItemTriagem, venceEm: number) {
    setMenu(null);
    setErro(null);
    const r = await criarLembreteDaTriagem(crm.repo, i, venceEm, new Date());
    if (r.ok) setMsg(`Lembrete criado para ${i.nome}${r.onde === 'crm' ? ' (no CRM)' : ' (só aqui, na extensão)'}.`);
    else setErro(`Não criei o lembrete de ${i.nome}: ${r.erro}`);
    await crm.recarregar();
    await recarregar();
  }

  async function mover(i: ItemTriagem, fase: Fase) {
    setMenu(null);
    setErro(null);
    try {
      const m = await moverEtapaDaTriagem(funil, i, fase);
      setMsg(m ? `${i.nome} foi para ${rotuloDaFase(fase)}.` : `${i.nome} já estava em ${rotuloDaFase(fase)}.`);
    } catch (e) {
      setErro(`Não movi ${i.nome}: ${e instanceof Error ? e.message : String(e)}`);
    }
    await crm.recarregar();
    await recarregar();
  }

  async function confirmarBloqueio(escolha: EscolhaBloqueio) {
    const alvo = bloqueando;
    setBloqueando(null);
    if (!alvo) return;
    await naoEnviarDaTriagem(db, alvo, escolha, new Date());
    await motor.marcar(alvo.chave, 'aplicado');
    setMsg(escolha.prazo.tipo === 'definitivo' ? `${alvo.nome}: Não enviar mais (definitivo).` : `${alvo.nome} ficou em pausa neste computador.`);
    await recarregar();
  }

  async function aplicarIa(i: ItemTriagem, r: ResultadoIaContato) {
    const ia = r.ia;
    if (!ia) return;
    const agora = new Date();
    if (ia.acaoSugerida === 'responder') {
      await abrir(i);
      await motor.marcar(i.chave, 'aplicado');
    } else if (ia.acaoSugerida === 'lembrete') {
      await lembrete(i, instanteDaData(ia.dataSugeridaLembrete ?? somarDias(hojeNoFuso(agora), 7)));
      await motor.marcar(i.chave, 'aplicado');
    } else if (ia.acaoSugerida === 'fase' && ia.faseSugerida) {
      await mover(i, ia.faseSugerida);
      await motor.marcar(i.chave, 'aplicado');
    } else if (ia.acaoSugerida === 'nao_enviar') {
      setBloqueando(i);
      return;
    }
    await recarregar();
  }

  async function ignorarIa(i: ItemTriagem) {
    await motor.marcar(i.chave, 'ignorado');
    await recarregar();
  }

  if (!montada) return erro ? <p className="aviso" role="alert">Não consegui montar a triagem: {erro}</p> : <p className="carregando">Carregando a triagem…</p>;

  const { resultado, estado } = montada;
  const agoraMs = Date.now();
  const aviso = avisoDoCrm(estado.situacaoCrm, estado.motivoCrm);
  const consulta = estado.crm ? `Lembretes do CRM consultados às ${new Date(estado.crm.em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}.` : '';

  return (
    <div className="cartao" aria-label="Triagem da última varredura" data-triagem>
      <div className="hoje-topo">
        <h3>Triagem</h3>
        <div className="botoes">
          <button type="button" className="pequeno" onClick={() => setAjustes((x) => !x)} aria-expanded={ajustes}>
            Ajustes
          </button>
          <button type="button" className="pequeno" onClick={() => void atualizar()} disabled={atualizando || analisando}>
            {atualizando ? 'Atualizando…' : 'Atualizar'}
          </button>
        </div>
      </div>

      {!montada.temContatos ? (
        <p className="ajuda">Ainda não há varredura guardada. Faça a varredura na aba Varredura e a triagem aparece aqui.</p>
      ) : (
        <>
          <p className="so-leitor" data-triagem-resumo>{resumoDaTriagem(resultado.contagens)}</p>
          <p className="ajuda">
            Só lê a lista de conversas já varrida: nenhuma conversa foi aberta. {resultado.ignorados > 0 ? `${resultado.ignorados} contato(s) ficaram de fora (sem conversa, só número, grupo ou fora do filtro). ` : ''}
            A lista não mostra mensagens não lidas: "esperando" vale para quem escreveu por último há até 7 dias.
          </p>
        </>
      )}
      {aviso && <p className="ajuda ajuda-aviso" data-triagem-crm>{aviso}</p>}
      {estado.situacaoCrm === 'falhou' && estado.crm && <p className="ajuda">Mostrando a última lista do CRM que deu certo.</p>}
      {resultado.crmIncompleto && <p className="aviso">A lista de lembretes do CRM veio cortada (limite de 3.000): "Lembrete vencido" e "Já agendado" podem estar incompletos.</p>}
      {consulta && <p className="ajuda">{consulta}</p>}

      {ajustes && (
        <div className="cartao" aria-label="Ajustes da triagem">
          <label>
            Negociação parada depois de
            <select value={config.diasParada} onChange={(e) => ehLimiarParada(Number(e.target.value)) && mudarConfig({ diasParada: Number(e.target.value) as ConfigTriagem['diasParada'] })}>
              {LIMIARES_PARADA.map((n) => (
                <option key={n} value={n}>{n} dias na mesma etapa</option>
              ))}
            </select>
          </label>
          <label>
            Sumido depois de
            <select value={config.diasSumido} onChange={(e) => ehLimiarSumido(Number(e.target.value)) && mudarConfig({ diasSumido: Number(e.target.value) as ConfigTriagem['diasSumido'] })}>
              {LIMIARES_SUMIDO.map((n) => (
                <option key={n} value={n}>{n} dias sem conversa</option>
              ))}
            </select>
          </label>
          <label>
            Nome contém (opcional)
            <input value={config.nome} onChange={(e) => mudarConfig({ nome: e.target.value })} placeholder="ex.: CLIENTE" />
          </label>
          <label>
            Região (opcional)
            <input value={config.regiao} onChange={(e) => mudarConfig({ regiao: e.target.value })} placeholder="ex.: RN, 84" />
          </label>
          <p className="ajuda">Os dois filtros ficam desligados até você preencher. A região usa a UF no nome ou o DDD do telefone conhecido.</p>
        </div>
      )}

      {msg && <p className="info" role="status">{msg}</p>}
      {erro && <p className="erro" role="alert">{erro}</p>}
      {progresso && (
        <p className="info" role="status" data-triagem-progresso>
          Analisando {progresso.feitos} de {progresso.total}: {progresso.nome}
        </p>
      )}
      {resumoIa && !progresso && (
        <p className="info" data-triagem-fim>
          {resumoIa.parou ? 'Parado por você. ' : ''}
          {resumoIa.analisados} analisada(s){resumoIa.semResultado > 0 ? `, ${resumoIa.semResultado} sem resultado` : ''}
          {resumoIa.jaAnalisados > 0 ? `, ${resumoIa.jaAnalisados} já analisada(s) nos últimos 7 dias` : ''}
          {resumoIa.restantes > 0 ? `, ${resumoIa.restantes} ficaram para o próximo pedido` : ''}. Nada foi enviado.
          {resumoIa.aviso ? ` ${resumoIa.aviso}` : ''}
        </p>
      )}

      {bloqueando && (
        <EscolherBloqueio titulo="Não enviar mais" alvo={bloqueando.nome} aoConfirmar={confirmarBloqueio} aoCancelar={() => setBloqueando(null)} />
      )}

      <RetornosSugeridos db={db} crm={crm} ativa={ativa} />

      {montada.temContatos &&
        ORDEM_NA_TELA.map((g) => {
          const itens = doGrupo(resultado, g);
          if (itens.length === 0 && (g === 'emDia' || g === 'naoEnviar')) return null;
          const limite = limites[g] ?? POR_PAGINA;
          const abertoAqui = aberto === g;
          const comIa = (GRUPOS_COM_IA as readonly string[]).includes(g);
          const nVigentes = itens.filter((i) => resultadoVigente(estado.ia[i.chave], agoraMs)).length;
          return (
            <div key={g} data-grupo={g} className="linha-cartao" data-zero={itens.length === 0 ? '' : undefined}>
              <button type="button" className="linha-acao" aria-expanded={abertoAqui} aria-label={`${abertoAqui ? 'Fechar' : 'Ver'}: ${itens.length} em ${ROTULO_GRUPO[g]}`} onClick={() => setAberto(abertoAqui ? null : g)} disabled={itens.length === 0}>
                <span className="linha-ponto" />
                <span className="linha-titulo">{ROTULO_GRUPO[g]}</span>
                <span className="hoje-numero">{itens.length}</span>
                <IconeSeta />
              </button>
              {abertoAqui && g === 'agendado' && itens.length > 0 && <p className="ajuda">Já tem lembrete no CRM: o agendamento prevalece, não mexa.</p>}
              {abertoAqui && g === 'naoEnviar' && itens.length > 0 && <p className="ajuda">Fora de tudo: não entram em nenhum outro grupo.</p>}
              {comIa && itens.length > 0 && (
                <div className="botoes">
                  {analisando ? (
                    <button type="button" className="pequeno perigo" onClick={() => (pararRef.current = true)}>Parar</button>
                  ) : (
                    <button type="button" className="pequeno primario" onClick={() => void analisar(g)} disabled={bloqueadoPor != null || estado.situacaoCrm === 'sem-login'} title={bloqueadoPor ? `Agora não: ${bloqueadoPor}.` : estado.situacaoCrm === 'sem-login' ? 'Entre no CRM (aba Dados) para usar a IA.' : undefined}>
                      {TEXTO_BOTAO_IA}
                    </button>
                  )}
                  {nVigentes > 0 && <span className="ajuda">{nVigentes} já analisado(s) nos últimos 7 dias (não repete sozinho).</span>}
                </div>
              )}
              {abertoAqui && comIa && itens.length > 0 && <p className="ajuda">A IA abre cada conversa só para ler e mostra o que sugere. Você decide cada passo; nada é enviado.</p>}
              {abertoAqui && (
                <>
                  <ul className="lista" style={{ maxHeight: 'none' }}>
                    {itens.slice(0, limite).map((i) => {
                      const r = estado.ia[i.chave];
                      const vigente = resultadoVigente(r, agoraMs) ? r : undefined;
                      const menuAqui = menu?.chave === i.chave ? menu.tipo : null;
                      return (
                        <li key={i.chave} className="cliente-item" data-triagem-item={i.chave}>
                          <div className="cliente-topo">
                            <Nome nome={i.nome} />
                          </div>
                          <div className="suave cliente-meta">
                            <span>{i.motivo}</span>
                            {' · '}
                            <span>Última conversa: {dataCurta(i.ultimaConversa)}</span>
                            {i.marcas.length > 0 && <span> · Também: {i.marcas.map((m) => ROTULO_GRUPO[m].toLowerCase()).join(', ')}</span>}
                            {i.relacao === 'nunca-falei' && i.grupo !== 'emDia' && <span data-nunca-falou> · Você nunca falou com este contato (conferido na conversa)</span>}
                          </div>
                          {(i.etiquetas?.length ?? 0) > 0 && (
                            <div className="funil-selos" data-triagem-etiquetas>
                              {i.etiquetas?.map((e) => (
                                <span key={e.nome} className="etq" style={{ background: e.cor }}>{e.nome}</span>
                              ))}
                              {(i.maisEtiquetas ?? 0) > 0 && <span className="funil-mais" title="Há mais etiquetas neste contato">+{i.maisEtiquetas}</span>}
                            </div>
                          )}
                          {vigente && vigente.estado !== 'ignorado' && vigente.ia && (
                            <div className="cartao" data-ia={vigente.estado} style={{ margin: '4px 0' }}>
                              <p style={{ margin: 0 }}><b>O cliente quer:</b> {vigente.ia.intencao}</p>
                              <p style={{ margin: 0 }}><b>Precisa de contato agora:</b> {ROTULO_PRECISA[vigente.ia.precisaContatoAgora]}</p>
                              <p style={{ margin: 0 }}><b>Motivo:</b> {vigente.ia.motivo}</p>
                              {vigente.estado === 'aplicado' ? (
                                <p className="ajuda">Você já aplicou a sugestão.</p>
                              ) : (
                                <div className="botoes">
                                  {vigente.ia.acaoSugerida !== 'nada' ? (
                                    <button type="button" className="pequeno primario" onClick={() => void aplicarIa(i, vigente)} disabled={bloqueadoPor != null && vigente.ia.acaoSugerida === 'responder'}>
                                      {vigente.ia.acaoSugerida === 'lembrete'
                                        ? `Criar lembrete para ${formatarDataBr(vigente.ia.dataSugeridaLembrete ?? somarDias(hojeNoFuso(new Date()), 7))}`
                                        : vigente.ia.acaoSugerida === 'fase' && vigente.ia.faseSugerida
                                          ? `Mover para ${rotuloDaFase(vigente.ia.faseSugerida)}`
                                          : ROTULO_ACAO_IA[vigente.ia.acaoSugerida]}
                                    </button>
                                  ) : (
                                    <span className="ajuda">A IA não sugere nenhuma ação.</span>
                                  )}
                                  <button type="button" className="pequeno" onClick={() => void ignorarIa(i)}>Ignorar</button>
                                </div>
                              )}
                            </div>
                          )}
                          {vigente?.estado === 'ignorado' && <p className="ajuda">Sugestão da IA ignorada.</p>}
                          {r && r.estado === 'erro' && <p className="ajuda">Não analisado: {r.erro}</p>}
                          <div className="botoes">
                            <button type="button" className="pequeno primario" onClick={() => void abrir(i)} disabled={dono != null} title={bloqueadoPor ? `Agora não: ${bloqueadoPor}.` : undefined}>
                              Abrir conversa
                            </button>
                            {g !== 'agendado' && g !== 'naoEnviar' && (
                              <button type="button" className="pequeno" aria-expanded={menuAqui === 'lembrete'} onClick={() => setMenu(menuAqui === 'lembrete' ? null : { chave: i.chave, tipo: 'lembrete' })}>
                                Criar lembrete
                              </button>
                            )}
                            {g !== 'naoEnviar' && (
                              <button type="button" className="pequeno" aria-expanded={menuAqui === 'etapa'} onClick={() => setMenu(menuAqui === 'etapa' ? null : { chave: i.chave, tipo: 'etapa' })}>
                                Mover etapa
                              </button>
                            )}
                            {g !== 'naoEnviar' && (
                              <button type="button" className="pequeno perigo" onClick={() => setBloqueando(i)}>
                                Não enviar mais
                              </button>
                            )}
                            {comIa && vigente && (
                              <button type="button" className="pequeno" onClick={() => void analisar(g, i.chave)} disabled={dono != null || estado.situacaoCrm === 'sem-login'}>
                                Analisar de novo
                              </button>
                            )}
                          </div>
                          {menuAqui === 'lembrete' && (
                            <div className="botoes" role="group" aria-label="Quando lembrar">
                              {ATALHOS_LEMBRETE.map((a) => (
                                <button key={a.id} type="button" className="pequeno" onClick={() => void lembrete(i, instanteDoAtalho(a.id as AtalhoLembrete, new Date()))}>
                                  {a.rotulo}
                                </button>
                              ))}
                            </div>
                          )}
                          {menuAqui === 'etapa' && (
                            <div className="botoes" role="group" aria-label="Mover para a etapa">
                              {FASES.filter((f) => f.id !== i.fase).map((f) => (
                                <button key={f.id} type="button" className="pequeno" onClick={() => void mover(i, f.id)}>
                                  {f.rotulo}
                                </button>
                              ))}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                  {itens.length > limite && (
                    <div className="botoes">
                      <button type="button" className="pequeno" onClick={() => setLimites({ ...limites, [g]: limite + POR_PAGINA })}>
                        Ver mais ({itens.length - limite} restantes)
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          );
        })}
    </div>
  );
}
