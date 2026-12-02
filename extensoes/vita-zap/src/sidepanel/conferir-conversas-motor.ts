// Motor do "Conferir nas conversas" (0.7.67), sem React.
//
// Para cada contato da lista, abre a conversa pelo MESMO pedido de leitura do follow-up e do "Pedir à IA" (`lerConversa`: só
// leitura, identidade estrita, só conversa individual) e responde UMA pergunta: existe ALGUMA mensagem enviada por nós entre as
// mensagens que a leitura devolve (as últimas 40 carregadas; nenhuma rolagem extra, nenhum histórico infinito)?
//
// O que este arquivo NUNCA faz: digitar, colar, limpar a caixa de mensagem, anexar ou enviar. Ele só conhece o pedido
// `lerConversa`; tests/conferir-conversas.test.ts trava isso (espião em `pedir` + varredura do código-fonte).
// Falha ao abrir / identidade divergente / grupo: o contato fica como estava, com aviso. Erro geral (seletor, WhatsApp fora, ocupado): para a rodada.
//
// 0.7.76: (a) a leitura pede `conferir: true`: o content script espera até mais 3 s as mensagens aparecerem e PARA na primeira mensagem nossa;
// (b) a pausa entre conversas é de 0,8 a 2 s (a do follow-up continua 1,5 a 4 s); (c) conversa que abriu sem nenhuma mensagem é tentada
// mais UMA vez no fim da rodada, e só então vira "não consegui ler esta conversa"; (d) `limite` por rodada (40 manual, 60 automática).

import { type Banco, salvarConversasMinhas } from '../shared/banco';
import { LIMITE_CONFERENCIA, type ConversaMinha } from '../shared/conversa-minha';
import type { CodigoErro, PedidoConteudo, RespostaConteudo } from '../shared/mensagens';

/** Erros que indicam problema GERAL (não do contato): a rodada para. */
const ERROS_GERAIS: ReadonlySet<CodigoErro> = new Set<CodigoErro>(['seletor', 'nao_pronto', 'ocupado', 'interno']);

export interface DependenciasConferir {
  db: Banco;
  pedir: (pedido: PedidoConteudo, trazerParaFrente?: boolean) => Promise<RespostaConteudo>;
  agora: () => Date;
  aleatorio: () => number;
  esperar: (ms: number) => Promise<void>;
}

export interface OpcoesConferir {
  /** Máximo de conversas desta rodada (padrão: `LIMITE_CONFERENCIA`, 40; a conferência automática usa 60). */
  limite?: number;
  /** O atendente pediu para parar (olhado antes de cada conversa). */
  parar?: () => boolean;
  /** "3 de 6" + nome. */
  aoProgredir?: (feitos: number, total: number, nome: string) => void;
}

export interface ResumoConferencia {
  /** Quantas conversas foram abertas e lidas com sucesso (viraram sinal gravado). */
  conferidas: number;
  /** Destas, quantas têm mensagem nossa. */
  comMensagemMinha: number;
  semMensagemMinha: number;
  /** Contatos que ficaram como estavam, com o motivo. */
  falhas: Array<{ nome: string; motivo: string }>;
  /** A rodada parou antes do fim (Parar ou erro geral). */
  parou: boolean;
  /** Aviso geral (WhatsApp fora do ar, seletor quebrado...). */
  aviso: string | null;
  /** Havia mais contatos que o limite da rodada: quantos ficaram para a próxima. */
  restantes: number;
}

/** Pausa humana entre conversas DA CONFERÊNCIA (0.7.76): 0,8 a 2 s. O follow-up e as demais leituras seguem com 1,5 a 4 s. */
export const PAUSA_CONFERENCIA_MIN_MS = 800;
export const PAUSA_CONFERENCIA_MAX_MS = 2000;
export const pausaEntreConversas = (aleatorio: () => number): number => PAUSA_CONFERENCIA_MIN_MS + Math.floor(aleatorio() * (PAUSA_CONFERENCIA_MAX_MS - PAUSA_CONFERENCIA_MIN_MS));

/** A conversa abriu, mas nenhuma mensagem foi lida nem na segunda tentativa. */
export const MOTIVO_NAO_LEU = 'não consegui ler esta conversa (abra e role um pouco para cima, depois confira de novo)';

type Leitura = { r: 'conferida'; minha: boolean } | { r: 'vazia' } | { r: 'falha'; motivo: string } | { r: 'geral'; aviso: string };

async function lerUma(d: DependenciasConferir, nome: string): Promise<Leitura & { mensagens?: number }> {
  let r: RespostaConteudo;
  try {
    r = await d.pedir({ tipo: 'lerConversa', nome, conferir: true }, true);
  } catch (e) {
    r = { ok: false, codigo: 'interno', erro: e instanceof Error ? e.message : String(e) };
  }
  if (!r.ok) return ERROS_GERAIS.has(r.codigo) ? { r: 'geral', aviso: r.erro } : { r: 'falha', motivo: r.erro }; // identidade, grupo, nome repetido, não achei
  const mensagens = r.mensagens ?? [];
  if (mensagens.length === 0) return { r: 'vazia' }; // não dá para afirmar "nenhuma mensagem sua": o histórico pode não ter carregado
  return { r: 'conferida', minha: mensagens.some((m) => m.de === 'eu') };
}

export async function conferirConversas(d: DependenciasConferir, contatos: ReadonlyArray<{ chave: string; nome: string }>, opcoes: OpcoesConferir = {}): Promise<ResumoConferencia> {
  const alvo = contatos.slice(0, opcoes.limite ?? LIMITE_CONFERENCIA);
  const resumo: ResumoConferencia = { conferidas: 0, comMensagemMinha: 0, semMensagemMinha: 0, falhas: [], parou: false, aviso: null, restantes: Math.max(0, contatos.length - alvo.length) };
  const vazias: Array<{ chave: string; nome: string }> = [];

  /** Trata uma leitura. Devolve false se a rodada deve parar (erro geral). */
  const tratar = async (c: { chave: string; nome: string }, l: Leitura, segunda: boolean): Promise<boolean> => {
    if (l.r === 'geral') {
      resumo.aviso = l.aviso;
      resumo.parou = true;
      return false;
    }
    if (l.r === 'falha') resumo.falhas.push({ nome: c.nome, motivo: l.motivo });
    else if (l.r === 'vazia') {
      if (segunda) resumo.falhas.push({ nome: c.nome, motivo: MOTIVO_NAO_LEU });
      else vazias.push(c);
    } else {
      const sinal: ConversaMinha = { chave: c.chave, temMensagemMinha: l.minha, conferidoEm: d.agora().toISOString() };
      await salvarConversasMinhas(d.db, [sinal]);
      resumo.conferidas += 1;
      if (l.minha) resumo.comMensagemMinha += 1;
      else resumo.semMensagemMinha += 1;
    }
    return true;
  };

  for (const [i, c] of alvo.entries()) {
    if (opcoes.parar?.()) {
      resumo.parou = true;
      break;
    }
    opcoes.aoProgredir?.(i + 1, alvo.length, c.nome);
    if (!(await tratar(c, await lerUma(d, c.nome), false))) break;
    if (i < alvo.length - 1 || vazias.length > 0) await d.esperar(pausaEntreConversas(d.aleatorio));
  }

  // Segunda chance (0.7.76): as conversas que abriram sem nenhuma mensagem são tentadas mais UMA vez, no fim da rodada.
  if (!resumo.parou) {
    for (const [i, c] of vazias.entries()) {
      if (opcoes.parar?.()) {
        resumo.parou = true;
        resumo.falhas.push(...vazias.slice(i).map((v) => ({ nome: v.nome, motivo: MOTIVO_NAO_LEU })));
        break;
      }
      opcoes.aoProgredir?.(alvo.length, alvo.length, c.nome);
      if (!(await tratar(c, await lerUma(d, c.nome), true))) {
        resumo.falhas.push(...vazias.slice(i).map((v) => ({ nome: v.nome, motivo: MOTIVO_NAO_LEU })));
        break;
      }
      if (i < vazias.length - 1) await d.esperar(pausaEntreConversas(d.aleatorio));
    }
  } else if (vazias.length > 0) {
    // Parou antes da segunda chance: elas ficam como estavam, com o mesmo motivo.
    resumo.falhas.push(...vazias.map((v) => ({ nome: v.nome, motivo: MOTIVO_NAO_LEU })));
  }
  return resumo;
}

/**
 * Uma linha para depois da conferência automática: "Conferidas 39 conversas: 38 com mensagem sua (entraram), 1 não deu para ler."
 * Parte zerada some; "sem mensagem sua" = ficaram fora; parada a pedido ou por erro vai no fim.
 */
export function resumoDaConferencia(r: Pick<ResumoConferencia, 'conferidas' | 'comMensagemMinha' | 'semMensagemMinha' | 'falhas' | 'parou' | 'aviso' | 'restantes'>): string {
  const total = r.conferidas + r.falhas.length;
  const partes: string[] = [];
  if (r.comMensagemMinha > 0) partes.push(`${r.comMensagemMinha} com mensagem sua (entraram)`);
  if (r.semMensagemMinha > 0) partes.push(`${r.semMensagemMinha} sem mensagem sua (ficaram fora)`);
  if (r.falhas.length > 0) partes.push(`${r.falhas.length} não deu para ler`);
  let frase = total === 0 ? 'Nenhuma conversa conferida' : `${total === 1 ? 'Conferida 1 conversa' : `Conferidas ${total} conversas`}${partes.length > 0 ? `: ${partes.join(', ')}` : ''}`;
  frase += '.';
  if (r.parou) frase += r.aviso ? ` Parei: ${r.aviso}` : ' Parei a pedido seu.';
  return frase;
}
