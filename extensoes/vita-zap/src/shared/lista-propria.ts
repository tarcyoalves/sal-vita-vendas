// Lista PRÓPRIA da extensão (0.7.79): os itens que aparecem sobre a lista de conversas do WhatsApp quando a aba depende de dados da extensão
// (fase, etiqueta, lead acompanhado). Regras puras: sem DOM, sem storage. A seleção das abas de funil e personalizadas é a MESMA do
// contador (`selecionarDaAba`), por isso o número da aba e o tamanho da lista nunca divergem.

import { limparPreviaDeIcones } from './previa-icones';
import { selecionarDaAba } from './crm-abas';
import { instanteDaUltima } from './crm-clientes';
import { ordenarAcompanhando } from './crm-acompanhar';
import { chavesDoVinculo, type LeadCrm } from './crm-remoto';
import { contatoTemAlgum, idadeDaUltima, passaNoFiltro, type FiltroLista } from './crm-regras';
import type { ConfigCrm, Contato, Conversa, Etiqueta, Fase } from './crm-tipos';

export interface ItemListaPropria {
  /** Estável entre desenhos (chave da conversa ou do lead). */
  chave: string;
  /** Nome para abrir a conversa (o do WhatsApp quando a conversa é conhecida). */
  nome: string;
  telefone?: string;
  /** Última mensagem conhecida (prévia lida da lista), se houver. */
  previa?: string;
  /** "há 3 dias", "hoje"... da última conversa conhecida. Vazio quando não há conversa lida. */
  quando: string;
  instante: number;
  fase?: Fase;
  etiquetas: Array<{ nome: string; cor: string }>;
  naoLidas: number;
  grupo: boolean;
}

export interface ResultadoListaPropria {
  titulo: string;
  itens: ItemListaPropria[];
  /** Quantos a aba tem sem o chip "Etiquetas" (é o número do contador da barra). */
  totalDaAba: number;
  /** O chip "Etiquetas" está cortando a lista (itens < totalDaAba)? */
  cortadoPeloChip: boolean;
}

export interface EntradaListaPropria {
  conversas: Conversa[];
  contatoDe: (c: Conversa) => Contato | undefined;
  config: ConfigCrm;
  /** Contatos anotados (entram os que ainda não têm conversa guardada). */
  contatos?: readonly Contato[];
  filtro: FiltroLista;
  /** Aba ativa efetiva (id). */
  aba: string;
  tituloDaAba: string;
  agora: Date;
  catalogo: ReadonlyArray<Pick<Etiqueta, 'id' | 'nome' | 'cor'>>;
  /** Leads com a etiqueta "Acompanhar" (só a aba `acompanhar`). */
  acompanhando?: readonly LeadCrm[] | null;
}

function itemDeConversa(c: Conversa, contato: Contato | undefined, catalogo: EntradaListaPropria['catalogo'], agora: Date): ItemListaPropria {
  const etiquetas = (contato?.etiquetas ?? []).map((id) => catalogo.find((e) => e.id === id)).filter((e): e is NonNullable<typeof e> => e != null).map((e) => ({ nome: e.nome, cor: e.cor }));
  return {
    chave: c.chave,
    nome: c.nome,
    ...(c.telefone ?? contato?.telefone ? { telefone: (c.telefone ?? contato?.telefone) as string } : {}),
    ...(limparPreviaDeIcones(c.previa) ? { previa: limparPreviaDeIcones(c.previa) } : {}),
    quando: idadeDaUltima(c, agora).texto,
    instante: instanteDaUltima(c),
    ...(contato?.fase ? { fase: contato.fase } : {}),
    etiquetas,
    naoLidas: c.naoLidas,
    grupo: c.grupo,
  };
}

/** Contato anotado que a extensão nunca viu na lista de conversas: sem prévia; a data vem do último contato registrado, se houver. */
function itemDeContato(c: Contato, catalogo: EntradaListaPropria['catalogo'], agora: Date): ItemListaPropria {
  const etiquetas = c.etiquetas.map((id) => catalogo.find((e) => e.id === id)).filter((e): e is NonNullable<typeof e> => e != null).map((e) => ({ nome: e.nome, cor: e.cor }));
  return {
    chave: `contato:${c.id}`,
    nome: c.nome,
    ...(c.telefone ? { telefone: c.telefone } : {}),
    quando: c.ultimoContatoEm ? idadeDaUltima({ dataMsg: null, hora: null, desdeEm: c.ultimoContatoEm }, agora).texto : '',
    instante: c.ultimoContatoEm ?? 0,
    ...(c.fase ? { fase: c.fase } : {}),
    etiquetas,
    naoLidas: 0,
    grupo: false,
  };
}

const porRecencia = (a: ItemListaPropria, b: ItemListaPropria): number => b.instante - a.instante || a.nome.localeCompare(b.nome, 'pt-BR');

export function montarListaPropria(e: EntradaListaPropria): ResultadoListaPropria {
  const { conversas, contatoDe, config, filtro, agora, catalogo } = e;
  const item = (c: Conversa) => itemDeConversa(c, contatoDe(c), catalogo, agora);

  // Aba "Acompanhar": a lista é a dos leads do CRM (o contador da barra também), cada um casado com a conversa lida, se existir.
  if (e.aba === 'acompanhar') {
    const leads = ordenarAcompanhando(e.acompanhando ?? [], agora);
    const itens = leads.map<ItemListaPropria>((l) => {
      const chaves = new Set(chavesDoVinculo({ nome: l.titulo, telefone: l.telefone ?? undefined }));
      const conversa = conversas.find((c) => !c.arquivada && !c.grupo && chavesDoVinculo({ nome: c.nome, telefone: c.telefone }).some((k) => chaves.has(k)));
      const base = conversa ? item(conversa) : null;
      return {
        chave: `lead:${l.id}`,
        nome: base?.nome ?? l.titulo,
        ...(base?.telefone ?? l.telefone ? { telefone: (base?.telefone ?? l.telefone) as string } : {}),
        ...(base?.previa ? { previa: base.previa } : {}),
        quando: base?.quando ?? '',
        instante: base?.instante ?? l.ultimoContatoEm ?? 0,
        ...(base?.fase ? { fase: base.fase } : {}),
        etiquetas: base?.etiquetas ?? [],
        naoLidas: base?.naoLidas ?? 0,
        grupo: false,
      };
    });
    return { titulo: e.tituloDaAba, itens, totalDaAba: itens.length, cortadoPeloChip: false };
  }

  // Abas de funil e personalizadas: a MESMA seleção do contador; o chip "Etiquetas" (E) pode cortar.
  if (e.aba.startsWith('fase:') || e.aba.startsWith('p:')) {
    const daAba = selecionarDaAba(conversas, contatoDe, config, e.aba, e.contatos ?? []);
    const escolhidas = config.filtroEtiquetas.length > 0 ? daAba.filter((x) => contatoTemAlgum(x.contato, config.filtroEtiquetas)) : daAba;
    const itens = escolhidas.map((x) => (x.conversa ? item(x.conversa) : itemDeContato(x.contato, catalogo, agora)));
    return { titulo: e.tituloDaAba, itens: itens.sort(porRecencia), totalDaAba: daAba.length, cortadoPeloChip: escolhidas.length < daAba.length };
  }

  // Aba fixa com o chip "Etiquetas" ligado: o filtro completo das abas fixas, sobre as conversas guardadas.
  const sem = { ...filtro, etiquetas: [] as string[] };
  const total = conversas.filter((c) => passaNoFiltro(c, contatoDe(c), sem, agora));
  const com = conversas.filter((c) => passaNoFiltro(c, contatoDe(c), filtro, agora));
  return { titulo: e.tituloDaAba, itens: com.map(item).sort(porRecencia), totalDaAba: total.length, cortadoPeloChip: com.length < total.length };
}
