import { useEffect, useRef, useState } from 'react';
import { exportarTudo, importarTudo, lerConfig, lerEstadoBackupAuto, listarNaoEnviarTodos, salvarConfig, salvarEstadoBackupAuto, salvarNaoEnviar, type Banco } from '../shared/banco';
import { avaliarBackup, ESTADO_BACKUP_PADRAO, MSG_BACKUP_VAZIO, type EstadoBackupAuto } from '../shared/backup-automatico';
import { aoMudarBackup, rodarBackup } from './backup-automatico';
import { dataLimite, editarNaoEnviar, ehPausa, passaNoFiltroPrazo, rotuloDoPrazo, TEXTO_PAUSA_SO_AQUI, type EscolhaBloqueio, type FiltroPrazo } from '../shared/bloqueio';
import { hojeNoFuso } from '../shared/datas';
import type { NaoEnviar } from '../shared/exportar';
import { EscolherBloqueio } from './EscolherBloqueio';
import { INTERVALO_MIN_SEG, TETO_DIARIO_MAXIMO } from '../shared/constantes';
import { csvDasCampanhas, lerBackup } from '../shared/exportar';
import { espelharPendencias } from '../shared/funil-sync';
import { espelharSugestoes, restaurarSugestoes } from '../shared/sugestoes-backup';
import { Sugestoes } from './Sugestoes';
import { SugestaoRespostaIa } from './SugestaoRespostaIa';
import { CONFIG_PADRAO, type ConfigPolitica } from '../shared/politica';
import type { DadosLocais } from './App';
import { ContaCrm } from './ContaCrm';
import { CrmBackup } from './CrmBackup';
import type { CrmPainel } from './crm';
import { useEquipe } from './equipe';
import { ROTULO_ORIGEM_OPT_OUT } from '../shared/equipe';
import { versaoInstalada } from './versao-instalada';
import { SeloOptOut } from './SeloOptOut';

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

function prepararArquivo(conteudo: string, tipo: string, nome: string): Arquivo {
  return { url: URL.createObjectURL(new Blob([conteudo], { type: tipo })), nome };
}

function carimbo(): string {
  return new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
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
    if (destacarRestauracao) restauracaoRef.current?.scrollIntoView?.({ block: 'start' });
  }, [destacarRestauracao]);

  async function mudarBackupAuto(ligado: boolean) {
    const novo = { ...backupAuto, ligado };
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

  async function importar(arquivoSelecionado: File | undefined) {
    setMsgImport(null);
    if (!arquivoSelecionado) return;
    const r = lerBackup(await arquivoSelecionado.text());
    if (!r.ok) {
      setMsgImport(r.erro);
      return;
    }
    if (modoImport === 'substituir' && !window.confirm('Substituir os dados locais por este backup? A lista "não enviar mais" nunca é apagada: ela sempre é mesclada.')) return;
    await importarTudo(db, r.backup, modoImport);
    await restaurarSugestoes(db, crm.repo, r.backup.sugestoes, modoImport);
    await crm.recarregar();
    setCfg(await lerConfig(db));
    await aoMudar();
    const b = r.backup;
    setMsgImport(
      `Importado (formato ${b.versao}): ${b.campanhas.length} campanhas, ${b.envios.length} envios, ${b.naoEnviar.length} "não enviar"` +
        (b.versao === 2 ? `, ${b.followups?.length ?? 0} follow-ups, ${b.reativacoes?.length ?? 0} reativações, ${b.julgamentos?.length ?? 0} julgamentos, ${b.acoesIa?.length ?? 0} ações da IA, ${b.resultadosTexto?.length ?? 0} resultados por texto.` : '. Este backup é do formato antigo: follow-up, reativação e placar não estavam nele.'),
    );
  }

  return (
    <section>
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
        <p className="ajuda">Ligada (padrão): as abas, os lembretes e o login ficam numa barra no topo do WhatsApp Web. Desligada: volta ao layout antigo, com as abas acima da lista de conversas.</p>
      </div>
      <div className="cartao" aria-label="Backup automático">
        <h3>Backup automático</h3>
        <p className="ajuda">
          <b>Seus dados ficam só neste computador.</b> Nunca clique em <b>Remover a extensão</b>: isso apaga tudo. Para atualizar, descompacte por cima e recarregue.
        </p>
        <p className={avaliacao.nivel === 'aviso' ? 'aviso' : 'info'} role="status" data-testid="situacao-backup">
          {avaliacao.texto}
        </p>
        {avaliacao.erro && <p className="aviso" role="alert">{avaliacao.erro}</p>}
        <label className="check">
          <input type="checkbox" checked={backupAuto.ligado} onChange={(e) => void mudarBackupAuto(e.target.checked)} />
          Fazer um backup por dia, sozinho (recomendado)
        </label>
        <div className="botoes">
          <button type="button" disabled={fazendoBackup} onClick={() => void fazerBackupAgora()}>
            {fazendoBackup ? 'Fazendo o backup…' : 'Fazer backup agora'}
          </button>
        </div>
        {msgBackup && <p className={msgBackup.tipo === 'aviso' ? 'aviso' : 'info'} role="status">{msgBackup.texto}</p>}
        <p className="ajuda">
          O arquivo vai para a pasta <b>Downloads</b>, dentro de <b>VitaZap-backups</b>, com o dia da semana no nome. São 7 arquivos que se revezam: o de hoje substitui o de 7 dias atrás. Ele leva campanhas, envios, contatos varridos, follow-up, reativação e "não enviar mais"; não leva os arquivos anexados nas campanhas (só o nome deles: anexe de novo depois de restaurar), nem os contatos e notas do CRM (esses têm backup à parte, no cartão "CRM: backup"). Para restaurar, use "Importar backup" mais abaixo.
        </p>
      </div>
      <ContaCrm crm={crm} />
      <CrmBackup crm={crm} />
      <Sugestoes db={db} crm={crm} />
      <SugestaoRespostaIa db={db} crm={crm} />

      <div className="cartao">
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

      <div className="cartao">
        <h3>Não enviar mais ({naoEnviarTodos.length})</h3>
        <p className="ajuda">Vale NESTE computador na hora. Só vale para a equipe e para os outros computadores depois que o CRM confirmar cada contato (o CRM guarda a lista; aqui fica uma cópia). Tirar daqui tira também do CRM. {TEXTO_PAUSA_SO_AQUI}</p>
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
        <p className="ajuda">Os dados ficam só neste navegador. Faça backup de vez em quando.</p>
        <p className="ajuda">
          <b>Exportar backup (JSON)</b> leva campanhas, envios, contatos varridos, "não enviar mais", política, follow-up, reativação, placar e histórico da IA, resultados por texto e pedidos salvos. Os contatos, notas, etiquetas, lembretes e respostas rápidas do CRM local têm backup à parte (cartão "CRM: backup"). Nenhum dos arquivos leva senha, token nem login. Importar mescla: nada que já existe é sobrescrito por um backup mais velho e ninguém sai da lista "não enviar mais".
        </p>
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
