// Contatos repetidos: "mesma pessoa, nome mudou" (0.7.83). Regras PURAS (sem DOM, sem chrome, sem rede). A identidade local é pelo nome: quando o atendente renomeia
// o contato na agenda do celular depois de marcar fase/etiquetas, o WhatsApp passa a mostrar o nome novo, nasce um contato novo e o antigo fica órfão (com a fase
// e as etiquetas). Aqui: achar os pares, juntar (SÓ com o clique do usuário, nunca sozinho) e lembrar o "não são a mesma pessoa".
//
// Como se acha (a e b são fortes; c é só sugestão):
//  a) o mesmo telefone;  b) o mesmo lead vinculado;
//  c) um nome é o começo do outro ("bruno apyce" e "bruno apyce cliente americana sp") e o nome curto não aparece mais como conversa na lista lida.

import { taskIdDoContato } from './carteira-remoto';
import { chaveDaConversa } from './crm-regras';
import { herdarFase, juntarContatos } from './crm-contatos';
import { FASES, rotuloDaFase, type Contato, type DadosCrm, type Fase } from './crm-tipos';
import { hashDoNome, telefoneCanonico, telefoneNoFio } from './equipe';
import { normalizarTexto } from './nomes';
import { chaveDoTelefone } from './telefone';

export type MotivoRepetido = 'telefone' | 'lead' | 'nome';

export interface CandidatoRepetido {
  /** Identifica o par (ids em ordem), para guardar o "não são a mesma pessoa". */
  par: string;
  /** O registro do nome que existe agora (fica). */
  atualId: string;
  /** O registro do nome antigo (é juntado ao atual e removido). */
  antigoId: string;
  motivo: MotivoRepetido;
  /** telefone e lead são fortes; nome é só sugestão. */
  forte: boolean;
  /** Uma frase simples para o usuário. */
  texto: string;
}

export const chaveDoPar = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);

const NOME_MIN = 5;

const temConversa = (dados: Pick<DadosCrm, 'conversas'>, c: Contato): boolean => [c.nome, ...c.aliases].some((n) => dados.conversas[chaveDaConversa(n)] != null);

/** Qual dos dois é o registro "atual" (o que existe no WhatsApp agora): o que tem conversa na lista lida; empate: o de nome mais longo; depois o mais recente. */
function quemEhOAtual(dados: Pick<DadosCrm, 'conversas'>, a: Contato, b: Contato): [Contato, Contato] {
  const ta = temConversa(dados, a);
  const tb = temConversa(dados, b);
  if (ta !== tb) return ta ? [a, b] : [b, a];
  const na = normalizarTexto(a.nome).length;
  const nb = normalizarTexto(b.nome).length;
  if (na !== nb) return na > nb ? [a, b] : [b, a];
  return (a.ultimoContatoEm ?? a.atualizadoEm) >= (b.ultimoContatoEm ?? b.atualizadoEm) ? [a, b] : [b, a];
}

const comecaCom = (longo: string, curto: string): boolean => curto.length >= NOME_MIN && longo.length > curto.length && longo.startsWith(`${curto} `);

/** Todos os pares candidatos (sem os que o usuário já recusou), os fortes primeiro. */
export function candidatosRepetidos(dados: Pick<DadosCrm, 'contatos' | 'conversas' | 'config'>, vinculos?: Record<string, number>): CandidatoRepetido[] {
  const recusados = new Set(dados.config.naoSaoIguais ?? []);
  const contatos = Object.values(dados.contatos).filter((c) => c.nome.trim() !== '');
  const achados = new Map<string, CandidatoRepetido>();
  const guardar = (x: Contato, y: Contato, motivo: MotivoRepetido, texto: (antigo: Contato) => string): void => {
    const par = chaveDoPar(x.id, y.id);
    if (recusados.has(par)) return;
    const forte = motivo !== 'nome';
    const antes = achados.get(par);
    if (antes && (antes.forte || !forte)) return;
    const [atual, antigo] = quemEhOAtual(dados, x, y);
    achados.set(par, { par, atualId: atual.id, antigoId: antigo.id, motivo, forte, texto: texto(antigo) });
  };
  const porTel = new Map<string, Contato[]>();
  const porLead = new Map<number, Contato[]>();
  for (const c of contatos) {
    if (c.telefone) porTel.set(chaveDoTelefone(c.telefone), [...(porTel.get(chaveDoTelefone(c.telefone)) ?? []), c]);
    const t = taskIdDoContato(c, vinculos);
    if (t != null) porLead.set(t, [...(porLead.get(t) ?? []), c]);
  }
  const frase = (porque: string) => (antigo: Contato): string => `Este contato parece ser o mesmo que "${antigo.nome}" (nome antigo): ${porque}. Juntar?`;
  for (const grupo of porTel.values()) for (let i = 0; i < grupo.length; i += 1) for (let j = i + 1; j < grupo.length; j += 1) guardar(grupo[i]!, grupo[j]!, 'telefone', frase('mesmo telefone'));
  for (const grupo of porLead.values()) {
    for (let i = 0; i < grupo.length; i += 1) {
      for (let j = i + 1; j < grupo.length; j += 1) {
        const a = grupo[i]!;
        const b = grupo[j]!;
        if (a.telefone && b.telefone && chaveDoTelefone(a.telefone) !== chaveDoTelefone(b.telefone)) continue; // telefones diferentes: não é a mesma pessoa
        guardar(a, b, 'lead', frase('mesmo lead do CRM'));
      }
    }
  }
  const haConversas = Object.keys(dados.conversas).length > 0;
  for (let i = 0; i < contatos.length; i += 1) {
    for (let j = i + 1; j < contatos.length; j += 1) {
      const a = contatos[i]!;
      const b = contatos[j]!;
      const na = normalizarTexto(a.nome);
      const nb = normalizarTexto(b.nome);
      const [curto, longo] = comecaCom(nb, na) ? [a, b] : comecaCom(na, nb) ? [b, a] : [null, null];
      if (!curto || !longo) continue;
      if (curto.telefone && longo.telefone && chaveDoTelefone(curto.telefone) !== chaveDoTelefone(longo.telefone)) continue;
      const tc = taskIdDoContato(curto, vinculos);
      const tl = taskIdDoContato(longo, vinculos);
      if (tc != null && tl != null && tc !== tl) continue; // leads diferentes
      // O nome curto não aparece mais como conversa (e a lista foi lida): sinal de que o contato foi renomeado.
      if (!haConversas || temConversa(dados, curto)) continue;
      guardar(curto, longo, 'nome', frase('o nome mudou na agenda'));
    }
  }
  return [...achados.values()].sort((a, b) => Number(b.forte) - Number(a.forte) || a.texto.localeCompare(b.texto, 'pt-BR'));
}

/** A frase do aviso, vista de quem a lê (`meuId` = o contato da conversa/linha; sem ele, o texto fala do par). */
export function textoDoAviso(c: CandidatoRepetido, dados: Pick<DadosCrm, 'contatos'>, meuId?: string): string {
  const atual = dados.contatos[c.atualId]?.nome ?? '';
  const antigo = dados.contatos[c.antigoId]?.nome ?? '';
  const porque = c.motivo === 'telefone' ? 'mesmo telefone' : c.motivo === 'lead' ? 'mesmo lead do CRM' : 'o nome mudou na agenda';
  if (meuId === c.antigoId) return `Este contato (nome antigo) parece ser o mesmo que "${atual}" (${porque}). Juntar?`;
  if (meuId === c.atualId) return `Este contato parece ser o mesmo que "${antigo}" (nome antigo; ${porque}). Juntar?`;
  return `"${antigo}" (nome antigo) parece ser o mesmo que "${atual}" (${porque}). Juntar?`;
}

/** Os pares que envolvem um contato. */
export const candidatosDoContato = (todos: ReadonlyArray<CandidatoRepetido>, contatoId: string): CandidatoRepetido[] => todos.filter((c) => c.atualId === contatoId || c.antigoId === contatoId);

// ── Juntar ───────────────────────────────────────────────────────────────────

export interface ResumoFusao {
  atualId: string;
  nomeAtual: string;
  nomeAntigo: string;
  etiquetas: number;
  notas: number;
  lembretes: number;
  telefone: 'herdado' | 'ja-tinha' | 'nenhum';
  /** Qual fase ficou e por quê (texto para o usuário). */
  fase: string;
  /** Quem deve sair da Carteira do CRM (o registro do nome antigo); null = o antigo e o atual são a MESMA linha no servidor (mesmo telefone), então nada sai. */
  remocaoCarteira: RefRemocaoCarteira | null;
  /** Preenchido por quem falou com o CRM logo depois de juntar (repositorio-crm.ts): saiu, ficou na fila ou continua lá. */
  carteira?: SituacaoCarteiraAntiga;
}

export interface RefRemocaoCarteira {
  telefone?: string;
  nomeHash: string;
}

export type SituacaoCarteiraAntiga = 'saiu' | 'pendente' | 'continua';

/**
 * Identidade do registro ANTIGO na Carteira (o que `zapCarteira.remover` espera), ou null se ele é a mesma linha do atual. O servidor casa por telefone quando os dois
 * têm; sem telefone, pelo hash do nome. Por isso: telefone canônico igual (ou nome igual sem telefones diferentes) = mesma linha = NÃO remover, senão apagaria o atual.
 * O telefone do antigo só vai junto se for diferente do do atual.
 */
export function refDeRemocaoDaCarteira(antigo: { nome: string; telefone?: string | null }, atual: { nome: string; telefone?: string | null }): RefRemocaoCarteira | null {
  const telAntigo = telefoneCanonico(antigo.telefone);
  const telAtual = telefoneCanonico(atual.telefone);
  const hashAntigo = hashDoNome(antigo.nome);
  const mesmoTelefone = telAntigo != null && telAntigo === telAtual;
  const mesmoNome = hashAntigo === hashDoNome(atual.nome) && (telAntigo == null || telAtual == null || mesmoTelefone);
  if (mesmoTelefone || mesmoNome) return null;
  const telefone = telAntigo != null ? telefoneNoFio(telAntigo) : undefined;
  return { ...(telefone ? { telefone } : {}), nomeHash: hashAntigo };
}

/** A frase que fecha o aviso de sucesso da fusão (vazia quando não há o que dizer da Carteira). */
export function fraseCarteiraDaFusao(s: SituacaoCarteiraAntiga | undefined): string {
  if (s === 'saiu') return 'Juntado. O registro antigo também saiu da Carteira do CRM.';
  if (s === 'pendente') return 'Juntado. O registro antigo sai da Carteira do CRM na próxima sincronização.';
  if (s === 'continua') return 'O registro antigo continua na Carteira do CRM (ele pertence a outro atendente).';
  return '';
}

const ordemDaFase = (f: Fase): number => FASES.findIndex((x) => x.id === f);

/**
 * Regra da fase quando os dois têm: vale a mais AVANÇADA no funil (Novo < Orçamento < Negociando < Fechado < Perdido), porque quem já negociava não deve voltar para trás
 * por causa de um nome novo; empate: a de `faseDesde` mais recente. Se só o antigo tem, o atual herda a dele (com a mesma data de entrada).
 */
export function escolherFase(atual: Pick<Contato, 'fase' | 'faseDesde'>, antigo: Pick<Contato, 'fase' | 'faseDesde'>): { fase: Fase | null; faseDesde?: string; texto: string; doAntigo: boolean } {
  if (!antigo.fase) return { fase: atual.fase ?? null, ...(atual.faseDesde ? { faseDesde: atual.faseDesde } : {}), texto: atual.fase ? `ficou a fase atual (${rotuloDaFase(atual.fase)})` : 'nenhum dos dois tinha fase', doAntigo: false };
  if (!atual.fase) return { fase: antigo.fase, ...(antigo.faseDesde ? { faseDesde: antigo.faseDesde } : {}), texto: `o contato atual não tinha fase: herdou ${rotuloDaFase(antigo.fase)} do antigo`, doAntigo: true };
  const a = ordemDaFase(atual.fase);
  const o = ordemDaFase(antigo.fase);
  const antigoVence = o > a || (o === a && Date.parse(antigo.faseDesde ?? '') > Date.parse(atual.faseDesde ?? ''));
  return antigoVence
    ? { fase: antigo.fase, ...(antigo.faseDesde ? { faseDesde: antigo.faseDesde } : {}), texto: `ficou ${rotuloDaFase(antigo.fase)} (do antigo): é a fase mais avançada no funil`, doAntigo: antigo.fase !== atual.fase }
    : { fase: atual.fase, ...(atual.faseDesde ? { faseDesde: atual.faseDesde } : {}), texto: `ficou ${rotuloDaFase(atual.fase)} (do atual): é a fase mais avançada no funil`, doAntigo: false };
}

/**
 * Junta o registro ANTIGO no ATUAL (em memória; quem grava é o repositório). O atual fica com o id e o nome; leva do antigo: etiquetas (união), notas (todas), lembretes
 * (repontados), telefone (se faltar), fase (ver `escolherFase`), nomes antigos como alias (o lead vinculado pelo nome antigo continua achado) e datas de conversa. O antigo é
 * removido. Erro em texto se algo não existe.
 */
export function juntarRepetidos(dados: DadosCrm, atualId: string, antigoId: string, agora: number): { erro: string } | ResumoFusao {
  const a = dados.contatos[atualId];
  const o = dados.contatos[antigoId];
  if (!a || !o || a.id === o.id) return { erro: 'Contato não encontrado.' };
  const escolha = escolherFase(a, o);
  const etiquetasAntes = new Set(a.etiquetas);
  const notasAntes = new Set(a.notas.map((n) => n.id));
  const lembretes = dados.lembretes.filter((l) => l.contatoId === o.id).length;
  const tinhaTelefone = a.telefone != null;
  const nomeAntigo = o.nome;
  const telefoneAntigo = o.telefone;
  // Quem fica: o atual. juntarContatos(origem=atual, destino=antigo) soma notas, etiquetas, aliases, repontando os lembretes; a fase é decidida abaixo.
  const delaOriginal = { fase: a.fase, faseDesde: a.faseDesde, convertidoEm: a.convertidoEm };
  juntarContatos(dados, a.id, o.id, agora);
  const ficou = dados.contatos[a.id]!;
  // O nome antigo vira alias (para o vínculo de lead feito por ele continuar valendo) e o antigo também deixa de receber atualizações da Carteira (some daqui).
  const aliasAntigo = normalizarTexto(nomeAntigo);
  if (aliasAntigo && !ficou.aliases.includes(aliasAntigo)) ficou.aliases.push(aliasAntigo);
  // Fase: desfaz o que juntarContatos fez (só herda quando faltava) e aplica a escolha, marcando o funil.
  if (delaOriginal.fase) {
    ficou.fase = delaOriginal.fase;
    if (delaOriginal.faseDesde) ficou.faseDesde = delaOriginal.faseDesde;
    else delete ficou.faseDesde;
  } else {
    delete ficou.fase;
    delete ficou.faseDesde;
  }
  if (delaOriginal.convertidoEm != null) ficou.convertidoEm = delaOriginal.convertidoEm;
  else delete ficou.convertidoEm;
  if (escolha.fase && escolha.doAntigo) {
    herdarFase(ficou, { fase: escolha.fase, ...(escolha.faseDesde ? { faseDesde: escolha.faseDesde } : {}) }, agora);
    if (o.convertidoEm != null && escolha.fase === 'fechado') ficou.convertidoEm = Math.min(ficou.convertidoEm ?? Infinity, o.convertidoEm);
  }
  dados.config = { ...dados.config, naoSaoIguais: (dados.config.naoSaoIguais ?? []).filter((p) => !p.split('|').includes(o.id)) };
  return {
    remocaoCarteira: refDeRemocaoDaCarteira({ nome: nomeAntigo, telefone: telefoneAntigo }, ficou),
    atualId: ficou.id,
    nomeAtual: ficou.nome,
    nomeAntigo,
    etiquetas: ficou.etiquetas.filter((e) => !etiquetasAntes.has(e)).length,
    notas: ficou.notas.filter((n) => !notasAntes.has(n.id)).length,
    lembretes,
    telefone: tinhaTelefone ? 'ja-tinha' : ficou.telefone ? 'herdado' : 'nenhum',
    fase: escolha.texto,
  };
}

/** "Não são a mesma pessoa": o par não é perguntado de novo. */
export function recusarRepetido(dados: DadosCrm, idA: string, idB: string): void {
  const par = chaveDoPar(idA, idB);
  const atual = dados.config.naoSaoIguais ?? [];
  if (!atual.includes(par)) dados.config = { ...dados.config, naoSaoIguais: [...atual, par].slice(-500) };
}

// ── Aviso para o painel juntar o histórico (IndexedDB) ───────────────────────

export const CHAVE_FUSOES = 'vz.fusoes';

export interface FusaoPendente {
  antigo: string;
  atual: string;
  em: number;
}

export const registrarFusaoPendente = (lista: FusaoPendente[] | undefined, f: FusaoPendente): FusaoPendente[] => [...(lista ?? []), f].slice(-200);
