// "Nova campanha por etiqueta" (0.7.80, aba 3. Envio): a lista é de TODOS os contatos que o atendente anotou com as etiquetas escolhidas (internas ou de cliente),
// mesmo os que a varredura nunca viu (vale o nome e o telefone guardados). Para essa campanha NÃO valem os filtros de nome, região, data e "só conversa minha"
// (a etiqueta é a escolha); a Prévia normal não muda (nada é gravado nas preferências). Todas as travas continuam: "não enviar mais" e pausa, campanha recente,
// agendamento no CRM, grupo e "possível grupo". Funções PURAS.

import type { ContatoVarrido } from './contatos';
import { acharContato } from './crm-contatos';
import type { DadosCrm } from './crm-tipos';
import { hojeNoFuso } from './datas';
import type { Filtros } from './filtros';
import type { ModoTags } from './filtros-avancados';
import { chaveContato, normalizarTexto, pareceSoNumero } from './nomes';

export interface ModoEtiqueta {
  /** Ids das etiquetas locais escolhidas (1 ou mais). */
  etiquetas: string[];
  /** Nomes delas (é o que o filtro de tags lê). */
  nomes: string[];
  /** "qualquer" = tem ao menos uma; "todas" = tem todas. */
  modo: ModoTags;
  /** Nomes das etiquetas que o contato NÃO pode ter (opcional). */
  naoTem: string[];
  /** 0.7.86: campanha para uma LISTA de nomes (a aba Transportes) em vez de etiquetas. Quando existe, as etiquetas não filtram nada. */
  listaNomes?: string[];
  /** Título da lista (ex.: "Motoristas · NE"), para o banner e o nome da campanha. */
  rotuloLista?: string;
}

export const MODO_ETIQUETA_VAZIO: ModoEtiqueta = { etiquetas: [], nomes: [], modo: 'qualquer', naoTem: [] };

/**
 * Os filtros desta campanha: os da Prévia normal, SEM nome, região, data, "só conversa minha", aguardando resposta e faixa de dias sem conversa, e com as etiquetas
 * escolhidas. O que protege o contato (campanha recente, "não enviar mais", agendamento, grupo) não é filtro: continua valendo.
 */
export function filtrosDaCampanhaPorEtiqueta(base: Filtros, m: ModoEtiqueta): Filtros {
  return {
    ...base,
    contem: [],
    naoContem: [],
    ultimaConversaAntesDe: null,
    ultimaConversaDepoisDe: null,
    regiao: undefined,
    regiaoMostrarIncertos: undefined,
    soComMensagemMinha: false,
    aguardandoResposta: undefined,
    diasSemConversaDe: undefined,
    diasSemConversaAte: undefined,
    tags: m.listaNomes ? [] : [...m.nomes],
    tagsModo: m.modo,
    tagsExcluir: m.naoTem.length > 0 ? [...m.naoTem] : undefined,
  };
}

/**
 * Os contatos da campanha: cada contato do CRM da extensão com ALGUMA das etiquetas escolhidas (quem não tem todas, no modo "todas", entra na lista para a
 * prévia mostrar o motivo de ficar fora). Se a varredura já viu o contato, vale o registro varrido (grupo, data, "possível grupo"); senão nasce do contato anotado.
 */
export function contatosDaCampanhaPorEtiqueta(crm: Pick<DadosCrm, 'contatos' | 'etiquetas'>, varridos: ReadonlyArray<ContatoVarrido>, m: ModoEtiqueta, agora: Date): ContatoVarrido[] {
  if (m.listaNomes) return contatosDaLista(crm, varridos, m.listaNomes, agora);
  const escolhidas = new Set(m.etiquetas);
  const doCrm = Object.values(crm.contatos).filter((c) => c.etiquetas.some((id) => escolhidas.has(id)));
  const varridoDoContato = new Map<string, ContatoVarrido>();
  for (const v of varridos) {
    const c = acharContato(crm as DadosCrm, { nome: v.nome });
    if (c && !varridoDoContato.has(c.id)) varridoDoContato.set(c.id, v);
  }
  const usados = new Set<string>();
  const saida: ContatoVarrido[] = [];
  for (const c of doCrm) {
    const v = varridoDoContato.get(c.id);
    const item: ContatoVarrido = v ?? {
      chave: chaveContato(c.nome),
      nome: c.nome,
      rotuloData: null,
      ultimaConversa: c.ultimoContatoEm != null ? hojeNoFuso(new Date(c.ultimoContatoEm)) : null,
      revisarData: null,
      soNumero: pareceSoNumero(c.nome),
      pareceGrupo: false,
      temConversa: true,
      ultimaDeMim: null, // desconhecido (não vem da lista): sem o aviso de "varrido antes da 0.7.21"
      duplicado: false,
      varridoEm: new Date(c.atualizadoEm || agora.getTime()).toISOString(),
    };
    if (usados.has(item.chave)) continue;
    usados.add(item.chave);
    saida.push(item);
  }
  return saida.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

/** 0.7.86: os contatos de uma lista de nomes (um por nome, sem repetir): vale o registro varrido; senão nasce do contato anotado (ou só do nome). */
function contatosDaLista(crm: Pick<DadosCrm, 'contatos' | 'etiquetas'>, varridos: ReadonlyArray<ContatoVarrido>, nomes: readonly string[], agora: Date): ContatoVarrido[] {
  const porChave = new Map(varridos.map((v) => [v.chave, v] as const));
  const usados = new Set<string>();
  const saida: ContatoVarrido[] = [];
  for (const nome of nomes) {
    const chave = chaveContato(nome);
    if (chave === '' || usados.has(chave)) continue;
    usados.add(chave);
    const v = porChave.get(chave) ?? varridos.find((x) => chaveContato(x.nome) === chave);
    if (v) {
      saida.push(v);
      continue;
    }
    const c = acharContato(crm as DadosCrm, { nome });
    saida.push({
      chave,
      nome,
      rotuloData: null,
      ultimaConversa: c?.ultimoContatoEm != null ? hojeNoFuso(new Date(c.ultimoContatoEm)) : null,
      revisarData: null,
      soNumero: pareceSoNumero(nome),
      pareceGrupo: false,
      temConversa: true,
      ultimaDeMim: null,
      duplicado: false,
      varridoEm: new Date(c?.atualizadoEm || agora.getTime()).toISOString(),
    });
  }
  return saida.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

/** Nome sugerido da campanha: "Etiqueta Quente 03/12". */
export function nomeDaCampanhaPorEtiqueta(m: Pick<ModoEtiqueta, 'nomes' | 'modo'> & Partial<Pick<ModoEtiqueta, 'rotuloLista'>>, agora: Date): string {
  const dia = agora.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Fortaleza' });
  if (m.rotuloLista) return `${m.rotuloLista} ${dia}`.slice(0, 80);
  const nomes = m.nomes.slice(0, 3).join(m.modo === 'todas' ? ' + ' : ' ou ');
  return `Etiqueta ${nomes}${m.nomes.length > 3 ? ' e outras' : ''} ${dia}`.slice(0, 80);
}

/** Frase para o banner: "Campanha por etiqueta: Quente ou Cliente Ativo (quem tem uma delas)". */
export function descreverModoEtiqueta(m: ModoEtiqueta): string {
  if (m.rotuloLista) return m.rotuloLista;
  const lista = m.nomes.join(m.modo === 'todas' ? ' e ' : ' ou ');
  const regra = m.nomes.length <= 1 ? '' : m.modo === 'todas' ? ' (só quem tem todas)' : ' (quem tem pelo menos uma)';
  const fora = m.naoTem.length > 0 ? `; sem ${m.naoTem.join(' nem ')}` : '';
  return `${lista}${regra}${fora}`;
}

export const mesmoNome = (a: string, b: string): boolean => normalizarTexto(a) === normalizarTexto(b);
