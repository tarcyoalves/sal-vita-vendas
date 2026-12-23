// "Agora" (0.8.0), no topo da aba Hoje: um cliente por vez. Mostra com quem falar, por quê, e UM botão. Nada é enviado: "Abrir conversa" só abre (e cola o
// rascunho do lembrete, se houver). A ordem vem de shared/fila-do-dia.ts. Pular vale só enquanto o painel está aberto.

import { useMemo, useState } from 'react';
import { abrirConversaNoWhatsApp } from '../shared/crm-acoes';
import { formatarVencimento, PRAZOS_RAPIDOS } from '../shared/crm-lembretes';
import { montarFilaDoDia, type ItemDaFila, type MotivoDaFila } from '../shared/fila-do-dia';
import { localDoNome, partesDoNome } from '../shared/nome-exibido';
import type { ItemTriagem } from '../shared/triagem';
import { ATALHOS_LEMBRETE, criarLembreteDaTriagem, instanteDoAtalho } from '../shared/triagem-acoes';
import type { CrmPainel } from './crm';
import { ERRO_SEM_WHATSAPP, useAcoesLembrete } from './lembretes-acoes';

const ROTULO: Record<MotivoDaFila, string> = { lembrete: 'Lembrete vencido', esperando: 'Esperando sua resposta', parada: 'Negociação parada' };

interface Props {
  crm: CrmPainel;
  itens: ReadonlyArray<ItemTriagem>;
  /** Uma varredura, campanha ou análise está usando o WhatsApp: não troca de conversa agora. */
  ocupado: string | null;
}

export function Agora({ crm, itens, ocupado }: Props) {
  const acoes = useAcoesLembrete(crm);
  const [vistos, setVistos] = useState<ReadonlySet<string>>(new Set());
  const [aberto, setAberto] = useState<string | null>(null);
  const [adiando, setAdiando] = useState(false);
  const fila = useMemo(() => montarFilaDoDia(crm.dados?.lembretes ?? [], itens, crm.agora), [crm.dados, itens, crm.agora]);
  const pendentes = fila.filter((i) => !vistos.has(i.id));
  const atual = pendentes[0];

  function seguir(i: ItemDaFila) {
    setVistos((v) => new Set(v).add(i.id));
    setAberto(null);
    setAdiando(false);
  }

  async function abrir(i: ItemDaFila) {
    let ok: boolean;
    if (i.lembrete) ok = await acoes.abrir(i.lembrete);
    else {
      acoes.setMsg(null);
      ok = await abrirConversaNoWhatsApp(crm.repo, { nome: i.nome, ...(i.telefone ? { telefone: i.telefone } : {}) }).then(() => true, () => false);
      if (!ok) acoes.setMsg({ tipo: 'erro', texto: ERRO_SEM_WHATSAPP });
    }
    if (ok) setAberto(i.id);
  }

  async function lembrarDepois(i: ItemDaFila, venceEm: number) {
    if (!i.triagem) return;
    const r = await criarLembreteDaTriagem(crm.repo, i.triagem, venceEm, new Date());
    await crm.recarregar();
    if (!r.ok) return acoes.setMsg({ tipo: 'erro', texto: `Não criei o lembrete: ${r.erro}` });
    acoes.setMsg({ tipo: 'info', texto: `Lembrete criado para ${partesDoNome(i.nome).principal}${r.onde === 'crm' ? ' (no CRM)' : ''}.` });
    seguir(i);
  }

  const contagem = (['lembrete', 'esperando', 'parada'] as const).map((m) => ({ m, n: pendentes.filter((i) => i.motivo === m).length })).filter((x) => x.n > 0);
  const jaAbriu = atual != null && aberto === atual.id;

  return (
    <div className="agora" data-agora aria-label="Com quem falar agora">
      {atual ? (
        <>
          <p className="agora-topo">
            <span className="agora-motivo" data-motivo={atual.motivo}>{ROTULO[atual.motivo]}</span>
            <span data-agora-restam>{pendentes.length === 1 ? 'último da fila' : `mais ${pendentes.length - 1} na fila`}</span>
          </p>
          <h3 className="agora-nome" title={atual.nome}>{partesDoNome(atual.nome).principal}</h3>
          <p className="agora-porque">
            {[localDoNome(atual.nome), atual.lembrete ? `combinado para ${formatarVencimento(atual.lembrete.venceEm, crm.agora)}` : atual.texto].filter(Boolean).join(' · ')}
          </p>
          {atual.lembrete?.rascunho && <p className="agora-rascunho" title={atual.lembrete.rascunho}>{atual.lembrete.rascunho}</p>}
          <div className="agora-acoes">
            {jaAbriu ? (
              <button type="button" className="agora-principal" onClick={() => seguir(atual)}>Próximo cliente</button>
            ) : (
              <button type="button" className="agora-principal" disabled={ocupado != null} title={ocupado ? `Agora não: ${ocupado}.` : undefined} onClick={() => void abrir(atual)}>Abrir conversa</button>
            )}
            {atual.lembrete && (
              <button type="button" onClick={() => void acoes.concluir(atual.lembrete!).then(() => seguir(atual))}>Concluir</button>
            )}
            {(atual.lembrete || atual.triagem) && (
              <button type="button" aria-expanded={adiando} onClick={() => setAdiando(!adiando)}>{atual.lembrete ? 'Adiar' : 'Lembrar depois'}</button>
            )}
            {!jaAbriu && <button type="button" onClick={() => seguir(atual)}>Pular</button>}
          </div>
          {adiando && (
            <div className="agora-acoes" role="group" aria-label="Quando lembrar">
              {atual.lembrete
                ? PRAZOS_RAPIDOS.map((p) => (
                    <button key={p.id} type="button" onClick={() => void acoes.adiar(atual.lembrete!, p.id).then((ok) => ok && seguir(atual))}>{p.rotulo}</button>
                  ))
                : ATALHOS_LEMBRETE.map((a) => (
                    <button key={a.id} type="button" onClick={() => void lembrarDepois(atual, instanteDoAtalho(a.id, new Date()))}>{a.rotulo}</button>
                  ))}
            </div>
          )}
          <p className="agora-contagem">{contagem.map(({ m, n }) => `${n} ${m === 'lembrete' ? (n === 1 ? 'lembrete' : 'lembretes') : m === 'esperando' ? 'esperando' : n === 1 ? 'parada' : 'paradas'}`).join(' · ')}</p>
        </>
      ) : (
        <>
          <h3 className="agora-nome">Fila em dia</h3>
          <p className="agora-porque">{fila.length > 0 ? `Você passou por ${fila.length === 1 ? '1 cliente' : `${fila.length} clientes`}.` : 'Nenhum lembrete vencido nem cliente esperando.'}</p>
          {fila.length > 0 && (
            <div className="agora-acoes">
              <button type="button" onClick={() => setVistos(new Set())}>Rever a fila</button>
            </div>
          )}
        </>
      )}
      {(acoes.msg || acoes.desfazer) && (
        <p className="agora-recado" role={acoes.msg?.tipo === 'erro' ? 'alert' : 'status'}>
          <span>{acoes.msg?.texto ?? acoes.desfazer?.texto}</span>
          {acoes.desfazer && (
            <button type="button" onClick={() => { setVistos((v) => { const n = new Set(v); n.delete(`l:${acoes.desfazer!.antes.id}:${acoes.desfazer!.antes.venceEm}`); return n; }); void acoes.desfazerAgora(); }}>Desfazer</button>
          )}
        </p>
      )}
    </div>
  );
}
