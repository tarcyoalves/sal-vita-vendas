// Selo dentro de uma linha da lista: fase do funil (0.7.70), "há N dias" (Aguardando) e botão "Dispensar" (Precisa de resposta).
// Cada selo é um host Shadow DOM filho da linha; o clique não chega ao WhatsApp (não abre a conversa).

import { corDaFase, rotuloDaFase, type Fase } from '../../shared/crm-tipos';
import { resumoDeEtiquetas } from '../../shared/etiquetas-crm';
import { criarHost, h, isolarCliques, sincronizarTema, type Host } from './ui';

export interface SeloDaLinha {
  /** Fase do funil do contato: selo colorido com o rótulo (não captura cliques: a conversa abre normalmente). */
  fase?: Fase;
  idade?: string;
  aoDispensar?: () => void;
  /** 0.7.76: até 2 etiquetas do contato (as do CRM e as locais, juntas), ao lado da fase; as demais viram "+N". */
  etiquetas?: ReadonlyArray<{ nome: string; cor: string }>;
  /** Quantas etiquetas além das mostradas. */
  maisEtiquetas?: number;
}

/** Até 2 etiquetas do contato para o selo da linha + quantas sobram ("+N"). Sem etiqueta: nada (o selo não ganha chave nova). */
export function seloDeEtiquetas(contato: { etiquetas: readonly string[] } | undefined, catalogo: ReadonlyArray<{ id: string; nome: string; cor: string }>): Pick<SeloDaLinha, 'etiquetas' | 'maisEtiquetas'> {
  const r = resumoDeEtiquetas(contato, catalogo, 2);
  if (r.etiquetas.length === 0) return {};
  return { etiquetas: r.etiquetas, ...(r.mais > 0 ? { maisEtiquetas: r.mais } : {}) };
}

interface Registro {
  host: Host;
  chave: string;
}

const registros = new WeakMap<HTMLElement, Registro>();

export function anotarLinha(el: HTMLElement, selo: SeloDaLinha | null, chaveConversa: string): void {
  const reg = registros.get(el);
  if (!selo || (!selo.idade && !selo.aoDispensar && !selo.fase && !(selo.etiquetas && selo.etiquetas.length > 0))) {
    if (reg) {
      reg.host.host.remove();
      registros.delete(el);
    }
    return;
  }
  const chave = `${chaveConversa}|${selo.idade ?? ''}|${selo.aoDispensar ? 'd' : ''}|${selo.fase ?? ''}|${(selo.etiquetas ?? []).map((e) => `${e.nome}:${e.cor}`).join(',')}|${selo.maisEtiquetas ?? 0}`;
  if (reg && reg.host.host.isConnected && reg.chave === chave) return;
  reg?.host.host.remove();
  const host = criarHost('vita-zap-linha');
  host.host.removeAttribute('id'); // há um por linha: id repetido seria HTML inválido
  host.host.setAttribute('data-vita-zap-linha', '');
  Object.assign(host.host.style, { display: 'block', width: '0', height: '0' });
  sincronizarTema(host.host);
  const dispensar = selo.aoDispensar;
  host.conteudo.append(
    h(
      'div',
      { class: `linha${!selo.idade && !dispensar ? ' so-fase' : ''}` },
      selo.fase ? h('span', { class: 'mini fase-linha', style: `background:${corDaFase(selo.fase)}`, title: `Fase do funil: ${rotuloDaFase(selo.fase)}`, 'data-fase': selo.fase }, rotuloDaFase(selo.fase)) : null,
      ...(selo.etiquetas ?? []).map((e) => h('span', { class: 'mini etiqueta-linha', style: `background:${e.cor}`, title: `Etiqueta: ${e.nome}`, 'data-etiqueta-linha': e.nome }, e.nome)),
      (selo.maisEtiquetas ?? 0) > 0 ? h('span', { class: 'mini etiqueta-mais', title: 'Mais etiquetas: abra o painel do cliente', 'data-etiqueta-mais': '' }, `+${selo.maisEtiquetas}`) : null,
      selo.idade ? h('span', { class: 'mini idade', title: 'Tempo desde a sua última mensagem' }, selo.idade) : null,
      dispensar ? h('button', { class: 'mini', type: 'button', title: 'Tirar de "Precisa de resposta" até chegar mensagem nova', onclick: () => dispensar() }, 'dispensar') : null,
    ),
  );
  isolarCliques(host.host);
  el.append(host.host);
  registros.set(el, { host, chave });
}

export function removerSelo(el: HTMLElement): void {
  anotarLinha(el, null, '');
}
