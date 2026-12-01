// Motor do "Conferir nas conversas" (0.7.67), sem React.
//
// Para cada contato da lista, abre a conversa pelo MESMO pedido de leitura do follow-up e do "Pedir à IA" (`lerConversa`: só
// leitura, identidade estrita, só conversa individual) e responde UMA pergunta: existe ALGUMA mensagem enviada por nós entre as
// mensagens que a leitura devolve (as últimas 40 carregadas; nenhuma rolagem extra, nenhum histórico infinito)?
//
// O que este arquivo NUNCA faz: digitar, colar, limpar a caixa de mensagem, anexar ou enviar. Ele só conhece o pedido
// `lerConversa`; tests/conferir-conversas.test.ts trava isso (espião em `pedir` + varredura do código-fonte).
// Falha ao abrir / identidade divergente / grupo: o contato fica como estava, com aviso. Erro geral (seletor, WhatsApp fora, ocupado): para a rodada.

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

/** Pausa humana entre conversas: a MESMA do follow-up (1,5 a 4 s). */
export const pausaEntreConversas = (aleatorio: () => number): number => 1500 + Math.floor(aleatorio() * 2500);

export async function conferirConversas(d: DependenciasConferir, contatos: ReadonlyArray<{ chave: string; nome: string }>, opcoes: OpcoesConferir = {}): Promise<ResumoConferencia> {
  const alvo = contatos.slice(0, LIMITE_CONFERENCIA);
  const resumo: ResumoConferencia = { conferidas: 0, comMensagemMinha: 0, semMensagemMinha: 0, falhas: [], parou: false, aviso: null, restantes: Math.max(0, contatos.length - alvo.length) };

  for (const [i, c] of alvo.entries()) {
    if (opcoes.parar?.()) {
      resumo.parou = true;
      break;
    }
    opcoes.aoProgredir?.(i + 1, alvo.length, c.nome);
    let r: RespostaConteudo;
    try {
      r = await d.pedir({ tipo: 'lerConversa', nome: c.nome }, true);
    } catch (e) {
      r = { ok: false, codigo: 'interno', erro: e instanceof Error ? e.message : String(e) };
    }
    if (!r.ok) {
      if (ERROS_GERAIS.has(r.codigo)) {
        resumo.aviso = r.erro;
        resumo.parou = true;
        break;
      }
      // Identidade não confere, grupo, nome repetido, não achei: o contato fica como estava.
      resumo.falhas.push({ nome: c.nome, motivo: r.erro });
    } else {
      const mensagens = r.mensagens ?? [];
      const minha = mensagens.some((m) => m.de === 'eu');
      if (!minha && mensagens.length === 0) {
        // Nenhuma mensagem carregada: não dá para afirmar "nenhuma mensagem sua" (o histórico pode não ter carregado). Fica como estava.
        resumo.falhas.push({ nome: c.nome, motivo: 'a conversa abriu, mas nenhuma mensagem foi carregada para conferir' });
      } else {
        const sinal: ConversaMinha = { chave: c.chave, temMensagemMinha: minha, conferidoEm: d.agora().toISOString() };
        await salvarConversasMinhas(d.db, [sinal]);
        resumo.conferidas += 1;
        if (minha) resumo.comMensagemMinha += 1;
        else resumo.semMensagemMinha += 1;
      }
    }
    if (i < alvo.length - 1) await d.esperar(pausaEntreConversas(d.aleatorio));
  }
  return resumo;
}
