import { restaurarExtrasDoBackup } from '../shared/zap-extras';
import { aplicarFusoesPendentes } from '../shared/fusao-banco';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { abrirBanco, aoMarcarNaoEnviar, exportarTudo, importarTudo, listarCampanhas, listarContatos, listarEnvios, listarNaoEnviar, type Banco } from '../shared/banco';
import type { Campanha } from '../shared/campanha';
import type { ModoEtiqueta } from '../shared/campanha-etiqueta';
import type { ContatoVarrido } from '../shared/contatos';
import type { Backup, Envio, NaoEnviar } from '../shared/exportar';
import type { Fase } from '../shared/crm-tipos';
import type { EstadoConta } from '../shared/leads';
import { Acompanhar, resumoDoPainel, rotuloDaAbaAcompanhar, useAcompanhando } from './Acompanhar';
import { CalculadoraFrete } from './CalculadoraFrete';
import { Clientes } from './Clientes';
import { ContaCrm } from './ContaCrm';
import { IconeCadeado } from './icones';
import { AvisoVersao } from './AvisoVersao';
import { extensaoVazia } from '../shared/backup-automatico';
import { useBackupAutomatico } from './backup-automatico';
import { CartaoVazio } from './CartaoVazio';
import { useBackupExtraAposCarteira, useRecuperarBackupCrm } from './backup-crm';
import { baixarArquivoJson } from './downloads';
import { quandoCurto } from '../shared/backup-crm';
import { restaurarBackupDoCrm } from './restaurar-crm';
import { espelharPendencias } from '../shared/funil-sync';
import { espelharSugestoes, restaurarSugestoes } from '../shared/sugestoes-backup';
import type { BackupNoCrm } from '../shared/servico-backup';
import { Automaticos } from './Automaticos';
import { conectarAutomaticamente, dependenciasPadrao } from './conexao';
import { useCarteiraAoAbrir, useTravaDoPainelParaOWhatsapp } from './carteira';
import { useCrm } from './crm';
import { aoLerConversa } from './whatsapp';
import { guardarSugestaoDeRetorno, guardarTelefoneLido } from './memoria-crm';
import { ABA_INICIAL, ABAS, LINHAS_DE_ABAS, type Aba } from './abas';
import { Dados } from './Dados';
import { useEquipe } from './equipe';
import { Execucao } from './Execucao';
import { Followup } from './Followup';
import { Funil } from './Funil';
import { Hoje } from './Hoje';
import { Transportes } from './Transportes';
import { Lembretes } from './Lembretes';
import { PedirIa } from './PedirIa';
import { PreviaComCampanhaPorEtiqueta } from './CampanhaPorEtiqueta';
import { Reativacao } from './Reativacao';
import { ProvedorResultadosTexto } from './ResultadosTexto';
import { Varredura } from './Varredura';
import { versaoInstalada } from './versao-instalada';

export interface DadosLocais {
  contatos: ContatoVarrido[];
  campanhas: Campanha[];
  envios: Envio[];
  naoEnviar: NaoEnviar[];
}

export function App() {
  const [db, setDb] = useState<Banco | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aba, setAba] = useState<Aba>(ABA_INICIAL);
  const crm = useCrm();
  // "Ver todos" da aba Hoje: a aba Clientes abre já filtrada nessa fase (vale só para essa visita).
  const [faseClientes, setFaseClientes] = useState<Fase | null>(null);
  useEffect(() => {
    if (aba !== 'clientes') setFaseClientes(null);
  }, [aba]);
  // "Abrir o Funil" da aba Hoje: o Funil abre já na etapa do bloco (vale só para essa visita).
  const [etapaFunil, setEtapaFunil] = useState<Fase | null>(null);
  useEffect(() => {
    if (aba !== 'funil') setEtapaFunil(null);
  }, [aba]);
  const acompanhando = useAcompanhando(crm);
  const resumoAcomp = resumoDoPainel(acompanhando, crm.agora);
  const pedidoAtendido = useRef(0);
  const [dados, setDados] = useState<DadosLocais>({ contatos: [], campanhas: [], envios: [], naoEnviar: [] });
  const [campanhaAtiva, setCampanhaAtiva] = useState<string | null>(null);
  // 0.7.86: a aba Transportes pede uma campanha para a lista filtrada; a Prévia a recebe uma vez.
  const [listaExterna, setListaExterna] = useState<{ nonce: number; modo: ModoEtiqueta } | null>(null);
  useEffect(() => {
    if (aba !== 'previa') setListaExterna(null);
  }, [aba]);
  const [conta, setConta] = useState<EstadoConta | null>(null);
  // 0.7.69: cartão "Parece que este Vita Zap está vazio" (só depois da primeira leitura do banco, para não piscar).
  const [carregouDados, setCarregouDados] = useState(false);
  const [vazioDispensado, setVazioDispensado] = useState(false);
  const [destacarRestauracao, setDestacarRestauracao] = useState(false);
  // 0.7.77: extensão vazia + login + backup no CRM = restauração de 1 clique no cartão.
  const [backupDoCrm, setBackupDoCrm] = useState<BackupNoCrm | null>(null);
  const [restaurandoCrm, setRestaurandoCrm] = useState(false);
  const [avisoAutoRestauracao, setAvisoAutoRestauracao] = useState<string | null>(null);
  const [msgRestauracaoCrm, setMsgRestauracaoCrm] = useState<{ tipo: 'info' | 'aviso'; texto: string } | null>(null);

  useEffect(() => {
    let vivo = true;
    crm.repo.conta().then((c) => {
      if (vivo) setConta(c);
    }).catch(() => undefined);
    return crm.repo.aoMudar(() => {
      crm.repo.conta().then((c) => {
        if (vivo) setConta(c);
      }).catch(() => undefined);
    });
  }, [crm.repo]);

  // Abriu o painel: se o Chrome já deu acesso ao CRM e o atendente está logado no site, conecta sozinho (sem senha);
  // depois busca os lembretes do CRM (no máximo 1 por hora; sem login não consulta nada).
  const [conectado, setConectado] = useState(false);
  useEffect(() => {
    void conectarAutomaticamente(dependenciasPadrao(crm.repo))
      .then(() => crm.repo.sincronizarLembretes('painel'))
      .catch(() => undefined)
      .finally(() => setConectado(true));
  }, [crm.repo]);
  // 0.7.80: Carteira do CRM: ao abrir o painel, envia o que ficou pendente e puxa o que o admin mudou (no máximo 1 puxada a cada 10 min).
  // 0.7.82: toda leitura de conversa que já acontece (conferência, Triagem, follow-up...) devolve o telefone (guarda o de quem ainda não tem, origem "automatico") e o texto (sugestão de lembrete).
  useEffect(
    () =>
      aoLerConversa((c) => {
        if (c.telefone) void guardarTelefoneLido(crm.repo, c.nome, c.telefone).catch(() => undefined);
        // 0.7.82: pedido de retorno com prazo no texto do cliente vira SUGESTÃO de lembrete (a Triagem mostra; nada é criado sozinho).
        if (db) void guardarSugestaoDeRetorno(db, c.nome, c.mensagens).catch(() => undefined);
      }),
    [crm.repo, db],
  );
  // 0.7.83: contatos juntados no popover do WhatsApp deixam um aviso: aqui o histórico (envios, "não enviar mais", memória de conversa) acompanha.
  useEffect(() => {
    if (db) void aplicarFusoesPendentes(crm.repo, db).catch(() => undefined);
  }, [crm.repo, db]);
  useCarteiraAoAbrir(crm.repo, conectado);
  useTravaDoPainelParaOWhatsapp(crm.repo);

  // Botão "Clientes" / "Conectar ao CRM" da barra do WhatsApp: a página grava o pedido na configuração e o painel
  // abre nessa aba (só pedidos de até 15 s, para não pular de aba por um pedido antigo).
  const pedido = crm.dados?.config.pedidoPainel;
  useEffect(() => {
    if (!pedido || pedido.ts <= pedidoAtendido.current) return;
    pedidoAtendido.current = pedido.ts;
    if (Date.now() - pedido.ts < 15_000) setAba(pedido.aba);
  }, [pedido]);

  useEffect(() => {
    abrirBanco().then(setDb, (e: unknown) => setErro(`Não abri o banco local: ${String(e)}`));
  }, []);

  const recarregar = useCallback(async () => {
    if (!db) return;
    const [contatos, campanhas, envios, naoEnviar] = await Promise.all([
      listarContatos(db),
      listarCampanhas(db),
      listarEnvios(db),
      listarNaoEnviar(db),
    ]);
    setDados({ contatos, campanhas, envios, naoEnviar });
    setCarregouDados(true);
  }, [db]);

  // Backup automático: uma vez por dia, na primeira abertura do painel (falha nunca quebra o painel; a aba Dados mostra o erro).
  useBackupAutomatico(db, crm.repo);
  // Backup no CRM (0.7.77): quem envia é o service worker (11:45 e 17:45). Ao abrir o painel, UM pedido de recuperação (se o PC estava desligado na janela).
  useRecuperarBackupCrm(db != null);
  useBackupExtraAposCarteira(db != null); // 0.7.87: carona na ida da Carteira ao CRM (3 h, hash, teto de 4 por dia)
  useEffect(() => {
    if (aba !== 'dados') setDestacarRestauracao(false);
  }, [aba]);

  // Só pergunta ao CRM se há backup quando o cartão de "vazio" realmente aparece (e uma vez): extensão com dados não consulta nada.
  const cartaoVazioVisivel = carregouDados && aba !== 'dados' && !vazioDispensado && extensaoVazia(dados);
  const logadoNoCrm = conta?.usuario != null;
  useEffect(() => {
    if (!cartaoVazioVisivel || !logadoNoCrm) return;
    let vivo = true;
    crm.repo.backupCrmListar().then((r) => {
      if (vivo && r.ok) setBackupDoCrm(r.valor[0] ?? null);
    }).catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [cartaoVazioVisivel, logadoNoCrm, crm.repo]);

  /** Monta as dependências da restauração (o mesmo caminho do botão e da restauração automática). */
  function depsDaRestauracao(banco: Banco) {
    return {
      baixarParte: (p: { id: number; parte: number }) => crm.repo.backupCrmBaixarParte(p),
      gerarCopiaLocal: async () => {
        await espelharPendencias(banco, crm.repo).catch(() => undefined);
        await espelharSugestoes(banco, crm.repo).catch(() => undefined);
        return exportarTudo(banco, new Date(), versaoInstalada());
      },
      baixarArquivo: baixarArquivoJson,
      aplicar: async (b: Backup, modo: 'mesclar' | 'substituir') => {
        await importarTudo(banco, b, modo);
        await restaurarSugestoes(banco, crm.repo, b.sugestoes, modo);
        await restaurarExtrasDoBackup(crm.repo, b, modo).catch(() => undefined);
        await crm.recarregar();
        await recarregar();
      },
    };
  }

  async function restaurarCartaoDoCrm() {
    if (!db || !backupDoCrm) return;
    if (!window.confirm(`Restaurar o backup do CRM de ${quandoCurto(backupDoCrm.criadoEm)}? Os dados dele serão trazidos para este computador. Antes, uma cópia dos dados atuais (se houver) é guardada em Downloads, por segurança.`)) return;
    setRestaurandoCrm(true);
    setMsgRestauracaoCrm(null);
    try {
      const r = await restaurarBackupDoCrm(depsDaRestauracao(db), backupDoCrm.id, 'mesclar');
      if (r.ok) {
        setMsgRestauracaoCrm({ tipo: 'info', texto: `Restaurado: ${r.backup.campanhas.length} campanhas, ${r.backup.envios.length} envios e ${r.backup.naoEnviar.length} "não enviar mais".` });
        setVazioDispensado(true);
      } else setMsgRestauracaoCrm({ tipo: 'aviso', texto: r.erro });
    } finally {
      setRestaurandoCrm(false);
    }
  }

  // 0.7.87: extensão VAZIA + login + backup no CRM: restaura sozinha o mais recente (uma tentativa por abertura do painel). Só com tudo vazio (conferido de novo
  // dentro da restauração); com qualquer dado guardado nunca restaura sozinha. Sem cópia de proteção em arquivo: não há nada a proteger.
  const tentouAutoRestaurar = useRef(false);
  useEffect(() => {
    if (!db || !cartaoVazioVisivel || !backupDoCrm || tentouAutoRestaurar.current) return;
    tentouAutoRestaurar.current = true;
    const item = backupDoCrm;
    setRestaurandoCrm(true);
    void restaurarBackupDoCrm(depsDaRestauracao(db), item.id, 'mesclar', { soSeVazio: true })
      .then((r) => {
        if (r.ok) {
          setAvisoAutoRestauracao(`Restaurei seus dados do backup do CRM de ${quandoCurto(item.criadoEm)}.`);
          setVazioDispensado(true);
        } else if (!r.naoVazio) setMsgRestauracaoCrm({ tipo: 'aviso', texto: `Tentei restaurar sozinho o backup do CRM, mas não consegui: ${r.erro}` });
      })
      .catch(() => undefined)
      .finally(() => setRestaurandoCrm(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, cartaoVazioVisivel, backupDoCrm]);

  useEffect(() => {
    void recarregar();
  }, [recarregar]);

  // Equipe (0.7.60): ao abrir o painel, o "não enviar mais" e os envios daqui sobem ao CRM e o que outros marcaram vem para cá
  // (a união vale). Depois, cada "não enviar mais" marcado aqui sobe em ~1,5 s. Sem rede: o que existe aqui continua valendo.
  const equipe = useEquipe(db, crm);
  const logado = conta?.usuario != null;
  useEffect(() => {
    if (!equipe || !logado) return;
    let vivo = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    void equipe
      .sincronizar({ forcar: true })
      .then(async (r) => {
        if (vivo) void recarregar(); // confirmado/pendente mudam o rótulo de cada "não enviar mais"
        // Quem a equipe contatou há pouco (uma consulta em lote, cache de 5 min): a tela Hoje e a prévia já abrem certas.
        if (vivo && r.ok && db) await equipe.preparar((await listarContatos(db)).filter((c) => c.temConversa && !c.soNumero && !c.pareceGrupo).map((c) => ({ nome: c.nome, chave: c.chave })));
      })
      .catch(() => undefined);
    const parar = aoMarcarNaoEnviar(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        void equipe.sincronizar({ soOptOuts: true }).then((r) => {
          if (vivo) void recarregar();
        });
      }, 1500);
    });
    return () => {
      vivo = false;
      if (timer) clearTimeout(timer);
      parar();
    };
  }, [equipe, logado, recarregar, db]);

  // A aba 3 só lista campanhas comuns: as de cobrança do follow-up e as de reativação têm o painel próprio.
  const dadosDasCampanhas = useMemo(() => ({ ...dados, campanhas: dados.campanhas.filter((c) => c.tipo == null) }), [dados]);

  if (erro) return <div className="erro">{erro}</div>;
  if (!db) return <div className="carregando">Carregando…</div>;

  return (
    <div className="app">
      {conta && !conta.usuario && (
        <div className="painel-bloqueio-overlay" role="dialog" aria-modal="true">
          <div className="painel-bloqueio-card">
            <div className="painel-bloqueio-icone" aria-hidden="true"><IconeCadeado /></div>
            <h2 className="painel-bloqueio-titulo">Acesso Protegido</h2>
            <p className="painel-bloqueio-desc">
              Autentique-se com sua conta do CRM Sal Vita para desbloquear os recursos do Vita Zap.
            </p>
            <ContaCrm crm={crm} />
          </div>
        </div>
      )}
      <header className="topo">
        <div className="topo-marca">
          <span className="topo-logo" aria-hidden="true">VZ</span>
          <strong>Vita Zap</strong>
          <small className="topo-versao" title="Versão instalada da extensão">v{versaoInstalada()}</small>
        </div>
        <span className="selo">CRM · você aperta o Enter</span>
      </header>
      <CalculadoraFrete servico={crm.repo} />
      <AvisoVersao />
      {avisoAutoRestauracao && (
        <div className="cartao" role="status" aria-label="Dados restaurados do CRM" style={{ margin: '8px 12px' }}>
          <p className="info" data-testid="aviso-restauracao-automatica">{avisoAutoRestauracao}</p>
          <div className="botoes">
            <button type="button" onClick={() => setAvisoAutoRestauracao(null)}>Entendi</button>
          </div>
        </div>
      )}
      {cartaoVazioVisivel && (
        <CartaoVazio
          backupCrm={backupDoCrm ? { criadoEm: backupDoCrm.criadoEm, texto: `Restaurar o backup do CRM de ${quandoCurto(backupDoCrm.criadoEm)}` } : null}
          aoRestaurarCrm={() => void restaurarCartaoDoCrm()}
          restaurandoCrm={restaurandoCrm}
          mensagemCrm={msgRestauracaoCrm}
          aoRestaurar={() => {
            setDestacarRestauracao(true);
            setAba('dados');
          }}
          aoDispensar={() => setVazioDispensado(true)}
        />
      )}
      <nav className="abas" aria-label="Navegação do painel">
        {LINHAS_DE_ABAS.map((linha) => (
          <div key={linha.ids[0]} className={linha.classe}>
            {linha.ids.map((id) => {
              const a = ABAS.find((x) => x.id === id)!;
              const alerta = a.id === 'acompanhar' && (resumoAcomp?.vencidos ?? 0) > 0;
              return (
                <button
                  key={a.id}
                  type="button"
                  className={`${a.id === aba ? 'ativa' : ''}${alerta ? ' alerta' : ''}`.trim()}
                  title={alerta ? 'Há cliente em acompanhamento com lembrete vencido' : undefined}
                  onClick={() => setAba(a.id)}
                >
                  {a.id === 'acompanhar' ? rotuloDaAbaAcompanhar(resumoAcomp) : a.rotulo}
                </button>
              );
            })}
          </div>
        ))}
      </nav>
      <main>
        <ProvedorResultadosTexto db={db} versao={aba}>
        {/* Sempre montada: o resumo se atualiza sozinho e a troca de aba não perde nada. */}
        <div hidden={aba !== 'hoje'}>
          <Hoje db={db} ativa={aba === 'hoje'} logadoNoCrm={conta == null || conta.usuario != null} ir={setAba} crm={crm} verFase={(f) => { setFaseClientes(f); setAba('clientes'); }} abrirFunil={(f) => { setEtapaFunil(f); setAba('funil'); }} />
        </div>
        {aba === 'lembretes' && <Lembretes crm={crm} />}
        {aba === 'acompanhar' && <Acompanhar crm={crm} acompanhando={acompanhando} />}
        {aba === 'transportes' && <Transportes crm={crm} aoCampanha={(modo) => { setListaExterna({ nonce: Date.now(), modo }); setAba('previa'); }} />}
        {aba === 'clientes' && <Clientes crm={crm} faseInicial={faseClientes} db={db} equipe={equipe} aoMudar={recarregar} />}
        {aba === 'funil' && <Funil crm={crm} db={db} etapaInicial={etapaFunil} />}
        {aba === 'varredura' && <Varredura db={db} dados={dados} aoMudar={recarregar} aoContinuar={() => setAba('previa')} crm={crm} irParaHoje={() => setAba('hoje')} />}
        {aba === 'previa' && (
          <PreviaComCampanhaPorEtiqueta
            listaExterna={listaExterna}
            db={db}
            dados={dados}
            crm={crm}
            aoIrParaVarredura={() => setAba('varredura')}
            aoMudar={recarregar}
            aoAprovar={async (id) => {
              await recarregar();
              setCampanhaAtiva(id);
              setAba('execucao');
            }}
          />
        )}
        {/* Sempre montada: trocar de aba não pode interromper uma campanha em andamento. */}
        <div hidden={aba !== 'execucao'}>
          <Execucao db={db} dados={dadosDasCampanhas} crm={crm} campanhaId={campanhaAtiva} aoEscolher={setCampanhaAtiva} aoMudar={recarregar} />
        </div>
        {/* Também sempre montada: a cobrança automática do follow-up continua com a aba fechada. */}
        <div hidden={aba !== 'followup'}>
          <Followup db={db} crm={crm} ativa={aba === 'followup'} aoAbrirAutomaticos={() => setAba('automaticos')} />
        </div>
        {/* Também sempre montada: a reativação automática continua com a aba fechada. */}
        <div hidden={aba !== 'reativacao'}>
          <Reativacao db={db} crm={crm} dados={dados} ativa={aba === 'reativacao'} aoAbrirAutomaticos={() => setAba('automaticos')} />
        </div>
        <div hidden={aba !== 'automaticos'}>
          <Automaticos db={db} crm={crm} ativa={aba === 'automaticos'} ir={setAba} />
        </div>
        {/* Também montada sempre: a leitura das conversas continua com a aba fechada. */}
        <div hidden={aba !== 'pedir'}>
          <PedirIa
            db={db}
            crm={crm}
            dados={dados}
            ativa={aba === 'pedir'}
            aoAprovar={async (id) => {
              await recarregar();
              setCampanhaAtiva(id);
              setAba('execucao');
            }}
          />
        </div>
        {aba === 'dados' && <Dados db={db} dados={dados} aoMudar={recarregar} crm={crm} destacarRestauracao={destacarRestauracao} />}
        </ProvedorResultadosTexto>
      </main>
    </div>
  );
}
