// Prévia da última mensagem SEM nomes de ícone (0.7.81). O WhatsApp põe o nome do ícone em <svg><title> ou data-icon
// ("wds-ic-read", "ic-keyboard-voice-filled"...). Ler isso como texto mostrava "wds-ic-read" na lista própria.
// Regras puras: nada de DOM.

/** Nome de ícone do WhatsApp (com ou sem o prefixo "wds-"): `wds-ic-read`, `ic-keyboard-voice-filled`, `msg-dblcheck`... */
const TOKEN_ICONE = /\b(?:wds-)?ic-[a-z0-9]+(?:-[a-z0-9]+)*\b/gi;

/** Ícones de status (lida/entregue/enviada/relógio): sem texto. */
const STATUS = /(read|dblcheck|check|delivered|sent|pending|msg-time|status|tail|forward|star)/i;

const ROTULOS: Array<[RegExp, string]> = [
  [/disappearing/i, 'Mensagens temporárias'],
  [/(voice|audio|ptt|mic|microphone)/i, 'Áudio'],
  [/(sticker)/i, 'Figurinha'],
  [/(video|gif)/i, 'Vídeo'],
  [/(image|photo|camera|picture)/i, 'Foto'],
  [/(document|doc|file|pdf|attach)/i, 'Documento'],
  [/(location|pin)/i, 'Localização'],
  [/(contact|vcard)/i, 'Contato'],
];

/** Rótulo curto em português para um nome de ícone; '' para ícone de status; null se desconhecido. */
export function rotuloDeIcone(nome: string): string | null {
  const n = nome.trim();
  if (n === '') return null;
  for (const [re, rot] of ROTULOS) if (re.test(n)) return rot;
  if (STATUS.test(n)) return '';
  return null;
}

/** O texto é só um nome de ícone (ou vários)? */
export function ehNomeDeIcone(texto: string): boolean {
  const t = texto.trim();
  if (t === '') return false;
  return t.replace(TOKEN_ICONE, '').trim() === '';
}

/**
 * Limpa uma prévia já gravada ou recém-lida: tira os nomes de ícone. Se sobrar texto, é ele; se não sobrar, o rótulo do primeiro
 * ícone reconhecido (Áudio, Foto...) ou ''. Nunca devolve "wds-ic-…" nem "ic-…".
 */
export function limparPreviaDeIcones(texto: string | null | undefined): string {
  if (!texto) return '';
  const tokens = texto.match(TOKEN_ICONE) ?? [];
  if (tokens.length === 0) return texto;
  const resto = texto.replace(TOKEN_ICONE, ' ').replace(/\s+/g, ' ').trim();
  if (resto !== '') return resto;
  for (const t of tokens) {
    const r = rotuloDeIcone(t);
    if (r) return r;
  }
  return '';
}
