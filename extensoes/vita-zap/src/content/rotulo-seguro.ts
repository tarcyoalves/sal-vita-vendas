// Rótulos de interface do WhatsApp que podem sair em retrato/diagnóstico (0.7.92: extraído de retrato.ts para o envio-humano reaproveitar).
// Qualquer palavra fora do vocabulário (nome de pessoa, texto de mensagem) apaga o rótulo inteiro.

export const textoAnonimo = (n: number): string => `[txt:${n}]`;

/** Palavras de interface do WhatsApp que podem ficar num aria-label. Qualquer outra palavra (nome de pessoa, texto) apaga o rótulo inteiro. */
export const VOCABULARIO = new Set(
  `pesquisar ou começar uma nova conversa mensagem de voz lista conversas conversa não lida lidas lido mensagens anexar emoji emojis fechar menu mais opções
  programar digite caixa texto perfil foto status ligar vídeo chamada buscar na pesquisa dados do contato grupo comunidade arquivadas arquivada favoritas todas filtrar
  responder encaminhar reagir apagar copiar fixar abrir voltar cancelar confirmar sim ok atalhos configurações sair novo nova chat gif adesivos figurinhas figurinha documento
  câmera galeria contato enquete evento rolar para baixo cima ir início fim search new message voice list unread read attach close more options type a
  adicione adicionar legenda visualizacao unica visualização única desfazer refazer girar undo redo rotate baixar download copy recortar crop lapis lápis pencil varinha desenhar draw descartar discard selecao seleção selection desfoque blur hd
  chats archived status calls settings profile photo video call group community media search-results`
    .split(/\s+/)
    .filter(Boolean),
);

export const semAcento = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const VOCAB_SEM_ACENTO = new Set([...VOCABULARIO].map(semAcento));


/** aria-label: dígitos viram 0; só fica se TODAS as palavras são de interface. */
export function rotuloSeguro(v: string): string {
  const palavras = semAcento(v).split(/[^a-z]+/).filter(Boolean);
  if (palavras.length > 0 && palavras.every((p) => VOCAB_SEM_ACENTO.has(p))) return v.replace(/\d/g, '0');
  return textoAnonimo(v.length);
}


/** Nome de ícone de interface ("wds-ic-send-filled", "ic-close"): minúsculas, hífens, sem sequência longa de dígitos. Um nome de pessoa não tem esta forma. */
export const idDeInterface = (v: string): boolean => v.length <= 40 && /^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(v) && !/\d{4,}/.test(v);
