// Central de lembretes: Vencidos / Hoje / Próximos. Abrir leva ao WhatsApp Web, abre a conversa e
// COLA o rascunho na caixa (quem envia é você, com Enter).

import { useEffect, useState } from 'react';
import { abrirConversaNoWhatsApp, abrirConversaPorTelefone, textoDaAbertura } from '../shared/crm-acoes';
import { ehLembreteCrm } from '../shared/crm-remoto';
import { telefoneDoNomeExibido } from '../shared/telefone';
import { agruparLembretes, formatarVencimento, PRAZOS_RAPIDOS, prazoRapido, textoAtualizadoHa, type PrazoRapido } from '../shared/crm-lembretes';
import type { EstadoConta } from '../shared/leads';
import type { Lembrete } from '../shared/crm-tipos';
import type { CrmPainel } from './crm';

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
    <div className="cartao" data-secao={titulo}>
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
            <li key={l.id} className={abertos?.has(l.id) ? 'lembrete-aberto' : undefined}>
              <div>
                <b>{l.nome}</b>
                {abertos?.has(l.id) && <span className="suave"> · já aberto</span>}
              </div>
              <div className={vencidos ? 'erro' : 'ajuda'}>{formatarVencimento(l.venceEm, crm.agora)}</div>
              {l.rascunho && <div className="balao">{l.rascunho}</div>}
              <div className="botoes">
                <button type="button" className="primario pequeno" onClick={() => aoAbrir(l)}>
                  Abrir conversa
                </button>
                <button type="button" className="pequeno" onClick={() => aoConcluir(l)}>
                  Concluir
                </button>
                <button type="button" className="pequeno" aria-expanded={adiando === l.id} onClick={() => setAdiando(adiando === l.id ? null : l.id)}>
                  Adiar
                </button>
                <button
                  type="button"
                  className="pequeno perigo"
                  onClick={() => {
                    if (window.confirm(`Excluir o lembrete de "${l.nome}"?`)) void crm.fazer((r) => r.excluirLembrete(l.id));
                  }}
                >
                  Excluir
                </button>
              </div>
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
  const [msg, setMsg] = useState<string | null>(null);
  const [abertos, setAbertos] = useState<ReadonlySet<string>>(new Set());
  const [desfazer, setDesfazer] = useState<{ texto: string; antes: Lembrete } | null>(null);
  if (!crm.dados) return <div className="carregando">Carregando…</div>;
  const g = agruparLembretes(crm.dados.lembretes, crm.agora);

  async function concluir(l: Lembrete) {
    const antes = { ...l };
    await crm.fazer((r) => r.atualizarLembrete(l.id, { status: 'concluido' }));
    setDesfazer({ texto: `Concluído: ${l.nome}`, antes });
  }

  async function adiar(l: Lembrete, prazo: PrazoRapido) {
    const antes = { ...l };
    await crm.fazer((r) => r.adiarLembrete(l.id, prazoRapido(prazo, new Date()), new Date()));
    // Lembrete do CRM que continua pendente = o CRM não aceitou a data nova: não dizer que adiou.
    if (ehLembreteCrm(l.id) && (await crm.repo.listarLembretes()).some((x) => x.id === l.id && x.status !== 'concluido')) {
      setMsg('Não consegui adiar no CRM. O lembrete continua como estava.');
      return;
    }
    setDesfazer({ texto: `Adiado (${PRAZOS_RAPIDOS.find((p) => p.id === prazo)?.rotulo}): ${l.nome}`, antes });
  }

  async function desfazerAgora() {
    if (!desfazer) return;
    const { antes } = desfazer;
    setDesfazer(null);
    if (!(await crm.fazer((r) => r.restaurarLembrete(antes)))) setMsg('Não consegui desfazer no CRM. Confira a data do lembrete lá.');
  }

  async function abrir(l: Lembrete) {
    setMsg(null);
    setAbertos((a) => new Set(a).add(l.id));
    try {
      const tel = l.telefone ?? telefoneDoNomeExibido(l.nome) ?? undefined;
      const nomeDica = (l as { nomeDica?: string }).nomeDica ?? l.nome;
      let abriu = false;
      if (ehLembreteCrm(l.id) && tel) {
        const porTelefone = await abrirConversaPorTelefone(tel, nomeDica, false);
        if (porTelefone && porTelefone.via === 'busca') {
          setMsg(textoDaAbertura(porTelefone, nomeDica));
          abriu = true;
        }
      }
      if (!abriu) await abrirConversaNoWhatsApp(crm.repo, { nome: nomeDica, telefone: tel, rascunho: l.rascunho, lembreteId: l.id });
      setMsg(`Abrindo a conversa de ${nomeDica} no WhatsApp Web. O rascunho (se houver) será colado na caixa: confira e aperte Enter.`);
    } catch {
      setMsg('Não consegui falar com a aba do WhatsApp Web. Abra web.whatsapp.com e recarregue a aba (F5).');
    }
  }

  const total = g.vencidos.length + g.hoje.length + g.proximos.length;
  return (
    <section>
      <p className="ajuda">Avisos de follow-up. Na hora marcada o Chrome mostra uma notificação; clique nela para abrir a conversa. Nada é enviado sozinho.</p>
      <AtualizarDoCrm crm={crm} />
      {msg && <p className="info">{msg}</p>}
      {total === 0 && <div className="cartao">Nenhum lembrete. No WhatsApp Web, use o botão de relógio no cabeçalho de uma conversa.</div>}
      <Secao titulo="Vencidos" itens={g.vencidos} vencidos abertos={abertos} crm={crm} aoAbrir={abrir} aoConcluir={concluir} aoAdiar={adiar} />
      <Secao titulo="Hoje" itens={g.hoje} abertos={abertos} crm={crm} aoAbrir={abrir} aoConcluir={concluir} aoAdiar={adiar} />
      <Secao titulo="Próximos" itens={g.proximos} crm={crm} aoAbrir={abrir} aoConcluir={concluir} aoAdiar={adiar} />
      {desfazer && (
        <div className="funil-desfazer" role="status">
          <span>{desfazer.texto}</span>
          <button type="button" className="pequeno" onClick={() => void desfazerAgora()}>
            Desfazer
          </button>
        </div>
      )}
    </section>
  );
}
