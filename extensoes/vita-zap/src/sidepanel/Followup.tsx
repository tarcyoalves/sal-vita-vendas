// Painel "Follow-up" (v0.7.54): cobrança automática de quem não respondeu + "Precisa de você" com resposta sugerida.
//
// - Cobrança automática: o MESMO Executor das campanhas (teto diário compartilhado, horário, intervalo 60–120 s, freio,
//   opt-out, conversa conferida antes do clique). Aqui só se monta a campanha de cobrança e se liga o Executor.
// - Precisa de você: NUNCA sai sozinho. "Abrir e colar" só cola o texto; quem envia é você (Enter).
// - Fica sempre montado (como a aba de envio): trocar de aba não interrompe a cobrança em andamento.

import { ComoFunciona } from './ComoFunciona';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Banco } from '../shared/banco';
import {
  DIAS_MAXIMO,
  DIAS_MINIMO,
  MAX_COBRANCAS,
  PERIODOS_FOLLOWUP,
  ROTULO_CLASSE,
  type ConfigFollowup,
  type Followup,
} from '../shared/followup';
import { podeEnviar, ROTULO_MODO } from '../shared/automaticos';
import { MSG_ESCREVA_ANTES, podeLigar, rotuloOrigem, type RascunhoMensagem } from '../shared/followup-estilo';
import { ehEventoConteudo } from '../shared/mensagens';
import { dentroDoHorario } from '../shared/politica';
import { montarMensagem } from '../shared/texto';
import { formatarDataBr, hojeNoFuso } from '../shared/datas';
import {
  campanhasGuardadas,
  linhasDaSituacao,
  mensagemDeLeituraComProblema,
  mensagemDeNadaParaVerificar,
  passoAtual,
  situacaoAgora,
  type PassoFollowup,
} from '../shared/situacao-followup';
import type { CrmPainel } from './crm';
import { aoMudarModo } from './automaticos-motor';
import { type EstadoExecutor, Executor } from './executor';
import { MotorFollowup, type ResumoRodada, type VisaoFollowup } from './followup-motor';
import { MensagemCobranca } from './MensagemCobranca';
import { iniciarBatimento, protegerContraFechamento, MOTIVO_PAINEL_FECHADO } from './protecao';
import { assinarTrava, donoDaTrava, liberar, ROTULO_DONO, tentarTravar } from './trava-whatsapp';
import { useTrava } from './trava';
import { EscolherBloqueio } from './EscolherBloqueio';
import { useEquipe } from './equipe';
import { pedir } from './whatsapp';

interface Props {
  db: Banco;
  crm: CrmPainel;
  /** A aba está à vista: recarrega as listas (a reativação grava itens aqui enquanto a aba está escondida). */
  ativa?: boolean;
  /** Abre a aba "Automáticos" (modo, placar, fila e "O que a IA fez"). */
  aoAbrirAutomaticos?: () => void;
}

const MAX_CAMPANHAS_VISIVEIS = 30;

const PASSOS: ReadonlyArray<{ n: PassoFollowup; texto: string }> = [
  { n: 1, texto: 'Envie uma campanha (aba 3. Envio)' },
  { n: 2, texto: 'Espere alguns dias' },
  { n: 3, texto: 'Clique em Verificar respostas' },
  { n: 4, texto: 'Julgue as decisões na aba Automáticos' },
];

type Lista = 'cobranca' | 'precisa' | 'saiu' | 'resolvido';

/** De quanto em quanto tempo o painel aberto confere se há o que fazer (sem tocar no WhatsApp quando não há). */
const INTERVALO_CICLO_MS = 20 * 60_000;
const PRIMEIRO_CICLO_MS = 20_000;

/** Pausas por horário/teto/painel escondido: o ciclo tenta de novo sozinho. Qualquer outra (freio, erro) exige "Retomar". */
export function pausaBenigna(motivo: string | null | undefined): boolean {
  return motivo != null && (/^(domingo|fora do horário|teto diário|CRM indisponível|automático em)/.test(motivo) || motivo === MOTIVO_PAINEL_FECHADO);
}

export function Followup({ db, crm, ativa, aoAbrirAutomaticos }: Props) {
  const trava = useTrava(db, crm);
  const equipe = useEquipe(db, crm);
  const motor = useMemo(
    () =>
      new MotorFollowup({
        db,
        pedir,
        ia: crm.repo,
        criarLembrete: async (nome, venceEm, agora) => {
          const r = await crm.repo.criarLembrete({ ref: { nome }, venceEm }, agora);
          return r.ok ? null : r.erro;
        },
        agora: () => new Date(),
        aleatorio: Math.random,
        esperar: (ms) => new Promise((r) => setTimeout(r, ms)),
        // Trava de agendamento: quem tem agendamento futuro no CRM não é cobrado (lista fresca no começo da rodada).
        travar: trava ? (contatos) => trava.varios(contatos, true) : undefined,
        // Equipe (0.7.60): "não enviar mais" fresco e contato da equipe antes de decidir quem cobrar.
        preparar: equipe ? (contatos) => equipe.preparar(contatos) : undefined,
      }),
    [db, crm.repo, trava, equipe],
  );

  const [visao, setVisao] = useState<VisaoFollowup | null>(null);
  const [lista, setLista] = useState<Lista>('precisa');
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [resumo, setResumo] = useState<ResumoRodada | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  // 0.7.69: a verificação nunca fica muda: quando lê 0 conversas, aqui vai o porquê exato.
  const [semLeitura, setSemLeitura] = useState<string | null>(null);
  const [verTodasCampanhas, setVerTodasCampanhas] = useState(false);
  const [executor, setExecutor] = useState<Executor | null>(null);
  const [estado, setEstado] = useState<EstadoExecutor | null>(null);
  const [rascunhos, setRascunhos] = useState<Record<string, string>>({});
  const [dono, setDono] = useState(donoDaTrava());
  const manualRef = useRef<{ id: string; nome: string } | null>(null);
  const pararRef = useRef(false);
  const precisaRetomarRef = useRef(false);
  const parouAteRef = useRef<string | null>(null);
  const emCicloRef = useRef(false);
  const visaoRef = useRef<VisaoFollowup | null>(null);
  visaoRef.current = visao;
  const estadoDoExecutor = useRef<EstadoExecutor | null>(null);
  estadoDoExecutor.current = estado;

  const recarregar = useCallback(async () => {
    setVisao(await motor.carregar());
  }, [motor]);

  useEffect(() => {
    void recarregar();
  }, [recarregar, ativa]);
  useEffect(() => assinarTrava(() => setDono(donoDaTrava())), []);
  // O modo (Desligado | Observação | Ligado) é escolhido na aba "Automáticos": recarrega a configuração quando ele muda.
  useEffect(() => aoMudarModo(() => void recarregar()), [recarregar]);

  // ── Executor da cobrança (o mesmo das campanhas) ──────────────────────────

  useEffect(() => {
    if (!executor) {
      setEstado(null);
      return;
    }
    const sair = executor.assinar((e) => {
      setEstado(e);
      void motor.aplicarCampanha(e.campanha).then(recarregar);
    });
    const ouvir = (msg: unknown) => {
      if (ehEventoConteudo(msg)) void executor.aoReceberEvento(msg);
    };
    chrome.runtime.onMessage.addListener(ouvir);
    const desproteger = protegerContraFechamento(executor);
    return () => {
      desproteger();
      sair();
      chrome.runtime.onMessage.removeListener(ouvir);
      if (executor.atual.fase !== 'parada' && executor.atual.fase !== 'concluida') void executor.pausar('follow-up trocou de campanha');
    };
  }, [executor, motor, recarregar]);

  const rodando = estado != null && estado.fase !== 'parada' && estado.fase !== 'concluida';
  useEffect(() => {
    if (!rodando) return;
    return iniciarBatimento(pedir);
  }, [rodando]);

  // Terminou ou parou: solta a trava; pausa que não é de horário/teto exige "Retomar" do atendente.
  useEffect(() => {
    if (!estado || rodando) return;
    liberar('followup');
    if (estado.fase === 'parada') {
      if (pausaBenigna(estado.mensagem)) {
        if (/^teto diário/.test(estado.mensagem ?? '')) parouAteRef.current = hojeNoFuso(new Date());
      } else if (estado.mensagem) precisaRetomarRef.current = true;
    }
  }, [estado, rodando]);

  // Mensagem em voo (o painel fechou no meio de uma cobrança): confere a conversa antes de qualquer colagem.
  useEffect(() => {
    let vivo = true;
    void motor.campanhaEmVoo().then(async (c) => {
      if (!c || !vivo) return;
      const ex = new Executor({ db, pedir, agora: () => new Date(), aleatorio: Math.random, agendar: (fn, ms) => { const t = setTimeout(fn, ms); return () => clearTimeout(t); }, obterEnvioAutomatico: () => true, trava: trava?.executor, equipe: equipe?.executor, aoEnviar: equipe?.aoEnviar, aposConcluir: equipe?.aposConcluir }, c);
      ex.setEnvioAutomatico(true);
      const ok = await ex.reconciliar();
      await motor.aplicarCampanha(ex.atual.campanha);
      if (vivo) {
        await recarregar();
        if (!ok) setAviso('Havia uma cobrança em andamento quando o painel fechou e não consegui conferir a conversa. Abra o WhatsApp Web e use "Verificar agora".');
      }
    });
    return () => {
      vivo = false;
    };
  }, [motor, db, recarregar, trava, equipe]);

  // Envio detectado numa resposta que VOCÊ mandou ("Abrir e colar"): sai de "Precisa de você".
  useEffect(() => {
    const ouvir = (msg: unknown) => {
      if (!ehEventoConteudo(msg) || msg.tipo !== 'vitaZap:envioDetectado') return;
      const m = manualRef.current;
      if (!m || m.nome !== msg.nome) return;
      manualRef.current = null;
      void motor.marcarResolvido(m.id, 'respondido por você').then(recarregar);
    };
    chrome.runtime.onMessage.addListener(ouvir);
    return () => chrome.runtime.onMessage.removeListener(ouvir);
  }, [motor, recarregar]);

  // ── Ciclo ─────────────────────────────────────────────────────────────────

  const iniciarCobrancas = useCallback(
    async (config: ConfigFollowup): Promise<boolean> => {
      const campanha = await motor.montarCampanhaDeCobranca(config);
      await recarregar();
      if (!campanha) return false;
      const ex = new Executor(
        {
          db,
          pedir,
          agora: () => new Date(),
          aleatorio: Math.random,
          agendar: (fn, ms) => {
            const t = setTimeout(fn, ms);
            return () => clearTimeout(t);
          },
          // Envio automático É a decisão do dono para o follow-up (com a confirmação do risco): mesma rotina das campanhas.
          obterEnvioAutomatico: () => true,
          trava: trava?.executor,
          equipe: equipe?.executor,
          aoEnviar: equipe?.aoEnviar, aposConcluir: equipe?.aposConcluir,
        },
        campanha,
      );
      ex.setEnvioAutomatico(true);
      setExecutor(ex);
      await ex.iniciar();
      return true;
    },
    [motor, db, recarregar, trava, equipe],
  );

  /** Verifica (lê as conversas, IA) e, se a cobrança automática está ligada e nada pausa, manda as cobranças. */
  const executarCiclo = useCallback(
    async (manual: boolean): Promise<void> => {
      if (!visaoRef.current) return;
      if (emCicloRef.current) {
        if (manual) setAviso('Já estou trabalhando nisso. Espere terminar (ou clique em "Parar agora") e tente de novo.');
        return;
      }
      const dono0 = donoDaTrava();
      if (dono0 && dono0 !== 'followup') {
        if (manual) setAviso(`Agora não: ${ROTULO_DONO[dono0]}.`);
        return;
      }
      if (!tentarTravar('followup')) {
        if (manual) setAviso('Agora não: o WhatsApp está ocupado com outra tarefa do Vita Zap. Espere ela terminar e tente de novo.');
        return;
      }
      emCicloRef.current = true;
      pararRef.current = false;
      setAviso(null);
      setSemLeitura(null);
      setResumo(null);
      let entregouAoExecutor = false;
      try {
        setOcupado('Lendo as conversas…');
        // Configuração fresca: o modo pode ter mudado na aba "Automáticos" desde a última vez que esta aba carregou.
        const r = await motor.verificar((await motor.carregar()).config, { recentes: manual, forcar: manual, parar: () => pararRef.current, aoProgredir: setOcupado });
        setResumo(r);
        if (r.lidas === 0 && r.parou && r.aviso) setAviso(mensagemDeLeituraComProblema(r.aviso));
        else if (r.aviso) setAviso(r.aviso);
        else if (r.lidas === 0 && r.parou) setSemLeitura('A verificação foi parada antes de ler qualquer conversa.');
        else if (r.lidas === 0 && manual) {
          // Nunca fica mudo: o quadro diz exatamente por que não havia nada para ler (mesmas regras do botão).
          const v = await motor.carregar();
          const agora = new Date();
          setSemLeitura(mensagemDeNadaParaVerificar(situacaoAgora(v, v.config, agora, { recentes: true, forcar: true }), agora));
        }
        await recarregar();
        const config = (await motor.carregar()).config;
        // Só o modo Ligado envia: em Observação a rodada lê, classifica, decide e prepara o texto, e para por aí.
        if (podeEnviar(config) && !config.pausado && !r.parou && !(precisaRetomarRef.current && !manual)) {
          setOcupado('Preparando as cobranças…');
          entregouAoExecutor = await iniciarCobrancas(config);
        }
      } catch (e) {
        setAviso(e instanceof Error ? e.message : String(e));
      } finally {
        setOcupado(null);
        emCicloRef.current = false;
        // Se o Executor não assumiu, solta a trava (se assumiu, ela cai quando ele parar: efeito do estado).
        if (!entregouAoExecutor) liberar('followup');
      }
    },
    [motor, recarregar, iniciarCobrancas],
  );

  const ligadoSemPausa = visao?.config.ligado === true && visao.config.pausado !== true;
  // Painel aberto + cobrança ligada: confere periodicamente (só mexe no WhatsApp se há conversa a ler ou cobrança a enviar).
  useEffect(() => {
    if (!ligadoSemPausa) return;
    const tentar = () => {
      if (document.visibilityState !== 'visible' || precisaRetomarRef.current) return;
      if (parouAteRef.current === hojeNoFuso(new Date())) return;
      if (!dentroDoHorario(new Date()).ok) return;
      if (estadoDoExecutor.current && executorAtivo(estadoDoExecutor.current)) return;
      void executarCiclo(false);
    };
    const primeiro = setTimeout(tentar, PRIMEIRO_CICLO_MS);
    const periodico = setInterval(tentar, INTERVALO_CICLO_MS);
    return () => {
      clearTimeout(primeiro);
      clearInterval(periodico);
    };
  }, [ligadoSemPausa, executarCiclo]);

  // ── Ações ─────────────────────────────────────────────────────────────────

  const mudarConfig = async (mudanca: Partial<ConfigFollowup>): Promise<void> => {
    if (!visao) return;
    await motor.salvarConfig({ ...visao.config, ...mudanca });
    await recarregar();
    if (mudanca.pausado === true && executor && executorAtivo(executor.atual)) await executor.pausar('follow-up pausado por você');
    if (mudanca.pausado === false) precisaRetomarRef.current = false;
  };

  /** Salva a mensagem do dono e refaz o texto de quem já está na fila (nunca sai texto preparado com a configuração antiga). */
  const salvarMensagem = async (r: RascunhoMensagem): Promise<void> => {
    if (!visao || emCicloRef.current) return;
    emCicloRef.current = true;
    setOcupado('Salvando a mensagem e refazendo os textos da fila…');
    try {
      await motor.salvarConfig({ ...visao.config, modo: r.modo, textos1: r.textos1, textos2: r.textos2, estilo: r.estilo });
      await recarregar();
      setAviso(null);
    } catch (e) {
      setAviso(e instanceof Error ? e.message : String(e));
    } finally {
      setOcupado(null);
      emCicloRef.current = false;
    }
  };

  const verificarAgora = async (): Promise<void> => {
    await executarCiclo(true);
  };

  const pararTudo = async (): Promise<void> => {
    pararRef.current = true;
    if (executor && executorAtivo(executor.atual)) await executor.pausar('pausado por você');
  };

  const retomar = async (): Promise<void> => {
    precisaRetomarRef.current = false;
    parouAteRef.current = null;
    await executarCiclo(true);
  };

  const abrirEColar = async (f: Followup, texto: string): Promise<void> => {
    const t = texto.trim();
    if (t === '') return;
    if (!tentarTravar('manual')) {
      const d = donoDaTrava();
      setAviso(`Agora não: ${d ? ROTULO_DONO[d] : 'WhatsApp ocupado'}.`);
      return;
    }
    setAviso(null);
    try {
      const r = await pedir({ tipo: 'abrirEColar', nome: f.nome, texto: t, envioAutomatico: false }, true);
      if (!r.ok) setAviso(r.erro);
      else {
        manualRef.current = { id: f.id, nome: f.nome };
        setAviso(`Texto colado na conversa de ${f.nome}. Confira e aperte Enter: quem envia é você.`);
      }
    } finally {
      liberar('manual');
    }
  };

  const abrirConversa = async (f: Followup): Promise<void> => {
    if (!tentarTravar('manual')) return;
    try {
      const r = await pedir({ tipo: 'lerConversa', nome: f.nome }, true);
      if (!r.ok && r.codigo !== 'grupo' && r.codigo !== 'nao_confirmado') setAviso(r.erro);
    } finally {
      liberar('manual');
    }
  };

  const acao = (fn: () => Promise<void>) => () => void fn().then(recarregar);
  // 0.7.68: "Não enviar mais" abre a escolha do prazo.
  const [bloqueando, setBloqueando] = useState<{ id: string; nome: string } | null>(null);

  if (!visao) return <p className="carregando">Carregando…</p>;
  const { config, listas } = visao;
  const agoraTela = new Date();
  const situacao = situacaoAgora(visao, config, agoraTela);
  const passo = passoAtual(situacao, visao.julgamentosPendentes);
  const campanhas = campanhasGuardadas(visao, config, agoraTela);
  const bloqueadoPor = dono && dono !== 'followup' ? ROTULO_DONO[dono] : null;
  const trabalhando = ocupado != null || rodando;

  return (
    <section>
      {bloqueando && (
        <EscolherBloqueio
          titulo="Não enviar mais"
          alvo={`${bloqueando.nome}: não recebe campanha, cobrança, reativação nem Pedir à IA.`}
          aoConfirmar={async (escolha) => {
            const id = bloqueando.id;
            setBloqueando(null);
            await motor.naoEnviarMais(id, escolha);
            await recarregar();
          }}
          aoCancelar={() => setBloqueando(null)}
        />
      )}
      <div className="cartao" aria-label="Passo a passo">
        <h3>Como funciona, passo a passo</h3>
        <ol className="passos">
          {PASSOS.map((p) => (
            <li key={p.n} className={p.n === passo ? 'passo-atual' : undefined} aria-current={p.n === passo ? 'step' : undefined}>
              {p.n}. {p.n === 2 ? `Espere ${config.dias} dia(s)` : p.texto}
            </li>
          ))}
        </ol>
        <p className="ajuda">O passo em destaque é o que falta fazer agora.</p>
      </div>

      <div className="cartao" aria-label="Situação agora">
        <h3>Situação agora</h3>
        <ul className="lista">
          {linhasDaSituacao(situacao, agoraTela).map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
        <p className="ajuda">
          O botão "Verificar respostas agora" já lê quem foi enviado há mais de 2 horas. Sozinho, o Vita Zap lê depois de {config.dias} dia(s). Deixe este painel aberto: se você fechar, nada é enviado.
        </p>
      </div>

      <div className="cartao">
        <h3>Follow-up com IA</h3>
        <p className="ajuda">Depois de um disparo, o Vita Zap lê as conversas. Ele só lê: não escreve nada sem as regras de segurança.</p>
        <ComoFunciona>
        <ul className="ajuda" style={{ margin: '4px 0 4px 18px', padding: 0 }}>
          <li>Quem <b>não respondeu</b> é cobrado sozinho depois de {config.dias} dia(s), no máximo {MAX_COBRANCAS} vezes.</li>
          <li>Quem <b>respondeu</b> e precisa de atenção (preço, interesse, reclamação, pergunta, compra depois) vai para <b>Precisa de você</b>, com uma resposta sugerida. Você confere e envia.</li>
          <li>Quem pede para sair vai para "Não enviar mais".</li>
        </ul>
        <p className="ajuda">As <b>Orientações para a IA</b> (aba "Pedir à IA") valem aqui também, sempre abaixo das regras de segurança.</p>
        </ComoFunciona>
        <p style={{ fontSize: 13, fontWeight: 600, margin: '4px 0' }}>
          Cobrança automática: <span aria-label="Modo atual">{ROTULO_MODO[config.automatico]}</span>
          {aoAbrirAutomaticos && (
            <button type="button" className="pequeno" style={{ marginLeft: 8 }} onClick={aoAbrirAutomaticos}>
              Mudar o modo (aba Automáticos)
            </button>
          )}
        </p>
        {config.automatico === 'observacao' && <p className="info">Observação: a IA lê e decide, mas NADA é cobrado. Na aba Automáticos, julgue o que ela faria (clique em Acertou ou Errou).</p>}
        {config.migradoParaObservacao && <p className="aviso" role="alert">A cobrança automática estava ligada numa versão anterior e agora está em Observação: nada é enviado até o placar da IA aprovar e você ligar de novo.</p>}
        {!podeLigar(config).ok && !config.ligado && <p className="aviso">{MSG_ESCREVA_ANTES}: use "Sua mensagem de cobrança", logo abaixo.</p>}
        <div style={{ marginTop: 8, fontSize: 12.5, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
          <label htmlFor="followup-dias">Cobrar depois de</label>
          <select id="followup-dias" value={config.dias} onChange={(e) => void mudarConfig({ dias: Number(e.target.value) })} style={{ width: 'auto' }}>
            {Array.from({ length: DIAS_MAXIMO - DIAS_MINIMO + 1 }, (_, i) => i + DIAS_MINIMO).map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          <span>dia(s) sem resposta. É também o tempo mínimo entre uma cobrança e outra.</span>
        </div>
        <div style={{ marginTop: 8, fontSize: 12.5, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
          <label htmlFor="followup-periodo">Acompanhar disparos dos últimos</label>
          <select id="followup-periodo" value={config.periodoDias} onChange={(e) => void mudarConfig({ periodoDias: Number(e.target.value) })} style={{ width: 'auto' }}>
            {PERIODOS_FOLLOWUP.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          <span>dias</span>
        </div>
        <ComoFunciona titulo="Sobre o período">
          <p className="ajuda">Disparos mais antigos que isso não são acompanhados. Se você aumentar, os disparos antigos que cabem no novo período passam a ser acompanhados na próxima verificação. Cobrar conversa muito antiga pode soar estranho; a IA lê a conversa antes e quem respondeu nunca recebe nada sozinho.</p>
        </ComoFunciona>
        <p className="aviso" style={{ marginTop: 8 }}>Atenção: o envio automático pelo WhatsApp Web viola os Termos de Serviço do WhatsApp e pode levar ao bloqueio ou banimento do número. Os limites do Vita Zap reduzem o risco, mas não o eliminam. Quem respondeu NUNCA recebe nada sozinho: você revisa e envia.</p>
        <div className="botoes">
          <button type="button" className="primario" disabled={trabalhando || bloqueadoPor != null} onClick={() => void verificarAgora()} title="Lê agora as conversas dos disparos enviados há mais de 2 horas e manda as respostas para a IA">
            Verificar respostas agora
          </button>
          {config.ligado && !config.pausado && (
            <button type="button" onClick={() => void mudarConfig({ pausado: true })}>
              Pausar follow-up
            </button>
          )}
          {config.ligado && config.pausado && (
            <button type="button" className="primario" onClick={() => void mudarConfig({ pausado: false })}>
              Retomar follow-up
            </button>
          )}
          {trabalhando && (
            <button type="button" onClick={() => void pararTudo()}>
              Parar agora
            </button>
          )}
          {precisaRetomarRef.current && config.ligado && !trabalhando && (
            <button type="button" onClick={() => void retomar()}>
              Conferi o WhatsApp: retomar
            </button>
          )}
        </div>
        {config.ligado && config.pausado && <p className="aviso">Follow-up pausado: nada é cobrado sozinho até você retomar.</p>}
        {bloqueadoPor && <p className="ajuda">Aguardando: {bloqueadoPor}.</p>}
        {ocupado && <p className="info">{ocupado}</p>}
        {aviso && <p className="aviso">{aviso}</p>}
        {semLeitura && <p className="aviso" role="status" data-testid="sem-leitura">{semLeitura}</p>}
        {resumo && resumo.lidas > 0 && (
          <p className="ajuda">
            Resultado: {resumo.lidas} conversa(s) lida(s) · {resumo.cobrancas} para cobrar · {resumo.precisam} precisam de você · {resumo.saidas} pediram para sair · {resumo.resolvidos} resolvidas · {resumo.revisar} para você conferir{resumo.parou ? ' · parou antes do fim' : ''}.
          </p>
        )}
      </div>

      <div className="cartao" aria-label="Campanhas guardadas">
        <h3>Campanhas guardadas neste computador ({campanhas.length})</h3>
        {campanhas.length === 0 ? (
          <p className="ajuda">Nenhuma campanha guardada neste computador. O follow-up só acompanha mensagens enviadas pela aba 3. Envio do Vita Zap; mensagens mandadas à mão no WhatsApp não entram.</p>
        ) : (
          <>
            <ul className="lista">
              {(verTodasCampanhas ? campanhas : campanhas.slice(0, MAX_CAMPANHAS_VISIVEIS)).map((c) => (
                <li key={c.id}>
                  <b>{c.nome}</b> <small>{formatarDataBr(hojeNoFuso(new Date(c.criadaEm)))} · {c.enviados} enviado(s)</small>
                  <div className="ajuda">{c.texto}</div>
                </li>
              ))}
            </ul>
            {campanhas.length > MAX_CAMPANHAS_VISIVEIS && (
              <button type="button" className="pequeno" onClick={() => setVerTodasCampanhas((v) => !v)}>
                {verTodasCampanhas ? 'Mostrar só as 30 mais recentes' : `Ver todas (${campanhas.length})`}
              </button>
            )}
          </>
        )}
      </div>

      <MensagemCobranca config={config} ocupado={trabalhando} onSalvar={salvarMensagem} />

      <div className="botoes" role="tablist" aria-label="Listas do follow-up">
        {(
          [
            ['cobranca', `Cobrança automática (${listas.cobranca.length})`],
            ['precisa', `Precisa de você (${listas.precisa.length})`],
            ['saiu', `Pediram para sair (${listas.saiu.length})`],
            ['resolvido', `Resolvido (${listas.resolvido.length})`],
          ] as const
        ).map(([id, rotulo]) => (
          <button key={id} type="button" role="tab" aria-selected={lista === id} className={lista === id ? 'primario pequeno' : 'pequeno'} onClick={() => setLista(id)}>
            {rotulo}
          </button>
        ))}
      </div>

      {lista === 'cobranca' && (
        <div className="cartao">
          <h3>
            Cobrança automática — {listas.cobranca.length} agendada(s), {visao.enviadasHoje} enviada(s) hoje
          </h3>
          {config.automatico === 'observacao' && <p className="info">Observação: estas cobranças estão preparadas, mas NÃO saem.</p>}
          {estado && (
            <p className="ajuda">
              {estado.fase === 'intervalo' ? 'Intervalo entre contatos…' : estado.fase === 'abrindo' ? 'Relendo/abrindo a conversa…' : estado.fase === 'aguardando_envio' ? 'Conferindo e enviando…' : estado.fase === 'concluida' ? 'Verificação concluída.' : 'Parado.'}
              {estado.tetoDiario ? ` Limite de mensagens por dia (vale para tudo junto): ${estado.enviosHoje}/${estado.tetoDiario}.` : ''}
              {estado.mensagem ? ` ${estado.mensagem}` : ''}
            </p>
          )}
          {listas.cobranca.length === 0 ? (
            <p className="ajuda">Ninguém para cobrar agora. Quem passar {config.dias} dia(s) sem responder entra aqui sozinho.</p>
          ) : (
            <ul className="lista">
              {listas.cobranca.map((f) => (
                <li key={f.id}>
                  <b>{f.nome}</b> <small>cobrança {f.cobrancas.length + 1} de {MAX_COBRANCAS} · texto: {rotuloOrigem(f.cobrancaOrigem)}</small>
                  <div className="balao">{montarMensagem(f.cobrancaModelo ?? '', f.primeiroNome)}</div>
                  <div className="botoes">
                    <button type="button" className="pequeno" onClick={acao(() => motor.marcarResolvido(f.id, 'tirado da lista por você'))}>
                      Tirar desta lista
                    </button>
                    <button type="button" className="pequeno perigo" onClick={() => setBloqueando({ id: f.id, nome: f.nome })}>
                      Não enviar mais
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <p className="ajuda">Para enviar agora (dentro do horário comercial e do limite de mensagens por dia), use "Verificar respostas agora": ele lê, prepara e envia.</p>
        </div>
      )}

      {lista === 'precisa' && (
        <div className="cartao">
          <h3>Precisa de você ({listas.precisa.length})</h3>
          <p className="ajuda">Nada aqui sai sozinho. "Abrir e colar" só cola o texto na conversa: você confere e aperta Enter.</p>
          {listas.precisa.length === 0 ? (
            <p className="ajuda">Ninguém esperando por você.</p>
          ) : (
            <ul className="lista">
              {listas.precisa.map((f) => {
                const revisar = f.estado === 'revisar';
                const texto = rascunhos[f.id] ?? f.sugestao ?? '';
                return (
                  <li key={f.id}>
                    <b>{f.nome}</b>{' '}
                    {revisar ? <span className="aviso" style={{ padding: '1px 6px' }}>revisar</span> : f.classe && <small>{ROTULO_CLASSE[f.classe]}</small>}{f.origem === 'reativacao' && <small> · reativação</small>}
                    <div className="ajuda">{revisar ? f.motivo : f.resumo}</div>
                    {f.lembreteCriadoEm && f.lembreteDias != null && <div className="info">Lembrete criado para daqui a {f.lembreteDias} dia(s), às 9h.</div>}
                    {!revisar && (
                      <textarea
                        aria-label={`Resposta para ${f.nome}`}
                        value={texto}
                        placeholder="Escreva a resposta (a IA não sugeriu nada)"
                        rows={3}
                        style={{ width: '100%', marginTop: 4 }}
                        onChange={(e) => setRascunhos((r) => ({ ...r, [f.id]: e.target.value }))}
                      />
                    )}
                    <div className="botoes">
                      {!revisar && (
                        <button type="button" className="primario pequeno" disabled={texto.trim() === '' || bloqueadoPor != null} onClick={() => void abrirEColar(f, texto)}>
                          Abrir e colar
                        </button>
                      )}
                      {revisar && (
                        <button type="button" className="pequeno" disabled={bloqueadoPor != null} onClick={() => void abrirConversa(f)}>
                          Abrir conversa
                        </button>
                      )}
                      {revisar && f.origem !== 'reativacao' && (
                        <button type="button" className="pequeno" title="Só depois de conferir no WhatsApp" onClick={acao(() => motor.voltarAMonitorar(f.id))}>
                          Conferi: voltar a acompanhar
                        </button>
                      )}
                      <button type="button" className="pequeno" onClick={acao(() => motor.marcarResolvido(f.id))}>
                        Resolvido
                      </button>
                      <button type="button" className="pequeno perigo" onClick={() => setBloqueando({ id: f.id, nome: f.nome })}>
                        Não enviar mais
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {lista === 'saiu' && (
        <div className="cartao">
          <h3>Pediram para sair ({listas.saiu.length})</h3>
          <p className="ajuda">Estão em "Não enviar mais": nunca entram em campanha nem em cobrança.</p>
          <ul className="lista">
            {listas.saiu.map((f) => (
              <li key={f.id}>
                <b>{f.nome}</b> <small>{formatarDataBr(f.atualizadoEm.slice(0, 10))}</small>
                <div className="ajuda">{f.motivo ?? f.resumo}</div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {lista === 'resolvido' && (
        <div className="cartao">
          <h3>Resolvido ({listas.resolvido.length})</h3>
          <ul className="lista">
            {listas.resolvido.map((f) => (
              <li key={f.id}>
                <b>{f.nome}</b> <small>{formatarDataBr(f.atualizadoEm.slice(0, 10))}{f.cobrancas.length > 0 ? ` · ${f.cobrancas.length} cobrança(s)` : ''}</small>
                <div className="ajuda">{f.motivo ?? f.resumo ?? ''}</div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function executorAtivo(e: EstadoExecutor): boolean {
  return e.fase !== 'parada' && e.fase !== 'concluida';
}
