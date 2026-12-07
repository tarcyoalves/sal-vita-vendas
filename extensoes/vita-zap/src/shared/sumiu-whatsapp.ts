// "Falei e sumiu do WhatsApp" (0.7.82): a lista de quem já teve conversa e a conversa não aparece mais no WhatsApp Web. Regras PURAS (sem DOM, sem chrome,
// sem banco): a tela só mostra e, no botão, abre a conversa pelo telefone com o que já existe (crm-acoes). Nada é enviado.

import { rotuloDaFase, type DadosCrm, type Fase } from './crm-tipos';
import { acharNoIndice, criarIndice } from './crm-contatos';
import type { ContatoVarrido } from './contatos';
import { resumoDeEtiquetas } from './etiquetas-crm';
import { diasDesdeUltima, saiuDoWhatsapp, temMemoriaDeConversa } from './memoria-contato';
import { normalizarTelefone } from './telefone';

export const EXPLICACAO_SEM_TELEFONE =
  'Não dá para abrir esta conversa: o telefone ainda não foi guardado. Se você abrir a conversa deste cliente (ou ele aparecer numa conferência), o telefone é guardado sozinho. Também dá para digitar o telefone na aba Clientes.';

export interface LinhaSumiu {
  chave: string;
  nome: string;
  /** Última conversa guardada (AAAA-MM-DD) e há quantos dias. */
  ultimaConversa: string;
  dias: number;
  /** A primeira data de conversa guardada, se a memória a tem. */
  primeiraConversa?: string;
  /** ISO da varredura em que se percebeu que a conversa saiu. */
  saiuEm: string;
  etiquetas: Array<{ nome: string; cor: string }>;
  maisEtiquetas: number;
  fase?: Fase;
  faseRotulo?: string;
  telefone?: string;
  /** Pode abrir pelo telefone? Sem telefone, a linha traz a explicação em `explicacao`. */
  podeAbrir: boolean;
  explicacao?: string;
  /** Marcado "Não enviar mais": continua na lista (é memória), mas não entra em campanha. */
  naoEnviar: boolean;
}

export type OrdemSumiu = 'antigo' | 'recente' | 'nome';

/** Quem já teve conversa com data e a conversa saiu do WhatsApp Web. Grupo e "só número" ficam de fora. */
export function listarQuemSaiu(
  contatos: ReadonlyArray<ContatoVarrido>,
  dadosCrm: Pick<DadosCrm, 'contatos'> & Partial<Pick<DadosCrm, 'etiquetas'>> | null,
  naoEnviar: ReadonlySet<string>,
  agora: Date,
  ordem: OrdemSumiu = 'antigo',
): LinhaSumiu[] {
  const indice = dadosCrm ? criarIndice({ conversas: {}, etiquetas: [], lembretes: [], respostas: [], config: { aba: 'todas', diasSemResposta: null, filtroEtiquetas: [] }, ...dadosCrm }) : null;
  const linhas: LinhaSumiu[] = [];
  for (const c of contatos) {
    if (!saiuDoWhatsapp(c) || !temMemoriaDeConversa(c) || c.pareceGrupo || c.soNumero) continue;
    const local = indice ? acharNoIndice(indice, { nome: c.nome }) : undefined;
    const telefone = normalizarTelefone(local?.telefone) ?? undefined;
    const etq = resumoDeEtiquetas(local, dadosCrm?.etiquetas ?? [], 3);
    linhas.push({
      chave: c.chave,
      nome: c.nome,
      ultimaConversa: c.ultimaConversa as string,
      dias: diasDesdeUltima(c, agora) ?? 0,
      ...(c.primeiraConversa ? { primeiraConversa: c.primeiraConversa } : {}),
      saiuEm: c.saiuDoWhatsappEm as string,
      etiquetas: etq.etiquetas,
      maisEtiquetas: etq.mais,
      ...(local?.fase ? { fase: local.fase, faseRotulo: rotuloDaFase(local.fase) } : {}),
      ...(telefone ? { telefone } : {}),
      podeAbrir: telefone != null,
      ...(telefone ? {} : { explicacao: EXPLICACAO_SEM_TELEFONE }),
      naoEnviar: naoEnviar.has(c.chave),
    });
  }
  return ordenarSumiu(linhas, ordem);
}

export function ordenarSumiu(linhas: ReadonlyArray<LinhaSumiu>, ordem: OrdemSumiu): LinhaSumiu[] {
  const porNome = (a: LinhaSumiu, b: LinhaSumiu) => a.nome.localeCompare(b.nome, 'pt-BR');
  const copia = [...linhas];
  if (ordem === 'nome') return copia.sort(porNome);
  // "antigo" = quem faz mais tempo que você falou primeiro (a data do último contato mais antiga).
  return copia.sort((a, b) => (ordem === 'antigo' ? a.ultimaConversa.localeCompare(b.ultimaConversa) : b.ultimaConversa.localeCompare(a.ultimaConversa)) || porNome(a, b));
}

/** "Sem telefone: 3 de 12" para o cabeçalho da lista. */
export function resumoSumiu(linhas: ReadonlyArray<LinhaSumiu>): string {
  if (linhas.length === 0) return 'Ninguém saiu do WhatsApp Web por enquanto.';
  const sem = linhas.filter((l) => !l.podeAbrir).length;
  const base = `${linhas.length} ${linhas.length === 1 ? 'contato já teve conversa e ela saiu' : 'contatos já tiveram conversa e ela saiu'} do WhatsApp Web.`;
  return sem > 0 ? `${base} ${sem} ${sem === 1 ? 'está' : 'estão'} sem telefone guardado.` : base;
}
