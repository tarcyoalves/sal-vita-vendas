// Central de lembretes: Vencidos / Hoje / Próximos. Abrir leva ao WhatsApp Web, abre a conversa e
// COLA o rascunho na caixa (quem envia é você, com Enter).

import { useEffect, useState } from 'react';
import { agruparLembretes, formatarVencimento, PRAZOS_RAPIDOS, textoAtualizadoHa, type PrazoRapido } from '../shared/crm-lembretes';
import type { EstadoConta } from '../shared/leads';
import type { Lembrete } from '../shared/crm-tipos';
import type { CrmPainel } from './crm';
import { IconeCheck, IconeLixeira, IconeRelogio } from './icones';
import { useAcoesLembrete } from './lembretes-acoes';
import { Nome } from './Nome';

interface PropsSecao {
  titulo: string;
  itens: Lembrete[];
  vencidos?: boolean;
  crm: CrmPainel;
  aoAbrir: (l: Lembrete) => void;
  aoConcluir: (l: Lembrete) => void;
  aoAdiar: (l: Lembrete, prazo: PrazoRapido) => void;
  /** 0.7.97, "um por um" (Vencidos e Hoje): o que já foi aberto nesta visita. Sem isto, não há "Abrir próximo". */
  abertos?: ReadonlySet<string>;
}

function Secao({ titulo, itens, vencidos, crm, aoAbrir, aoConcluir, aoAdiar, abertos }: PropsSecao) {
  const [adiando, setAdiando] = useState<string | null>(null);
  // Um clique abre UMA conversa e cola o rascunho; o próximo só abre com outro clique.
  const proximo = abertos ? itens.find((l) => !abertos.has(l.id)) : undefined;
  const jaAbertos = abertos ? itens.filter((l) => abertos.has(l.id)).length : 0;
  return (
    <div className="cartao" data-secao={titulo} data-vazia={itens.length === 0 ? '' : undefined}>
      <h3>
        {titulo} <small className="ajuda">({itens.length})</small>
      </h3>
      {abertos && itens.length > 0 && (
        <div className="botoes">
          <button type="button" className="pequeno primario" data-abrir-proximo disabled={!proximo} onClick={() => proximo && aoAbrir(proximo)}>
            Abrir próximo
          </button>
          <span className="suave">
            {jaAbertos} de {itens.length} aberto{jaAbertos === 1 ? '' : 's'}
          </span>
        </div>
      )}
      {itens.length === 0 ? (
        <p className="ajuda">Nada aqui.</p>
      ) : (
        <ul className="lista">
          {itens.map((l) => (
            <li key={l.id} className={abertos?.has(l.id) ? 'lembrete lembrete-aberto' : 'lembrete'}>
              <div className="lembrete-linha">
                <div className="lembrete-texto">
                  <Nome nome={l.nome} />
                  <div className={vencidos ? 'quando vencido' : 'quando'}>
                    {formatarVencimento(l.venceEm, crm.agora)}
                    {abertos?.has(l.id) && ' · já aberto'}
                  </div>
                </div>
                <div className="acoes-icone">
                  <button type="button" title="Concluir" onClick={() => aoConcluir(l)}>
                    <IconeCheck />
                    <span className="so-leitor">Concluir</span>
                  </button>
                  <button type="button" title="Adiar" aria-expanded={adiando === l.id} onClick={() => setAdiando(adiando === l.id ? null : l.id)}>
                    <IconeRelogio />
                    <span className="so-leitor">Adiar</span>
                  </button>
                  <button
                    type="button"
                    title="Excluir"
                    className="excluir"
                    onClick={() => {
                      if (window.confirm(`Excluir o lembrete de "${l.nome}"?`)) void crm.fazer((r) => r.excluirLembrete(l.id));
                    }}
                  >
                    <IconeLixeira />
                    <span className="so-leitor">Excluir</span>
                  </button>
                </div>
                <button type="button" className="abrir" onClick={() => aoAbrir(l)}>
                  Abrir<span className="so-leitor"> conversa</span>
                </button>
              </div>
              {l.rascunho && <div className="rascunho" title={l.rascunho}>{l.rascunho}</div>}
              {adiando === l.id && (
                <div className="botoes adiar-opcoes" role="group" aria-label={`Adiar ${l.nome}`}>
                  {PRAZOS_RAPIDOS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className="pequeno"
                      onClick={() => {
                        setAdiando(null);
                        aoAdiar(l, p.id);
                      }}
                    >
                      {p.rotulo}
                    </button>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** "Atualizar do CRM": busca os lembretes agora (ignora o intervalo mínimo de 60 min). Só aparece com login. */
function AtualizarDoCrm({ crm }: { crm: CrmPainel }) {
  const [conta, setConta] = useState<EstadoConta | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    const ler = (): void => void crm.repo.conta().then((c) => vivo && setConta(c), () => undefined);
    ler();
    const parar = crm.repo.aoMudar(ler);
    return () => {
      vivo = false;
      parar();
    };
  }, [crm.repo]);
  if (!conta?.usuario) return null;

  async function atualizar() {
    setOcupado(true);
    setMsg(null);
    try {
      const r = await crm.repo.sincronizarLembretes('botao');
      setMsg(r.ok ? `${r.quantidade} lembrete(s) do CRM.` : r.erro.mensagem);
      setConta(await crm.repo.conta());
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Não consegui atualizar do CRM.');
    } finally {
      setOcupado(false);
    }
  }

  return (
    <p className="ajuda">
      <button type="button" className="pequeno" disabled={ocupado} onClick={() => void atualizar()}>
        {ocupado ? 'Atualizando…' : 'Atualizar do CRM'}
      </button>{' '}
      {textoAtualizadoHa(conta.sincronizadoEm, crm.agora.getTime())}
      {msg ? ` · ${msg}` : ''}
    </p>
  );
}

export function Lembretes({ crm }: { crm: CrmPainel }) {
  const acoes = useAcoesLembrete(crm);
  const { msg, desfazer } = acoes;
  const [abertos, setAbertos] = useState<ReadonlySet<string>>(new Set());
  if (!crm.dados) return <div className="carregando">Carregando…</div>;
  const g = agruparLembretes(crm.dados.lembretes, crm.agora);

  async function abrir(l: Lembrete) {
    setAbertos((a) => new Set(a).add(l.id));
    await acoes.abrir(l);
  }

  const total = g.vencidos.length + g.hoje.length + g.proximos.length;
  return (
    <section>
      <p className="ajuda">Avisos de follow-up. Na hora marcada o Chrome mostra uma notificação; clique nela para abrir a conversa. Nada é enviado sozinho.</p>
      <AtualizarDoCrm crm={crm} />
      {msg && <p className={msg.tipo === 'erro' ? 'erro' : 'info'} role={msg.tipo === 'erro' ? 'alert' : 'status'}>{msg.texto}</p>}
      {total === 0 && <div className="cartao">Nenhum lembrete. No WhatsApp Web, use o botão de relógio no cabeçalho de uma conversa.</div>}
      <Secao titulo="Vencidos" itens={g.vencidos} vencidos abertos={abertos} crm={crm} aoAbrir={abrir} aoConcluir={(l) => void acoes.concluir(l)} aoAdiar={(l, p) => void acoes.adiar(l, p)} />
      <Secao titulo="Hoje" itens={g.hoje} abertos={abertos} crm={crm} aoAbrir={abrir} aoConcluir={(l) => void acoes.concluir(l)} aoAdiar={(l, p) => void acoes.adiar(l, p)} />
      <Secao titulo="Próximos" itens={g.proximos} crm={crm} aoAbrir={abrir} aoConcluir={(l) => void acoes.concluir(l)} aoAdiar={(l, p) => void acoes.adiar(l, p)} />
      {desfazer && (
        <div className="funil-desfazer" role="status">
          <span>{desfazer.texto}</span>
          <button type="button" className="pequeno" onClick={() => void acoes.desfazerAgora()}>
            Desfazer
          </button>
        </div>
      )}
    </section>
  );
}
