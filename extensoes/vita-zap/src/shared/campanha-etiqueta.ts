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
    tags: [...m.nomes],
    tagsModo: m.modo,
    tagsExcluir: m.naoTem.length > 0 ? [...m.naoTem] : undefined,
  };
}

/**
 * Os contatos da campanha: cada contato do CRM da extensão com ALGUMA das etiquetas escolhidas (quem não tem todas, no modo "todas", entra na lista para a
 * prévia mostrar o motivo de ficar fora). Se a varredura já viu o contato, vale o registro varrido (grupo, data, "possível grupo"); senão nasce do contato anotado.
 */
export function contatosDaCampanhaPorEtiqueta(crm: Pick<DadosCrm, 'contatos' | 'etiquetas'>, varridos: ReadonlyArray<ContatoVarrido>, m: ModoEtiqueta, agora: Date): ContatoVarrido[] {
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

/** Nome sugerido da campanha: "Etiqueta Quente 03/12". */
export function nomeDaCampanhaPorEtiqueta(m: Pick<ModoEtiqueta, 'nomes' | 'modo'>, agora: Date): string {
  const dia = agora.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Fortaleza' });
  const nomes = m.nomes.slice(0, 3).join(m.modo === 'todas' ? ' + ' : ' ou ');
  return `Etiqueta ${nomes}${m.nomes.length > 3 ? ' e outras' : ''} ${dia}`.slice(0, 80);
}

/** Frase para o banner: "Campanha por etiqueta: Quente ou Cliente Ativo (quem tem uma delas)". */
export function descreverModoEtiqueta(m: ModoEtiqueta): string {
  const lista = m.nomes.join(m.modo === 'todas' ? ' e ' : ' ou ');
  const regra = m.nomes.length <= 1 ? '' : m.modo === 'todas' ? ' (só quem tem todas)' : ' (quem tem pelo menos uma)';
  const fora = m.naoTem.length > 0 ? `; sem ${m.naoTem.join(' nem ')}` : '';
  return `${lista}${regra}${fora}`;
}

export const mesmoNome = (a: string, b: string): boolean => normalizarTexto(a) === normalizarTexto(b);
