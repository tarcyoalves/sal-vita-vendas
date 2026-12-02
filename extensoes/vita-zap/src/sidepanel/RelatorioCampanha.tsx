// Relatório da campanha por contato (0.7.73). Só LÊ o que a extensão já guardou (campanha, envios, follow-up, resultado por texto):
// não abre conversa sozinho, não lê o WhatsApp e não envia nada. "Abrir conversa" apenas abre (como nas abas Clientes e Hoje).
// O CSV é um arquivo local (link de download no painel, como o "Exportar campanhas" da aba Dados).

import { useEffect, useMemo, useState } from 'react';
import { listarFollowups, listarResultadosTexto, type Banco } from '../shared/banco';
import type { Campanha } from '../shared/campanha';
import { abrirConversaNoWhatsApp } from '../shared/crm-acoes';
import { acharContato } from '../shared/crm-contatos';
import type { Envio } from '../shared/exportar';
import type { Followup } from '../shared/followup';
import {
  csvDoRelatorio,
  descricaoDaLinha,
  filtrarRelatorio,
  formatarDataHoraBr,
  LEGENDA_RELATORIO,
  montarRelatorio,
  resumirRelatorio,
  ROTULO_SITUACAO,
  rotuloDaForma,
  SITUACOES,
  type LinhaRelatorio,
  type SituacaoRelatorio,
} from '../shared/relatorio-campanha';
import type { EnvioDoTexto } from '../shared/resultado-texto';
import type { CrmPainel } from './crm';

interface Props {
  db: Banco;
  campanha: Campanha;
  envios: Envio[];
  crm?: CrmPainel;
}

function carimbo(): string {
  return new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
}

export function RelatorioCampanha({ db, campanha, envios, crm }: Props) {
  const [followups, setFollowups] = useState<Followup[]>([]);
  const [textos, setTextos] = useState<EnvioDoTexto[]>([]);
  const [situacao, setSituacao] = useState<SituacaoRelatorio | 'todas'>('todas');
  const [busca, setBusca] = useState('');
  const [arquivo, setArquivo] = useState<{ url: string; nome: string } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    void Promise.all([listarFollowups(db), listarResultadosTexto(db)]).then(([f, t]) => {
      if (!vivo) return;
      setFollowups(f);
      setTextos(t);
    });
    return () => {
      vivo = false;
    };
  }, [db, campanha]);

  useEffect(
    () => () => {
      if (arquivo) URL.revokeObjectURL(arquivo.url);
    },
    [arquivo],
  );

  const linhas = useMemo(() => {
    const telefones = new Map<string, string>();
    if (crm?.dados) for (const i of campanha.itens) {
      const t = acharContato(crm.dados, { nome: i.nome })?.telefone;
      if (t) telefones.set(i.chave, t);
    }
    return montarRelatorio(campanha, { envios, followups, resultadosTexto: textos, telefones });
  }, [campanha, envios, followups, textos, crm?.dados]);
  const resumo = useMemo(() => resumirRelatorio(linhas), [linhas]);
  const visiveis = useMemo(() => filtrarRelatorio(linhas, situacao, busca), [linhas, situacao, busca]);

  function exportar() {
    // Exporta o que está na tela (filtro e busca valem).
    const csv = csvDoRelatorio(visiveis);
    setArquivo({ url: URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })), nome: `vita-zap-relatorio-${carimbo()}.csv` });
  }

  async function abrir(l: LinhaRelatorio) {
    setMsg(null);
    if (!crm) return;
    try {
      await abrirConversaNoWhatsApp(crm.repo, { nome: l.nome, ...(l.telefone ? { telefone: l.telefone } : {}) });
    } catch {
      setMsg('Não consegui falar com a aba do WhatsApp Web. Abra web.whatsapp.com e recarregue a aba (F5).');
    }
  }

  return (
    <div className="cartao" data-relatorio-campanha aria-label="Relatório da campanha">
      <h3>Relatório da campanha</h3>
      <p className="ajuda" data-legenda-relatorio>{LEGENDA_RELATORIO}</p>
      <ul className="numeros" data-resumo-relatorio>
        {SITUACOES.map((s) => (
          <li key={s}><b>{resumo.porSituacao[s]}</b> {ROTULO_SITUACAO[s].toLowerCase()}</li>
        ))}
      </ul>
      <p className="info" data-taxa-relatorio>
        {resumo.taxaRespostaObservada == null
          ? 'Ainda não há mensagem enviada nesta campanha.'
          : `Resposta observada: ${resumo.respondeu} de ${resumo.enviados} enviados (${resumo.taxaRespostaObservada}%). É só o que a extensão conseguiu ver; não é leitura nem entrega.`}
      </p>
      <div className="botoes" style={{ gap: 4 }}>
        {(['todas', ...SITUACOES] as const).map((s) => (
          <button key={s} type="button" className={situacao === s ? 'primario pequeno' : 'pequeno'} aria-pressed={situacao === s} onClick={() => setSituacao(s)}>
            {s === 'todas' ? `Todos (${resumo.total})` : `${ROTULO_SITUACAO[s]} (${resumo.porSituacao[s]})`}
          </button>
        ))}
      </div>
      <label>
        Buscar pelo nome
        <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Nome do contato" />
      </label>
      <div className="botoes">
        <button type="button" onClick={exportar} disabled={visiveis.length === 0}>Exportar CSV</button>
      </div>
      {arquivo && (
        <p>
          <a href={arquivo.url} download={arquivo.nome}>Baixar {arquivo.nome}</a>
        </p>
      )}
      {msg && <p className="aviso" role="alert">{msg}</p>}
      {visiveis.length === 0 ? (
        <p className="ajuda">Nenhum contato com esse filtro.</p>
      ) : (
        <ul className="lista" data-linhas-relatorio>
          {visiveis.map((l) => (
            <li key={l.chave} data-situacao={l.situacao} style={{ padding: '8px 0', borderBottom: '1px solid var(--borda)' }}>
              <div className="lista-topo">
                <span>
                  <b>{l.nome}</b>
                  <br />
                  <span data-coluna="situacao">{descricaoDaLinha(l)}</span>
                  {l.enviadoEm && (
                    <small data-coluna="enviado"> · enviado em {formatarDataHoraBr(l.enviadoEm)} ({rotuloDaForma(l.forma)})</small>
                  )}
                  {l.respondeuEm && <small data-coluna="respondeu"> · resposta observada em {formatarDataHoraBr(l.respondeuEm)}</small>}
                  {l.motivo && <small data-coluna="motivo"> · {l.motivo}</small>}
                </span>
                {crm && (
                  <button type="button" className="pequeno" onClick={() => void abrir(l)} title="Só abre a conversa no WhatsApp Web. Nada é escrito nem enviado.">
                    Abrir conversa
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
