// "Buscar telefones dos clientes sem número" (0.7.83): regras PURAS (sem DOM, sem chrome, sem rede). Quem abre as conversas é o content script (pedido `lerTelefone`,
// só leitura) e quem conduz a rodada é sidepanel/buscar-telefones-motor.ts. Aqui: quais contatos entram, como contar o resultado e os textos para o atendente.

import { estadoAtual, qualifica, taskIdDoContato } from './carteira-remoto';
import type { Contato, DadosCrm } from './crm-tipos';
import { rotuloDaFase } from './crm-tipos';
import { TEXTO_MOTIVO_LEITURA, type MotivoLeitura } from './telefone-auto';

export interface AlvoTelefone {
  contatoId: string;
  nome: string;
  /** Por que importa para a Carteira, em português ("fase Negociando", "etiqueta de cliente", "lead vinculado"). */
  porque: string;
}

/** Pausa humana entre uma conversa e outra (ms): 3 a 7 segundos. */
export const PAUSA_TELEFONES_MIN_MS = 3000;
export const PAUSA_TELEFONES_MAX_MS = 7000;
export const pausaEntreTelefones = (aleatorio: () => number): number => PAUSA_TELEFONES_MIN_MS + Math.floor(aleatorio() * (PAUSA_TELEFONES_MAX_MS - PAUSA_TELEFONES_MIN_MS));

/** Teto de conversas por rodada (a rodada é lenta de propósito; passando disso, o resto fica para o próximo clique). */
export const LIMITE_BUSCA_TELEFONES = 60;

function motivoDeImportar(c: Contato, dados: Pick<DadosCrm, 'etiquetas'>, taskId: number | null): string {
  const est = estadoAtual(c, dados, taskId);
  const partes: string[] = [];
  if (est.fase) partes.push(`fase ${rotuloDaFase(est.fase)}`);
  if (est.etiquetas.length > 0) partes.push('etiqueta de cliente');
  if (est.taskId != null) partes.push('lead vinculado');
  return partes.join(', ');
}

/**
 * Os contatos que IMPORTAM para a Carteira (fase, etiqueta de cliente ou lead vinculado) e ainda não têm telefone. Só etiqueta interna não entra. Os mais
 * recentes primeiro.
 */
export function alvosSemTelefone(dados: Pick<DadosCrm, 'contatos' | 'etiquetas'>, vinculos: Record<string, number> | undefined): AlvoTelefone[] {
  const saida: Array<AlvoTelefone & { ordem: number }> = [];
  for (const c of Object.values(dados.contatos)) {
    if (c.telefone || c.nome.trim() === '') continue;
    const taskId = taskIdDoContato(c, vinculos);
    if (!qualifica(estadoAtual(c, dados, taskId))) continue;
    saida.push({ contatoId: c.id, nome: c.nome, porque: motivoDeImportar(c, dados, taskId), ordem: c.ultimoContatoEm ?? c.atualizadoEm });
  }
  return saida.sort((a, b) => b.ordem - a.ordem || a.nome.localeCompare(b.nome, 'pt-BR')).map(({ ordem: _o, ...a }) => a);
}

export interface ResumoBuscaTelefones {
  /** Telefones lidos e guardados. */
  achados: number;
  /** O contato já tinha ganhado telefone no meio da rodada. */
  jaTinham: number;
  /** Não há conversa com esse nome no WhatsApp Web. */
  semConversa: Array<{ nome: string }>;
  /** Abriu (ou não pôde abrir com certeza) e não deu para ler o número, ou o número é de outro contato. */
  naoEncontrados: Array<{ nome: string; motivo: string }>;
  /** Erro inesperado (WhatsApp fora do ar, tela mudou). */
  falhas: Array<{ nome: string; motivo: string }>;
  /** A rodada parou antes do fim (Parar ou erro geral). */
  parou: boolean;
  aviso: string | null;
  /** Havia mais contatos que o limite da rodada. */
  restantes: number;
}

export const resumoVazioDeBuscaTelefones = (): ResumoBuscaTelefones => ({ achados: 0, jaTinham: 0, semConversa: [], naoEncontrados: [], falhas: [], parou: false, aviso: null, restantes: 0 });

export const textoMotivoLeitura = (m: MotivoLeitura | undefined): string => TEXTO_MOTIVO_LEITURA[m ?? 'sem-numero'];

const plural = (n: number, um: string, varios: string): string => `${n} ${n === 1 ? um : varios}`;

/** "Achei 8 telefones. 2 sem conversa no WhatsApp Web, 1 não deu para ter certeza." Parte zerada some. */
export function textoResumoBuscaTelefones(r: ResumoBuscaTelefones): string {
  const partes: string[] = [];
  partes.push(r.achados > 0 ? `Achei ${plural(r.achados, 'telefone', 'telefones')}` : 'Nenhum telefone novo');
  if (r.semConversa.length > 0) partes.push(`${r.semConversa.length} sem conversa no WhatsApp Web`);
  if (r.naoEncontrados.length > 0) partes.push(`${r.naoEncontrados.length} não encontrado${r.naoEncontrados.length === 1 ? '' : 's'} com certeza`);
  if (r.falhas.length > 0) partes.push(plural(r.falhas.length, 'falha', 'falhas'));
  let t = `${partes[0]}${partes.length > 1 ? `. ${partes.slice(1).join(', ')}` : ''}.`;
  if (r.parou) t += r.aviso ? ` Parei: ${r.aviso}` : ' Parei a pedido seu.';
  if (r.restantes > 0) t += ` ${plural(r.restantes, 'contato ficou', 'contatos ficaram')} para a próxima rodada.`;
  return t;
}
