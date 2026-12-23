// Aba "Hoje" (v0.7.60): resumo SÓ DE LEITURA do que importa agora, com um atalho em cada cartão para a aba certa.
// Nada aqui envia, lê o WhatsApp, fala com o CRM ou grava: só junta o que já está guardado (shared/hoje.ts).

import { useCallback, useEffect, useState } from 'react';
import { listarCampanhas, listarContatos, listarEnvios, listarFollowups, listarNaoEnviar, listarReativacoes, type Banco } from '../shared/banco';
import { resumirHoje, type AbaDoPainel, type ResumoHoje } from '../shared/hoje';
import { carregarVisao, aoMudarModo } from './automaticos-motor';
import { useVersaoEquipe } from './equipe';
import type { Fase } from '../shared/crm-tipos';
import type { CrmPainel } from './crm';
import { NaFase } from './NaFase';
import { SumiuDoWhatsapp } from './SumiuDoWhatsapp';
import { Agora } from './Agora';
import { IconeSeta } from './icones';
import { assinarTrava, donoDaTrava, ROTULO_DONO } from './trava-whatsapp';
import { Triagem } from './Triagem';
import type { TriagemMontada } from './triagem-motor';
import { linhaDeHoje } from '../shared/atividade';
import { hojeNoFuso } from '../shared/datas';
import { lerAtividade } from '../shared/zap-extras';
import { aoMudarSaude, falhaAtualDaIa } from './saude-painel';
import { contatadoPelaEquipe, indisponibilidadeDaEquipe } from './sincronia-equipe';

interface Props {
  db: Banco;
  /** A aba está à vista: recarrega (os motores gravam enquanto ela está escondida). */
  ativa?: boolean;
  /** O painel está logado no CRM. */
  logadoNoCrm: boolean;
  /** Abre a aba do atalho. */
  ir: (aba: AbaDoPainel) => void;
  /** CRM local (0.7.70): sem ele os blocos "Em negociação" e "Orçamento" não aparecem. */
  crm?: CrmPainel;
  /** "Ver todos" de um bloco de fase: abre a aba Clientes já filtrada nessa fase. */
  verFase?: (fase: Fase) => void;
  /** 0.7.71: "Abrir o Funil" do bloco "Em negociação": abre a aba Funil já nessa etapa. */
  abrirFunil?: (fase: Fase) => void;
}

async function montar(db: Banco, agora: Date, logadoNoCrm: boolean): Promise<ResumoHoje> {
  const [visao, followups, reativacoes, campanhas, contatos, naoEnviar, envios] = await Promise.all([
    carregarVisao(db, agora),
    listarFollowups(db),
    listarReativacoes(db),
    listarCampanhas(db),
    listarContatos(db),
    listarNaoEnviar(db),
    listarEnvios(db),
  ]);
  return resumirHoje({
    agora,
    modo: visao.modo,
    previsao: visao.fila,
    followups,
    reativacoes,
    campanhas,
    acoes: visao.acoes,
    pendentes: visao.pendentes,
    liberacao: visao.liberacao,
    contatos,
    naoEnviar,
    envios,
    configReativacao: visao.reativacao,
    followupPausado: visao.followup.ligado && visao.followup.pausado,
    reativacaoPausada: visao.reativacao.ligado && visao.reativacao.pausado,
    contatadoPelaEquipe: contatadoPelaEquipe(),
    logadoNoCrm,
    crmIndisponivel: indisponibilidadeDaEquipe(),
    falhaDaIa: falhaAtualDaIa(),
  });
}

export function Hoje({ db, ativa, logadoNoCrm, ir, crm, verFase, abrirFunil }: Props) {
  const [resumo, setResumo] = useState<ResumoHoje | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const versaoEquipe = useVersaoEquipe();
  // 0.8.0: a triagem que a seção já montou alimenta a fila "Agora" (nada é calculado duas vezes).
  const [triagem, setTriagem] = useState<TriagemMontada | null>(null);
  const [dono, setDono] = useState(donoDaTrava());
  useEffect(() => assinarTrava(() => setDono(donoDaTrava())), []);
  // 0.7.86: a linha que o dono vê no painel dele (transparência com o atendente). Só leitura local.
  const [linhaAtividade, setLinhaAtividade] = useState<string | null>(null);

  const recarregar = useCallback(async () => {
    try {
      setResumo(await montar(db, new Date(), logadoNoCrm));
      if (crm) setLinhaAtividade(linhaDeHoje(await lerAtividade(crm.repo), hojeNoFuso(new Date())));
      setErro(null);
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    }
  }, [db, logadoNoCrm, crm]);

  useEffect(() => {
    void recarregar();
  }, [recarregar, ativa, versaoEquipe]);
  useEffect(() => aoMudarModo(() => void recarregar()), [recarregar]);
  useEffect(() => aoMudarSaude(() => void recarregar()), [recarregar]);
  // À vista, atualiza a cada minuto (a previsão e os agendamentos andam com o relógio).
  useEffect(() => {
    if (!ativa) return;
    const t = setInterval(() => void recarregar(), 60_000);
    return () => clearInterval(t);
  }, [ativa, recarregar]);

  if (erro) return <p className="aviso" role="alert">Não consegui montar o resumo: {erro}</p>;
  if (!resumo) return <p className="carregando">Carregando…</p>;

  return (
    <section aria-label="Hoje">
      {crm && <Agora crm={crm} itens={triagem?.resultado.itens ?? []} ocupado={dono ? ROTULO_DONO[dono] : null} />}
      {resumo.alertas.length > 0 && (
        <div className="cartao hoje-alertas" aria-label="Avisos">
          <h3>Atenção ({resumo.alertas.length})</h3>
          <ul className="lista">
            {resumo.alertas.map((a) => (
              <li key={a.id} className={`hoje-alerta hoje-alerta-${a.tipo}`}>
                <span className="alerta-texto" role="alert">{a.texto}</span>
                <div className="botoes">
                  <button type="button" className="pequeno" onClick={() => ir(a.destino)}>{a.id === 'crm-login' ? 'Entrar no CRM' : 'Abrir'}</button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      {crm && <Triagem db={db} crm={crm} ativa={ativa} aoMontar={setTriagem} />}
      <div className="cartao automacao" aria-label="Automação">
        <h3>Automação</h3>
        {resumo.cartoes.map((c) => (
          <div key={c.id} className="linha-cartao" aria-label={c.titulo} data-cartao={c.id} data-zero={c.numero === 0 ? '' : undefined}>
            <button type="button" className="linha-acao" title={c.detalhe} onClick={() => ir(c.destino)}>
              <span className="linha-titulo">{c.titulo}</span>
              <span className="hoje-numero">{c.numero}</span>
              <IconeSeta />
            </button>
            {c.numero > 0 && <p className="ajuda">{c.detalhe}</p>}
            {c.numero > 0 && c.extras && (
              <div className="botoes">
                {c.extras.map((x) => (
                  <button key={x.rotulo} type="button" className="pequeno" onClick={() => ir(x.destino)}>{x.rotulo}</button>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
      {linhaAtividade && (
        <p className="ajuda" data-atividade-hoje title="O dono vê estes números no painel do CRM. Contam as mensagens que você mandou em conversas individuais, os lembretes que agendou, os leads que criou e as fases que mudou.">
          {linhaAtividade}
        </p>
      )}
      {crm && <SumiuDoWhatsapp db={db} crm={crm} ativa={ativa} irParaPrevia={() => ir('previa')} />}
      {crm && (
        <>
          <NaFase crm={crm} fase="negociando" titulo="Em negociação" mostrarVazio verTodos={(f) => verFase?.(f)} abrirFunil={abrirFunil} />
          <NaFase crm={crm} fase="orcamento" titulo="Orçamento" mostrarVazio={false} verTodos={(f) => verFase?.(f)} />
        </>
      )}
    </section>
  );
}
