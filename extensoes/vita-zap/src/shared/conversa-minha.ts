// Sinal persistente "conversa minha conferida" (0.7.67): por contato (chave), se a CONVERSA ABERTA tem alguma mensagem enviada
// por nós. É o que a Prévia grava ao "Conferir nas conversas": a lista de conversas só mostra a última mensagem, e se o cliente
// respondeu por último (ou a última foi apagada) ela não prova que o atendente já falou com o contato.

export interface ConversaMinha {
  chave: string;
  /** Existe ALGUMA mensagem nossa (message-out, inclusive apagada por nós) entre as mensagens lidas da conversa. */
  temMensagemMinha: boolean;
  /** Quando a conversa foi conferida (ISO). */
  conferidoEm: string;
}

/** Um "não achei mensagem sua" só vale por este tempo: depois a conversa pode ter mudado e o contato volta a ser conferível. */
export const DIAS_VALIDADE_CONFERENCIA = 30;

/** Máximo de conversas abertas por rodada de conferência. */
export const LIMITE_CONFERENCIA = 40;

/** Prefixo do motivo "conferido na conversa em DD/MM: nenhuma mensagem sua". */
export const PREFIXO_MOTIVO_CONFERIDO = 'conferido na conversa em ';

/** Máximo de conversas lidas pela conferência AUTOMÁTICA depois da varredura (0.7.76); a manual continua em `LIMITE_CONFERENCIA`. */
export const LIMITE_CONFERENCIA_AUTOMATICA = 60;

/** Começo da parte do motivo de quem entrou só por um sinal extra (junto das demais partes: "contém ...; entrou: tem lead no CRM"). */
export const PARTE_MOTIVO_ENTROU = 'entrou: ';

/** Compat (0.7.67): quem só tem conferência positiva ganha "entrou: conferido na conversa em DD/MM". */
export const PARTE_MOTIVO_CONFERIDA = 'entrou: conferido na conversa';

export function ehConversaMinha(v: unknown): v is ConversaMinha {
  const o = v as Partial<ConversaMinha> | null;
  return typeof o === 'object' && o !== null && typeof o.chave === 'string' && o.chave !== '' && typeof o.temMensagemMinha === 'boolean' && typeof o.conferidoEm === 'string' && Number.isFinite(Date.parse(o.conferidoEm));
}

/** Descarta registros malformados (backup/banco): nunca lança. */
export function normalizarConversasMinhas(v: unknown): ConversaMinha[] {
  if (!Array.isArray(v)) return [];
  return v.filter(ehConversaMinha).map((c) => ({ chave: c.chave, temMensagemMinha: c.temMensagemMinha, conferidoEm: c.conferidoEm }));
}

export function mapaConversasMinhas(lista: ReadonlyArray<ConversaMinha>): Map<string, ConversaMinha> {
  return new Map(lista.map((c) => [c.chave, c]));
}

/** A conferência negativa ainda vale (menos de 30 dias)? */
export function conferenciaNegativaVale(c: ConversaMinha, agora: Date): boolean {
  if (c.temMensagemMinha) return false;
  const idade = agora.getTime() - Date.parse(c.conferidoEm);
  return idade >= 0 ? idade < DIAS_VALIDADE_CONFERENCIA * 86_400_000 : true;
}
