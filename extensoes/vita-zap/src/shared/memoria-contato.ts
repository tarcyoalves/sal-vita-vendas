// Memória permanente do contato (0.7.82). Regras PURAS (sem banco, sem chrome, sem relógio próprio).
//
// O WhatsApp Web só mostra as conversas recentes. Um cliente com quem se falou há 60 dias aparece na busca só em "Contatos", sem data. Antes da 0.7.82 a
// varredura gravava esse contato como "sem conversa, sem data" por cima do registro antigo e a memória se perdia. Agora a gravação FUNDE o registro novo
// com o antigo:
//   - quem já teve conversa com data nunca volta a "sem conversa": a última data vista fica (nunca recua, nunca vira null);
//   - guarda-se também a primeira data vista;
//   - `ultimaDeMim` fica a do registro com a conversa mais recente;
//   - quando a conversa some do WhatsApp Web, marca-se `saiuDoWhatsappEm` (a data da varredura) em vez de apagar; quando ela volta, a marca sai.
// Regra geral dos consumidores: para elegibilidade de campanha e contagem de dias o contato "que saiu do WhatsApp Web" conta como contato COM conversa,
// na data guardada; para tudo que precisa LER a conversa agora ele é "não dá para ler" (ver `naoDaParaLer`).

import type { ContatoVarrido } from './contatos';
import { diferencaDias, hojeNoFuso, type DataIso } from './datas';

/** O registro guarda uma conversa que já existiu, com data lida. */
export const temMemoriaDeConversa = (c: Pick<ContatoVarrido, 'temConversa' | 'ultimaConversa'>): boolean => c.temConversa && c.ultimaConversa != null;

/** A conversa saiu do WhatsApp Web (só a memória ficou). */
export const saiuDoWhatsapp = (c: Pick<ContatoVarrido, 'saiuDoWhatsappEm'>): boolean => c.saiuDoWhatsappEm != null && c.saiuDoWhatsappEm !== '';

/** Para qualquer coisa que precise abrir e LER a conversa agora (conferência, Triagem com IA, reativação, Pedir à IA): a conversa não está mais no WhatsApp Web. */
export const naoDaParaLer = saiuDoWhatsapp;

export const MOTIVO_SAIU_DO_WHATSAPP = 'a conversa saiu do WhatsApp Web (só a data ficou guardada): não dá para ler agora';
export const MOTIVO_SAIU_SEM_TELEFONE = 'a conversa saiu do WhatsApp Web e não há telefone guardado: não dá para abrir com segurança';

const menorData = (a: DataIso | null | undefined, b: DataIso | null | undefined): DataIso | null => (a && b ? (a <= b ? a : b) : (a ?? b ?? null));

export interface OpcoesFusao {
  /**
   * Pode marcar `saiuDoWhatsappEm` quando o contato volta só em "Contatos"? Numa busca com termo o WhatsApp mostra poucas conversas e põe o resto em
   * "Contatos" (mesmo as recentes), então só se marca quando a data guardada é mais antiga que o limite do histórico (ver `estimarLimiteHistorico`),
   * ou quando a varredura foi a lista inteira.
   */
  marcarSaida: boolean;
}

function comPrimeira(c: ContatoVarrido, ...datas: Array<DataIso | null | undefined>): ContatoVarrido {
  const primeira = datas.reduce<DataIso | null>((m, d) => menorData(m, d), null);
  if (!primeira) {
    const { primeiraConversa: _fora, ...resto } = c;
    return resto;
  }
  return { ...c, primeiraConversa: primeira };
}

/**
 * Funde o registro que chegou da varredura (`novo`) com o que já estava guardado (`antigo`). Nunca perde data de conversa.
 * Registro antigo sem os campos novos vale (campos opcionais).
 */
export function fundirContato(antigo: ContatoVarrido | undefined, novo: ContatoVarrido, opcoes: OpcoesFusao = { marcarSaida: true }): ContatoVarrido {
  if (!antigo) return novo.ultimaConversa || novo.primeiraConversa ? comPrimeira(novo, novo.primeiraConversa, novo.ultimaConversa) : novo;
  const datasAntigas = [antigo.primeiraConversa, antigo.ultimaConversa];

  // (a) A conversa apareceu com data: vale o mais recente; a marca de "saiu" cai.
  if (novo.temConversa && novo.ultimaConversa != null) {
    const novaEhMaisRecente = novo.ultimaConversa >= (antigo.ultimaConversa ?? '');
    const { saiuDoWhatsappEm: _tira, ...base } = novo;
    let r: ContatoVarrido = base;
    if (!novaEhMaisRecente) {
      // Data lida mais antiga que a guardada (relógio, rótulo mal lido): a guardada vence, com o resto do registro dela.
      r = { ...base, ultimaConversa: antigo.ultimaConversa, rotuloData: antigo.rotuloData, revisarData: antigo.revisarData, ...(antigo.ultimaDeMim !== undefined ? { ultimaDeMim: antigo.ultimaDeMim } : {}) };
    } else if (novo.ultimaConversa === antigo.ultimaConversa && novo.ultimaDeMim == null && antigo.ultimaDeMim != null) {
      r = { ...base, ultimaDeMim: antigo.ultimaDeMim }; // mesmo dia e a lista não soube dizer quem falou por último: fica o que já se sabia
    }
    return comPrimeira(r, ...datasAntigas, novo.primeiraConversa, novo.ultimaConversa);
  }

  // (b) Apareceu como conversa mas sem data lida (achado dentro de mensagem, data incerta): não prova nada contra a memória.
  if (novo.temConversa) {
    if (antigo.ultimaConversa == null) return antigo.temConversa ? { ...novo, ...(antigo.primeiraConversa ? { primeiraConversa: antigo.primeiraConversa } : {}) } : novo;
    return { ...antigo, nome: novo.nome, soNumero: novo.soNumero, pareceGrupo: novo.pareceGrupo || antigo.pareceGrupo, duplicado: novo.duplicado, varridoEm: novo.varridoEm };
  }

  // (c) Só em "Contatos" (ou sem conversa): quem já teve conversa NÃO é rebaixado.
  if (antigo.temConversa) {
    const r: ContatoVarrido = {
      ...antigo,
      nome: novo.nome,
      soNumero: novo.soNumero,
      pareceGrupo: novo.pareceGrupo || antigo.pareceGrupo,
      duplicado: novo.duplicado,
      varridoEm: novo.varridoEm,
    };
    if (antigo.saiuDoWhatsappEm) return r; // a marca mais antiga (primeira vez que se percebeu) fica
    return opcoes.marcarSaida && antigo.ultimaConversa != null ? { ...r, saiuDoWhatsappEm: novo.varridoEm } : r;
  }
  return antigo.primeiraConversa ? { ...novo, primeiraConversa: antigo.primeiraConversa } : novo;
}

/**
 * Lista inteira lida até o fim (sem termo de busca) e um contato que já teve conversa NÃO apareceu: a conversa saiu do WhatsApp Web. Marca com a data da
 * varredura (só quem ainda não estava marcado). Nada é apagado. Grupo e "só número" ficam como estão.
 */
export function marcarAusentes(existentes: ReadonlyArray<ContatoVarrido>, vistos: ReadonlySet<string>, varridoEm: string): ContatoVarrido[] {
  const mudados: ContatoVarrido[] = [];
  for (const c of existentes) {
    if (vistos.has(c.chave) || saiuDoWhatsapp(c) || !temMemoriaDeConversa(c) || c.pareceGrupo || c.soNumero) continue;
    mudados.push({ ...c, saiuDoWhatsappEm: varridoEm });
  }
  return mudados;
}

/** Limite padrão do histórico do WhatsApp Web, em dias, quando não há dado para estimar (a faixa conhecida é de 25 a 40 dias). */
export const LIMITE_HISTORICO_PADRAO_DIAS = 30;
const MIN_AMOSTRA_LIMITE = 10;
const SALTO_MAXIMO_DIAS = 15;
const LIMITE_MIN_DIAS = 14;
const LIMITE_MAX_DIAS = 120;

export interface LimiteHistorico {
  dias: number;
  origem: 'varredura' | 'padrao';
}

/**
 * Até onde o WhatsApp Web deixa ver as conversas: a idade da conversa visível MAIS ANTIGA na última varredura (os registros sem a marca de "saiu" e
 * gravados juntos, na varredura mais recente). Conversa muito isolada (fixada no topo da lista, por exemplo) não conta: a conta para no primeiro salto
 * de mais de 15 dias entre uma conversa e a seguinte. Com menos de 10 conversas, ou sem varredura, vale o padrão de 30 dias.
 */
export function estimarLimiteHistorico(contatos: ReadonlyArray<ContatoVarrido>, agora: Date): LimiteHistorico {
  const visiveis = contatos.filter((c) => temMemoriaDeConversa(c) && !saiuDoWhatsapp(c) && !c.pareceGrupo && !c.soNumero);
  if (visiveis.length === 0) return { dias: LIMITE_HISTORICO_PADRAO_DIAS, origem: 'padrao' };
  const ultimaVarredura = visiveis.reduce((m, c) => (c.varridoEm > m ? c.varridoEm : m), '');
  const corte = new Date(Date.parse(ultimaVarredura) - 6 * 3_600_000).toISOString();
  const hoje = hojeNoFuso(agora);
  const idades = visiveis
    .filter((c) => c.varridoEm >= corte)
    .map((c) => Math.max(0, diferencaDias(hoje, c.ultimaConversa as DataIso)))
    .sort((a, b) => a - b);
  if (idades.length < MIN_AMOSTRA_LIMITE) return { dias: LIMITE_HISTORICO_PADRAO_DIAS, origem: 'padrao' };
  let limite = idades[0]!;
  for (const d of idades) {
    if (d - limite > SALTO_MAXIMO_DIAS) break;
    limite = d;
  }
  return { dias: Math.min(LIMITE_MAX_DIAS, Math.max(LIMITE_MIN_DIAS, limite)), origem: 'varredura' };
}

/** Dias desde a última conversa guardada (fuso de Fortaleza). null se não há data. */
export function diasDesdeUltima(c: Pick<ContatoVarrido, 'ultimaConversa'>, agora: Date): number | null {
  return c.ultimaConversa ? Math.max(0, diferencaDias(hojeNoFuso(agora), c.ultimaConversa)) : null;
}
