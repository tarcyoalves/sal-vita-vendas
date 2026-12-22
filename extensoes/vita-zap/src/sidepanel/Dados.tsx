import { PalavrasTransporte } from './PalavrasTransporte';
import { ComoFunciona } from './ComoFunciona';
import { restaurarExtrasDoBackup } from '../shared/zap-extras';
import { useEffect, useRef, useState } from 'react';
import { exportarTudo, importarTudo, lerConfig, lerEstadoBackupAuto, lerEstadoBackupCrm, listarNaoEnviarTodos, salvarConfig, salvarEstadoBackupAuto, salvarNaoEnviar, type Banco } from '../shared/banco';
import { avaliarBackup, ESTADO_BACKUP_PADRAO, MSG_BACKUP_VAZIO, type EstadoBackupAuto, type FrequenciaArquivo } from '../shared/backup-automatico';
import { avaliarBackupCrm, ESTADO_BACKUP_CRM_PADRAO, formatarTamanho, MSG_BACKUP_CRM_SEM_LOGIN, MSG_BACKUP_CRM_VAZIO, quandoCurto, type EstadoBackupCrm } from '../shared/backup-crm';
import type { BackupNoCrm } from '../shared/servico-backup';
import { aoMudarBackup, rodarBackup } from './backup-automatico';
import { aoMudarBackupCrm, pedirBackupCrm } from './backup-crm';
import { baixarArquivoJson } from './downloads';
import { restaurarBackupDoCrm } from './restaurar-crm';
import { dataLimite, editarNaoEnviar, ehPausa, passaNoFiltroPrazo, rotuloDoPrazo, TEXTO_PAUSA_SO_AQUI, type EscolhaBloqueio, type FiltroPrazo } from '../shared/bloqueio';
import { hojeNoFuso } from '../shared/datas';
import type { NaoEnviar } from '../shared/exportar';
import { EscolherBloqueio } from './EscolherBloqueio';
import { INTERVALO_MIN_SEG, TETO_DIARIO_MAXIMO } from '../shared/constantes';
import { csvDasCampanhas, lerBackup, type Backup } from '../shared/exportar';
import { espelharPendencias } from '../shared/funil-sync';
import { espelharSugestoes, restaurarSugestoes } from '../shared/sugestoes-backup';
import { Sugestoes } from './Sugestoes';
import { SugestaoRespostaIa } from './SugestaoRespostaIa';
import { CONFIG_PADRAO, type ConfigPolitica } from '../shared/politica';
import type { DadosLocais } from './App';
import { ContaCrm } from './ContaCrm';
import { CrmBackup } from './CrmBackup';
import { CarteiraCrm } from './CarteiraCrm';
import { RecuperarEtiquetas } from './RecuperarEtiquetas';
import type { CrmPainel } from './crm';
import { useEquipe } from './equipe';
import { ROTULO_ORIGEM_OPT_OUT } from '../shared/equipe';
import { versaoInstalada } from './versao-instalada';
import { SeloOptOut } from './SeloOptOut';
import { Verificacao } from './Verificacao';

interface Props {
  db: Banco;
  dados: DadosLocais;
  aoMudar: () => Promise<void>;
  crm: CrmPainel;
  /** 0.7.69: veio do cartão "Parece que este Vita Zap está vazio": leva o olho até a restauração do backup. */
  destacarRestauracao?: boolean;
}

interface Arquivo {
  url: string;
  nome: string;
}

/** Índice do topo da aba Dados (0.7.97): [id da parte, rótulo]. */
const INDICE: ReadonlyArray<[string, string]> = [
  ['dados-conta', 'Conta do CRM'],
  ['dados-backup', 'Backup'],
  ['dados-carteira', 'Carteira'],
  ['dados-verificacao', 'Verificação'],
  ['dados-sugestoes', 'Sugestões'],
  ['dados-politica', 'Política'],
  ['dados-nao-enviar', 'Não enviar mais'],
  ['restaurar-backup', 'Restaurar arquivo'],
];

function prepararArquivo(conteudo: string, tipo: string, nome: string): Arquivo {
  return { url: URL.createObjectURL(new Blob([conteudo], { type: tipo })), nome };
}

function carimbo(): string {
  return new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
}

function resumoDaImportacao(b: Backup): string {
  return (
    `${b.campanhas.length} campanhas, ${b.envios.length} envios, ${b.naoEnviar.length} "não enviar"` +
    (b.versao === 2 ? `, ${b.followups?.length ?? 0} follow-ups, ${b.reativacoes?.length ?? 0} reativações, ${b.julgamentos?.length ?? 0} julgamentos, ${b.acoesIa?.length ?? 0} ações da IA, ${b.resultadosTexto?.length ?? 0} resultados por texto.` : '. Este backup é do formato antigo: follow-up, reativação e placar não estavam nele.')
  );
}

export function Dados({ db, dados, aoMudar, crm, destacarRestauracao }: Props) {
  const [cfg, setCfg] = useState<ConfigPolitica>(CONFIG_PADRAO);
  const [msgCfg, setMsgCfg] = useState<string | null>(null);
  const [arquivo, setArquivo] = useState<Arquivo | null>(null);
  const [modoImport, setModoImport] = useState<'mesclar' | 'substituir'>('mesclar');
  const [msgImport, setMsgImport] = useState<string | null>(null);
  const [msgNaoEnviar, setMsgNaoEnviar] = useState<string | null>(null);
  const equipe = useEquipe(db, crm);
  const restauracaoRef = useRef<HTMLDivElement | null>(null);

  // Backup automático diário (0.7.69): estado deste computador + botão "Fazer backup agora".
  const [backupAuto, setBackupAuto] = useState<EstadoBackupAuto>(ESTADO_BACKUP_PADRAO);
  const [msgBackup, setMsgBackup] = useState<{ tipo: 'info' | 'aviso'; texto: string } | null>(null);
  const [fazendoBackup, setFazendoBackup] = useState(false);
  useEffect(() => {
    let vivo = true;
    const ler = () => void lerEstadoBackupAuto(db).then((e) => vivo && setBackupAuto(e), () => undefined);
    ler();
    const sair = aoMudarBackup(ler);
    return () => {
      vivo = false;
      sair();
    };
  }, [db]);

  useEffect(() => {
    if (!destacarRestauracao) document.getElementById('dados-conta')?.scrollIntoView?.({ block: 'start' });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (destacarRestauracao) restauracaoRef.current?.scrollIntoView?.({ block: 'start' });
  }, [destacarRestauracao]);

  async function mudarBackupAuto(mudanca: { ligado?: boolean; frequencia?: FrequenciaArquivo }) {
    const novo = { ...backupAuto, ...mudanca, ...(mudanca.ligado !== undefined ? { escolhido: true } : {}) };
    setBackupAuto(novo);
    await salvarEstadoBackupAuto(db, novo);
  }

  async function fazerBackupAgora() {
    setMsgBackup(null);
    setFazendoBackup(true);
    try {
      const r = await rodarBackup(db, true, new Date(), crm.repo);
      if (r.status === 'feito') setMsgBackup({ tipo: 'info', texto: `Backup feito: na pasta Downloads, em ${r.arquivo}.` });
      else if (r.status === 'erro') setMsgBackup({ tipo: 'aviso', texto: `Não consegui fazer o backup: ${r.erro}. Tente "Exportar backup (JSON)", mais abaixo.` });
      else if (r.status === 'pulado' && r.motivo === 'vazio') setMsgBackup({ tipo: 'aviso', texto: MSG_BACKUP_VAZIO });
    } finally {
      setFazendoBackup(false);
    }
  }
  const avaliacao = avaliarBackup(backupAuto, new Date());

  // Backup no CRM (0.7.77): quem faz é o service worker (alarmes 11:45 e 17:45); aqui só se mostra o estado e se pede "agora"/restaurar.
  const [backupCrm, setBackupCrm] = useState<EstadoBackupCrm>(ESTADO_BACKUP_CRM_PADRAO);
  const [msgCrm, setMsgCrm] = useState<{ tipo: 'info' | 'aviso'; texto: string } | null>(null);
  const [enviandoCrm, setEnviandoCrm] = useState(false);
  const [listaCrm, setListaCrm] = useState<BackupNoCrm[] | null>(null);
  const [carregandoLista, setCarregandoLista] = useState(false);
  const [restaurandoId, setRestaurandoId] = useState<number | null>(null);
  useEffect(() => {
    let vivo = true;
    const ler = () => void lerEstadoBackupCrm(db).then((e) => vivo && setBackupCrm(e), () => undefined);
    ler();
    const sair = aoMudarBackupCrm(ler);
    return () => {
      vivo = false;
      sair();
    };
  }, [db]);
  const avaliacaoCrm = avaliarBackupCrm(backupCrm, new Date());

  async function fazerBackupCrmAgora() {
    setMsgCrm(null);
    setEnviandoCrm(true);
    try {
      const r = await pedirBackupCrm('fazer');
      if (!r) setMsgCrm({ tipo: 'aviso', texto: 'O Vita Zap em segundo plano não respondeu. Recarregue a extensão em chrome://extensions e tente de novo.' });
      else if (!r.ok) setMsgCrm({ tipo: 'aviso', texto: `Não consegui enviar o backup: ${r.erro}` });
      else if (r.resultado.status === 'feito') {
        setMsgCrm({ tipo: 'info', texto: r.resultado.duplicado ? 'O CRM já tinha uma cópia idêntica a esta; a data dela foi renovada.' : `Backup enviado ao CRM (${formatarTamanho(r.resultado.tamanhoBytes)}).` });
        setListaCrm(null);
      } else if (r.resultado.status === 'pulado') setMsgCrm({ tipo: 'aviso', texto: r.resultado.motivo === 'vazio' ? MSG_BACKUP_CRM_VAZIO : r.resultado.motivo === 'sem-login' ? MSG_BACKUP_CRM_SEM_LOGIN : 'Nada foi enviado agora.' });
      else setMsgCrm({ tipo: 'aviso', texto: `Não consegui enviar o backup: ${r.resultado.erro}${r.resultado.novaTentativaEm ? ' Vou tentar de novo daqui a 10 minutos.' : ''}` });
    } finally {
      setEnviandoCrm(false);
    }
  }

  async function verBackupsDoCrm() {
    setMsgCrm(null);
    setCarregandoLista(true);
    try {
      const r = await crm.repo.backupCrmListar();
      if (r.ok) setListaCrm(r.valor);
      else setMsgCrm({ tipo: 'aviso', texto: `Não consegui listar os backups do CRM: ${r.erro.mensagem}` });
    } catch (e) {
      setMsgCrm({ tipo: 'aviso', texto: `Não consegui listar os backups do CRM: ${e instanceof Error ? e.message : String(e)}` });
    } finally {
      setCarregandoLista(false);
    }
  }

  async function restaurarDoCrm(item: BackupNoCrm) {
    const aviso = modoImport === 'substituir'
      ? 'Os dados atuais serão SUBSTITUÍDOS pelos do backup (a lista "não enviar mais" nunca é apagada).'
      : 'Os dados do backup serão MESCLADOS com os atuais (nada que já existe é sobrescrito por um backup mais velho).';
    if (!window.confirm(`Restaurar o backup do CRM de ${quandoCurto(item.criadoEm)}? ${aviso} Antes, uma cópia dos seus dados de agora será baixada para a pasta Downloads, por segurança.`)) return;
    setMsgCrm(null);
    setRestaurandoId(item.id);
    try {
      const r = await restaurarBackupDoCrm(
        {
          baixarParte: (p) => crm.repo.backupCrmBaixarParte(p),
          gerarCopiaLocal: async () => {
            await espelharPendencias(db, crm.repo).catch(() => undefined);
            await espelharSugestoes(db, crm.repo).catch(() => undefined);
            return exportarTudo(db, new Date(), versaoInstalada());
          },
          baixarArquivo: baixarArquivoJson,
          aplicar: aplicarBackup,
        },
        item.id,
        modoImport,
      );
      if (r.ok) setMsgCrm({ tipo: 'info', texto: `Restaurado do CRM (backup de ${quandoCurto(item.criadoEm)}): ${resumoDaImportacao(r.backup)}${r.copiaLocal ? ` Seus dados de antes ficaram em Downloads, em ${r.copiaLocal}.` : ''}` });
      else setMsgCrm({ tipo: 'aviso', texto: r.erro });
    } finally {
      setRestaurandoId(null);
    }
  }

  useEffect(() => {
    void lerConfig(db).then(setCfg);
  }, [db]);

  useEffect(() => () => {
    if (arquivo) URL.revokeObjectURL(arquivo.url);
  }, [arquivo]);

  async function gravarConfig() {
    const salvo = await salvarConfig(db, cfg);
    setCfg(salvo);
    setMsgCfg(
      salvo.tetoDiario !== cfg.tetoDiario || salvo.intervaloMinSeg !== cfg.intervaloMinSeg || salvo.intervaloMaxSeg !== cfg.intervaloMaxSeg
        ? 'Salvo, ajustado aos limites de segurança.'
        : 'Salvo.',
    );
  }

  const [naoEnviarTodos, setNaoEnviarTodos] = useState<NaoEnviar[]>([]);
  const [filtroPrazo, setFiltroPrazo] = useState<FiltroPrazo>('todos');
  const [editando, setEditando] = useState<NaoEnviar | null>(null);
  useEffect(() => {
    let vivo = true;
    void listarNaoEnviarTodos(db).then((l) => {
      if (vivo) setNaoEnviarTodos(l);
    });
    return () => {
      vivo = false;
    };
  }, [db, dados]);

  function escolhaInicial(n: NaoEnviar): EscolhaBloqueio {
    if (!n.ate) return { prazo: { tipo: 'definitivo' }, obs: n.obs };
    if (n.prazoDias === 30 || n.prazoDias === 60 || n.prazoDias === 90) return { prazo: { tipo: 'dias', dias: n.prazoDias }, obs: n.obs };
    return { prazo: { tipo: 'data', data: hojeNoFuso(new Date(n.ate)) }, obs: n.obs };
  }

  /** Editar prazo/observação. Definitivo → prazo AFROUXA o bloqueio: confirmação explícita (e, se o CRM já tem o bloqueio, ele sai de lá também). */
  async function salvarEdicao(n: NaoEnviar, escolha: EscolhaBloqueio) {
    const { novo, afrouxa } = editarNaoEnviar(n, escolha, new Date());
    if (afrouxa) {
      if (!window.confirm(`"${n.nome}" hoje está BLOQUEADO PARA SEMPRE. Trocar por uma pausa com prazo AFROUXA o bloqueio: depois da data o contato volta a receber mensagens.${n.crm === true ? ' Como o CRM já tem este bloqueio, ele também sai do CRM (a equipe deixa de ter o bloqueio definitivo).' : ''} Confirma?`)) return;
      if (n.crm === true) {
        if (!equipe) {
          setMsgNaoEnviar('Este bloqueio já está no CRM: conecte-se ao CRM para trocá-lo por uma pausa. Nada foi alterado.');
          return;
        }
        const r = await equipe.desmarcar(n.chave);
        if (!r.ok) {
          setMsgNaoEnviar(r.mensagem);
          return;
        }
      }
    }
    await salvarNaoEnviar(db, novo);
    setEditando(null);
    setMsgNaoEnviar(afrouxa ? `${n.nome}: agora é uma pausa até ${dataLimite(novo)} (só neste computador).` : `${n.nome}: prazo e observação salvos.`);
    await aoMudar();
  }

  async function exportarJson() {
    // 0.7.72: as pendências do funil (o que ainda não subiu ao CRM) entram no backup como estão agora.
    await espelharPendencias(db, crm.repo).catch(() => undefined);
    await espelharSugestoes(db, crm.repo).catch(() => undefined);
    const b = await exportarTudo(db, new Date(), versaoInstalada());
    setArquivo(prepararArquivo(JSON.stringify(b, null, 2), 'application/json', `vita-zap-backup-${carimbo()}.json`));
  }

  function exportarCsv() {
    setArquivo(prepararArquivo(csvDasCampanhas(dados.campanhas, dados.envios), 'text/csv;charset=utf-8', `vita-zap-campanhas-${carimbo()}.csv`));
  }

  /** importarTudo + sugestões + recarregar a tela: o mesmo caminho do arquivo e do backup do CRM. */
  async function aplicarBackup(b: Backup, modo: 'mesclar' | 'substituir') {
    await importarTudo(db, b, modo);
    await restaurarSugestoes(db, crm.repo, b.sugestoes, modo);
    await restaurarExtrasDoBackup(crm.repo, b, modo).catch(() => undefined);
    await crm.recarregar();
    setCfg(await lerConfig(db));
    await aoMudar();
  }

  async function importar(arquivoSelecionado: File | undefined) {
    setMsgImport(null);
    if (!arquivoSelecionado) return;
    const r = lerBackup(await arquivoSelecionado.text());
    if (!r.ok) {
      setMsgImport(r.erro);
      return;
    }
    if (modoImport === 'substituir' && !window.confirm('Substituir os dados locais por este backup? A lista "não enviar mais" nunca é apagada: ela sempre é mesclada.')) return;
    await aplicarBackup(r.backup, modoImport);
    setMsgImport(`Importado (formato ${r.backup.versao}): ${resumoDaImportacao(r.backup)}`);
  }

  return (
    <section>
      <div id="dados-conta">
        <ContaCrm crm={crm} />
      </div>
      <nav className="indice-dados" aria-label="Ir para uma parte da aba Dados">
        {INDICE.map(([id, rotulo]) => (
          <button key={id} type="button" className="pequeno" data-indice={id} onClick={() => document.getElementById(id)?.scrollIntoView?.({ block: 'start', behavior: 'smooth' })}>
            {rotulo}
          </button>
        ))}
      </nav>
      <div className="cartao">
        <h3>Barra superior do WhatsApp</h3>
        <label className="check">
          <input
            type="checkbox"
            checked={crm.dados?.config.barraSuperior !== false}
            disabled={!crm.dados}
            onChange={(e) => {
              const cfg = crm.dados?.config;
              if (cfg) void crm.fazer((r) => r.salvarConfig({ ...cfg, barraSuperior: e.target.checked }));
            }}
          />
          Mostrar barra superior
        </label>
        <ComoFunciona>
          <p className="ajuda">Ligada (padrão): as abas, os lembretes e o login ficam numa barra no topo do WhatsApp Web. Desligada: volta ao layout antigo, com as abas acima da lista de conversas.</p>
        </ComoFunciona>
      </div>
      <div className="cartao" id="dados-backup" aria-label="Backup no CRM">
        <h3>Backup no CRM</h3>
        <p className="ajuda">
          <b>O backup é automático e fica no CRM: você não precisa salvar nada no computador.</b>
        </p>
        <ComoFunciona>
          <p className="ajuda">
            Com o login no CRM, o Vita Zap envia sozinho uma cópia compactada dos seus dados ao CRM <b>às 11:45 e às 17:45</b> (horário de Fortaleza) e também <b>depois de sincronizar</b> com o CRM, quando os dados mudaram e já faz mais de 3 horas do último backup. São <b>no máximo 4 por dia</b>. Também sai uma cópia logo depois de atualizar a extensão. Funciona com o painel fechado, desde que o Chrome esteja aberto. Ficam guardadas as 4 últimas cópias. Se a extensão abrir vazia e o CRM tiver um backup seu, ele é restaurado sozinho.
          </p>
        </ComoFunciona>
        <p className="ajuda">
          Nunca clique em <b>Remover a extensão</b>: isso apaga os dados deste computador (o backup no CRM continua lá).
        </p>
        <p className={avaliacaoCrm.nivel === 'aviso' ? 'aviso' : 'info'} role="status" data-testid="situacao-backup-crm">
          {avaliacaoCrm.texto}
        </p>
        {avaliacaoCrm.pendente && <p className="aviso" role="alert" data-testid="backup-crm-pendente">{avaliacaoCrm.pendente}</p>}
        {avaliacaoCrm.erro && <p className="aviso" role="alert">{avaliacaoCrm.erro}</p>}
        <div className="botoes">
          <button type="button" disabled={enviandoCrm} onClick={() => void fazerBackupCrmAgora()}>
            {enviandoCrm ? 'Enviando ao CRM…' : 'Fazer backup no CRM agora'}
          </button>
          <button type="button" disabled={carregandoLista} onClick={() => void verBackupsDoCrm()}>
            {carregandoLista ? 'Buscando…' : 'Ver meus backups no CRM'}
          </button>
        </div>
        {msgCrm && <p className={msgCrm.tipo === 'aviso' ? 'aviso' : 'info'} role="status" data-testid="msg-backup-crm">{msgCrm.texto}</p>}
        {listaCrm && (
          <>
            {listaCrm.length === 0 ? (
              <p className="ajuda">O CRM ainda não tem nenhum backup seu.</p>
            ) : (
              <>
                <label>
                  Ao restaurar
                  <select aria-label="Modo da restauração do CRM" value={modoImport} onChange={(e) => setModoImport(e.target.value === 'substituir' ? 'substituir' : 'mesclar')}>
                    <option value="mesclar">mesclar com o que já existe</option>
                    <option value="substituir">substituir tudo</option>
                  </select>
                </label>
                <ul className="lista" aria-label="Backups no CRM">
                  {listaCrm.map((b) => (
                    <li key={b.id}>
                      <div className="lista-topo">
                        <span>
                          <b>{quandoCurto(b.criadoEm)}</b> <small>— {formatarTamanho(b.tamanhoBytes)} · {b.origem === 'manual' ? 'feito pelo botão' : 'automático'}{b.versaoExtensao ? ` · versão ${b.versaoExtensao}` : ''}</small>
                        </span>
                        <button type="button" className="pequeno" disabled={restaurandoId !== null} onClick={() => void restaurarDoCrm(b)}>
                          {restaurandoId === b.id ? 'Restaurando…' : 'Restaurar este'}
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
        <ComoFunciona titulo="O que vai no backup">
          <p className="ajuda">O backup leva campanhas, envios, contatos varridos, follow-up, reativação, funil, sugestões, transportadoras e "não enviar mais". Os contatos, etiquetas, notas, lembretes e respostas rápidas feitos na extensão vão junto só para recuperação (cartão "Recuperar etiquetas"): restaurar não substitui essas anotações. Não leva os arquivos anexados nas campanhas (só o nome deles: anexe de novo depois de restaurar) nem senha. Ao restaurar a mão, uma cópia dos dados de agora é guardada antes em Downloads.</p>
        </ComoFunciona>
      </div>
      <div id="dados-carteira">
        <CarteiraCrm crm={crm} />
      </div>
      <div id="dados-verificacao">
        <Verificacao crm={crm} db={db} />
      </div>
      <RecuperarEtiquetas crm={crm} />
      <div className="cartao" aria-label="Backup em arquivo">
        <h3>Cópia em arquivo no computador (opcional)</h3>
        <p className="ajuda" role="note" data-testid="explica-arquivo-opcional">
          Não é preciso: o backup automático já fica no CRM. Se quiser uma cópia a mais, ligue a opção abaixo. O botão <b>Baixar backup agora</b> continua aqui, para quando você quiser guardar um arquivo na hora.
        </p>
        <p className={avaliacao.nivel === 'aviso' ? 'aviso' : 'info'} role="status" data-testid="situacao-backup">
          {avaliacao.texto}
        </p>
        {avaliacao.erro && <p className="aviso" role="alert">{avaliacao.erro}</p>}
        <label className="check">
          <input type="checkbox" checked={backupAuto.ligado} onChange={(e) => void mudarBackupAuto({ ligado: e.target.checked })} />
          Também guardar uma cópia em arquivo no computador
        </label>
        {backupAuto.ligado && (
          <label>
            Quando fazer
            <select aria-label="Frequência do backup em arquivo" value={backupAuto.frequencia} onChange={(e) => void mudarBackupAuto({ frequencia: e.target.value === 'diaria' ? 'diaria' : 'semanal' })}>
              <option value="semanal">toda sexta-feira (padrão)</option>
              <option value="diaria">todo dia</option>
            </select>
          </label>
        )}
        <div className="botoes">
          <button type="button" disabled={fazendoBackup} onClick={() => void fazerBackupAgora()}>
            {fazendoBackup ? 'Fazendo o backup…' : 'Baixar backup agora'}
          </button>
        </div>
        {msgBackup && <p className={msgBackup.tipo === 'aviso' ? 'aviso' : 'info'} role="status">{msgBackup.texto}</p>}
        <ComoFunciona titulo="Onde o arquivo fica">
        <p className="ajuda">
          O arquivo vai para a pasta <b>Downloads</b>, dentro de <b>VitaZap-backups</b>. {backupAuto.frequencia === 'diaria' ? 'No modo "todo dia" são 7 arquivos, com o dia da semana no nome: o de hoje substitui o de 7 dias atrás.' : 'No modo semanal é um arquivo só (vita-zap-backup-semanal.json): o de cada sexta-feira substitui o da anterior.'} Ele leva o mesmo conteúdo do backup do CRM. Para restaurar, use "Importar backup" mais abaixo.
        </p>
        </ComoFunciona>
      </div>
      <CrmBackup crm={crm} />
      <div id="dados-sugestoes">
        <Sugestoes db={db} crm={crm} />
      </div>
      <SugestaoRespostaIa db={db} crm={crm} />
      <PalavrasTransporte crm={crm} />

      <div className="cartao" id="dados-politica">
        <h3>Política</h3>
        <label>
          Teto diário de mensagens (máximo {TETO_DIARIO_MAXIMO})
          <input
            type="number"
            min={1}
            max={TETO_DIARIO_MAXIMO}
            value={cfg.tetoDiario}
            onChange={(e) => setCfg({ ...cfg, tetoDiario: Number(e.target.value) })}
          />
        </label>
        <div className="linha2">
          <label>
            Intervalo mínimo (s, ≥ {INTERVALO_MIN_SEG})
            <input type="number" min={INTERVALO_MIN_SEG} value={cfg.intervaloMinSeg} onChange={(e) => setCfg({ ...cfg, intervaloMinSeg: Number(e.target.value) })} />
          </label>
          <label>
            Intervalo máximo (s)
            <input type="number" value={cfg.intervaloMaxSeg} onChange={(e) => setCfg({ ...cfg, intervaloMaxSeg: Number(e.target.value) })} />
          </label>
        </div>
        <label className="check">
          <input
            type="checkbox"
            checked={cfg.numeroComMaisDe30Dias}
            onChange={(e) => setCfg({ ...cfg, numeroComMaisDe30Dias: e.target.checked })}
          />
          Este número de WhatsApp tem mais de 30 dias de uso (número novo não roda campanha)
        </label>
        <p className="ajuda">Horário fixo: seg–sex 8h–18h, sáb 8h–12h (Fortaleza). Freio: 3 problemas seguidos pausam.</p>
        <button type="button" onClick={() => void gravarConfig()}>
          Salvar política
        </button>
        {msgCfg && <p className="info">{msgCfg}</p>}
      </div>

      <div className="cartao" id="dados-nao-enviar">
        <h3>Não enviar mais ({naoEnviarTodos.length})</h3>
        <p className="ajuda">Vale neste computador na hora; para a equipe, depois que o CRM confirmar.</p>
        <ComoFunciona>
          <p className="ajuda">Vale NESTE computador na hora. Só vale para a equipe e para os outros computadores depois que o CRM confirmar cada contato (o CRM guarda a lista; aqui fica uma cópia). Tirar daqui tira também do CRM. {TEXTO_PAUSA_SO_AQUI}</p>
        </ComoFunciona>
        <label>
          Mostrar
          <select aria-label="Filtro de prazo" value={filtroPrazo} onChange={(e) => setFiltroPrazo(e.target.value as FiltroPrazo)}>
            <option value="todos">todos</option>
            <option value="definitivos">definitivos</option>
            <option value="com_prazo">com prazo (valendo)</option>
            <option value="vencidos">vencidos</option>
          </select>
        </label>
        {msgNaoEnviar && <p className="info" role="status">{msgNaoEnviar}</p>}
        {editando && (
          <EscolherBloqueio
            titulo={`Prazo e observação: ${editando.nome}`}
            alvo={editando.ate ? 'Pausa com prazo.' : 'Bloqueio definitivo: trocar por um prazo AFROUXA o bloqueio e pede confirmação.'}
            inicial={escolhaInicial(editando)}
            rotuloConfirmar="Salvar"
            aoConfirmar={(e) => void salvarEdicao(editando, e)}
            aoCancelar={() => setEditando(null)}
          />
        )}
        <ul className="lista">
          {naoEnviarTodos.filter((n) => passaNoFiltroPrazo(n, filtroPrazo, new Date())).map((n) => (
            <li key={n.chave}>
              <div className="lista-topo">
                <span>
                  <b>{n.nome}</b> <small>— {n.motivo}, {new Date(n.desde).toLocaleDateString('pt-BR')}{n.origem ? ` · ${ROTULO_ORIGEM_OPT_OUT[n.origem]}` : ''}</small>
                  <br />
                  <small data-coluna="prazo">Prazo: {rotuloDoPrazo(n, new Date())}</small>
                  {n.obs && <small data-coluna="obs"> · Obs.: {n.obs}</small>}
                  {n.por && <small> · marcado por {n.por}</small>}
                  <br />
                  <small>{ehPausa(n) ? <span className="aviso">Pausa só neste computador (não vai para a equipe)</span> : <SeloOptOut n={n} equipe={equipe} aoMudar={aoMudar} />}</small>
                </span>
                <button type="button" className="pequeno" onClick={() => setEditando(n)}>
                  Editar prazo
                </button>
                <button
                  type="button"
                  className="pequeno"
                  onClick={async () => {
                    if (!window.confirm(`Tirar "${n.nome}" da lista "não enviar mais"?`)) return;
                    const r = equipe ? await equipe.desmarcar(n.chave) : { ok: true as const, mensagem: '' };
                    setMsgNaoEnviar(r.mensagem === '' ? null : r.mensagem);
                    await aoMudar();
                  }}
                >
                  Tirar
                </button>
              </div>
            </li>
          ))}
        </ul>
      </div>

      <div className="cartao" id="restaurar-backup" ref={restauracaoRef} style={destacarRestauracao ? { outline: '2px solid var(--aviso)', outlineOffset: 2 } : undefined}>
        <h3>Backup e relatório</h3>
        {destacarRestauracao && <p className="aviso" role="status">Para restaurar: escolha o arquivo em "Importar backup (JSON)", logo abaixo. Procure em Downloads, na pasta VitaZap-backups.</p>}
        <p className="ajuda">O backup é automático no CRM. Os arquivos daqui são opcionais.</p>
        <ComoFunciona titulo="O que cada arquivo leva">
          <p className="ajuda">
            <b>Exportar backup (JSON)</b> leva campanhas, envios, contatos varridos, "não enviar mais", política, follow-up, reativação, placar e histórico da IA, resultados por texto e pedidos salvos. Os contatos, notas, etiquetas, lembretes e respostas rápidas do CRM local têm arquivo à parte (cartão "CRM: backup"). Nenhum dos arquivos leva senha, token nem login. Importar mescla: nada que já existe é sobrescrito por um backup mais velho e ninguém sai da lista "não enviar mais".
          </p>
        </ComoFunciona>
        <p className="ajuda" data-testid="versao-instalada">Versão instalada da extensão: {versaoInstalada()}</p>
        <div className="botoes">
          <button type="button" onClick={() => void exportarJson()}>
            Exportar backup (JSON)
          </button>
          <button type="button" onClick={exportarCsv}>
            Exportar campanhas (CSV)
          </button>
        </div>
        {arquivo && (
          <p>
            <a href={arquivo.url} download={arquivo.nome}>
              Baixar {arquivo.nome}
            </a>
          </p>
        )}
        <label>
          Ao importar
          <select value={modoImport} onChange={(e) => setModoImport(e.target.value === 'substituir' ? 'substituir' : 'mesclar')}>
            <option value="mesclar">mesclar com o que já existe</option>
            <option value="substituir">substituir tudo</option>
          </select>
        </label>
        <label>
          Importar backup (JSON)
          <input type="file" accept="application/json,.json" onChange={(e) => void importar(e.target.files?.[0])} />
        </label>
        {msgImport && <p className="info">{msgImport}</p>}
      </div>
    </section>
  );
}
