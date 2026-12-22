// Selo dentro de uma linha da lista: fase do funil (0.7.70), "há N dias" (Aguardando) e botão "Dispensar" (Precisa de resposta).
// Cada selo é um host Shadow DOM filho da linha; o clique não chega ao WhatsApp (não abre a conversa).
// 0.7.78: os selos ficam numa FAIXA PRÓPRIA abaixo da prévia da mensagem, medida na linha (ver faixa-selos.ts): nunca cobrem o texto.

import { corDaFase, rotuloDaFase, type Fase } from '../../shared/crm-tipos';
import { resumoDeEtiquetas } from '../../shared/etiquetas-crm';
import { calcularFaixa, medirLinha, type GeometriaFaixa } from './faixa-selos';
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
  faixa: HTMLElement;
  interativo: boolean;
  /** A linha já tinha medida quando a faixa foi desenhada? Se não, mede de novo no próximo ciclo (sem mexer em nada do WhatsApp). */
  medido: boolean;
  geometria: string;
}

/** Aplica a geometria na faixa (só dentro do Shadow DOM: nenhuma mutação que o ciclo observe). Só escreve se mudou. */
function aplicarGeometria(reg: Pick<Registro, 'faixa'>, g: GeometriaFaixa): string {
  const chave = `${g.modo}|${g.alt}|${g.baixo}|${g.esq}|${g.dir}`;
  const f = reg.faixa;
  if (f.getAttribute('data-geometria') === chave) return chave;
  f.setAttribute('data-geometria', chave);
  f.setAttribute('data-modo', g.modo);
  f.classList.remove('modo-normal', 'modo-compacta', 'modo-lateral');
  f.classList.add(`modo-${g.modo}`);
  if (g.modo === 'lateral') {
    for (const v of ['--vz-esq', '--vz-dir', '--vz-baixo', '--vz-alt']) f.style.removeProperty(v);
  } else {
    f.style.setProperty('--vz-esq', `${g.esq}px`);
    f.style.setProperty('--vz-dir', `${g.dir}px`);
    f.style.setProperty('--vz-baixo', `${g.baixo}px`);
    f.style.setProperty('--vz-alt', `${g.alt}px`);
  }
  return chave;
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
  if (reg && reg.host.host.isConnected && reg.chave === chave) {
    // 0.7.90: mede de novo A CADA ciclo (já existente; só lê o layout e só escreve se a geometria mudou): a prévia pode ter sido desenhada depois do selo, ou a
    // linha pode ter mudado de conteúdo/tamanho. Sem layout (linha oculta) não mexe em nada.
    const m = medirLinha(el);
    if (m != null) {
      reg.medido = m.textoBaixo != null;
      reg.geometria = aplicarGeometria(reg, calcularFaixa(m, reg.interativo));
    }
    return;
  }
  reg?.host.host.remove();
  const host = criarHost('vita-zap-linha');
  host.host.removeAttribute('id'); // há um por linha: id repetido seria HTML inválido
  host.host.setAttribute('data-vita-zap-linha', '');
  Object.assign(host.host.style, { display: 'block', width: '0', height: '0' });
  sincronizarTema(host.host);
  const dispensar = selo.aoDispensar;
  const interativo = Boolean(selo.idade || dispensar);
  const medidas = medirLinha(el);
  const faixa = h(
      'div',
      { class: `linha${!selo.idade && !dispensar ? ' so-fase' : ''}`, 'data-faixa-selos': '' },
      selo.fase ? h('span', { class: 'mini fase-linha', style: `background:${corDaFase(selo.fase)}`, title: `Fase do funil: ${rotuloDaFase(selo.fase)}`, 'data-fase': selo.fase }, rotuloDaFase(selo.fase)) : null,
      ...(selo.etiquetas ?? []).map((e) => h('span', { class: 'mini etiqueta-linha', style: `background:${e.cor}`, title: `Etiqueta: ${e.nome}`, 'data-etiqueta-linha': e.nome }, e.nome)),
      (selo.maisEtiquetas ?? 0) > 0 ? h('span', { class: 'mini etiqueta-mais', title: 'Mais etiquetas: abra o painel do cliente', 'data-etiqueta-mais': '' }, `+${selo.maisEtiquetas}`) : null,
      selo.idade ? h('span', { class: 'mini idade', title: 'Tempo desde a sua última mensagem' }, selo.idade) : null,
      dispensar ? h('button', { class: 'mini', type: 'button', title: 'Tirar de "Cliente esperando você" até chegar mensagem nova', onclick: () => dispensar() }, 'dispensar') : null,
    );
  const registro: Registro = { host, chave, faixa, interativo, medido: medidas != null && medidas.textoBaixo != null, geometria: '' };
  registro.geometria = aplicarGeometria(registro, calcularFaixa(medidas, interativo));
  host.conteudo.append(faixa);
  isolarCliques(host.host);
  el.append(host.host);
  registros.set(el, registro);
}

export function removerSelo(el: HTMLElement): void {
  anotarLinha(el, null, '');
}
