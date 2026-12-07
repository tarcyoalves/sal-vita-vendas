// Retrato ANÔNIMO da estrutura do WhatsApp Web (0.7.81), para o suporte reconstruir a página sem ver nada de ninguém.
// Sai SÓ a estrutura: tags e atributos de estrutura (role, aria-label conhecido, data-testid, data-icon, data-id, data-tab...). Classes não.
// Todo texto vira "[txt:N]" (N = comprimento). Em data-id/aria-label os dígitos viram 0 e o que não é palavra de interface vira "x". Nenhum nome,
// número, texto de mensagem nem mídia (src/href/style) entra. SÓ LEITURA.

import { encontrar, encontrarTodos } from './selectors';
import { linhasDaLista } from './lista';
import { painelDeDadosDoContato } from './crm/dados-do-contato';
import { telefoneSoDoTexto } from '../shared/telefone';

export const VERSAO_RETRATO = 1;
const MAX_NOS = 4000;

/** Atributos de estrutura que podem sair (o valor passa por `valorSeguro`). `title` só sai como "[txt:N]". */
const ATRIBUTOS = ['role', 'aria-label', 'data-testid', 'data-icon', 'data-id', 'data-tab', 'dir', 'contenteditable', 'aria-selected', 'type', 'tabindex'];

/** Palavras de interface do WhatsApp que podem ficar num aria-label. Qualquer outra palavra (nome de pessoa, texto) apaga o rótulo inteiro. */
const VOCABULARIO = new Set(
  `pesquisar ou começar uma nova conversa mensagem de voz lista conversas conversa não lida lidas lido mensagens anexar emoji emojis fechar menu mais opções
  programar digite caixa texto perfil foto status ligar vídeo chamada buscar na pesquisa dados do contato grupo comunidade arquivadas arquivada favoritas todas filtrar
  responder encaminhar reagir apagar copiar fixar abrir voltar cancelar confirmar sim ok atalhos configurações sair novo nova chat gif adesivos figurinhas documento
  câmera galeria contato enquete evento rolar para baixo cima ir início fim search new message voice list unread read attach close more options type a
  chats archived status calls settings profile photo video call group community media search-results`
    .split(/\s+/)
    .filter(Boolean),
);

const semAcento = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const VOCAB_SEM_ACENTO = new Set([...VOCABULARIO].map(semAcento));

/** 0.7.83: texto que é SÓ um telefone ("+55 84 99999-0000") sai com a forma e os dígitos viram 0 ("[fone:+00 00 00000-0000]"): o suporte vê o formato, nunca o número. */
function formaDeTelefone(t: string): string | null {
  return telefoneSoDoTexto(t) ? `[fone:${t.replace(/\d/g, '0').replace(/[^+0\s().-]/g, 'x')}]` : null;
}

export const textoAnonimo = (n: number): string => `[txt:${n}]`;

/** aria-label: dígitos viram 0; só fica se TODAS as palavras são de interface. */
function rotuloSeguro(v: string): string {
  const palavras = semAcento(v).split(/[^a-z]+/).filter(Boolean);
  if (palavras.length > 0 && palavras.every((p) => VOCAB_SEM_ACENTO.has(p))) return v.replace(/\d/g, '0');
  return textoAnonimo(v.length);
}

/** data-id ("true_5584999990000@c.us_3EB0AB12"): só a forma. Mantém true/false e o domínio (c.us, g.us...); o resto vira 0/x do mesmo tamanho. */
function idSeguro(v: string): string {
  return v
    .split('_')
    .map((t) => {
      if (t === 'true' || t === 'false') return t;
      const arroba = t.indexOf('@');
      if (arroba >= 0) return `${t.slice(0, arroba).replace(/[A-Za-z0-9]/g, (c) => (/\d/.test(c) ? '0' : 'x'))}${t.slice(arroba).replace(/\d/g, '0')}`;
      return t.replace(/[A-Za-z0-9]/g, (c) => (/\d/.test(c) ? '0' : 'x'));
    })
    .join('_');
}

function valorSeguro(attr: string, v: string): string {
  if (attr === 'aria-label') return rotuloSeguro(v);
  if (attr === 'data-id') return idSeguro(v);
  // Nomes de teste e de ícone são constantes da interface; se trouxerem um identificador longo (hash, número), só a forma sai.
  if (attr === 'data-testid' || attr === 'data-icon') return v.replace(/[A-Za-z0-9]{8,}/g, (t) => (/\d/.test(t) ? t.replace(/[A-Za-z0-9]/g, (c) => (/\d/.test(c) ? '0' : 'x')) : t)).replace(/\d/g, '0');
  if (['tabindex', 'data-tab', 'type', 'dir', 'role', 'contenteditable', 'aria-selected'].includes(attr)) return /^[a-z0-9_-]{0,20}$/i.test(v) ? v : textoAnonimo(v.length);
  return textoAnonimo(v.length);
}

export interface NoRetrato {
  t: string;
  a?: Record<string, string>;
  /** Filhos (elementos e textos anônimos "[txt:N]"). */
  c?: Array<NoRetrato | string>;
}

function serializar(el: Element, contador: { n: number }): NoRetrato | null {
  if (contador.n >= MAX_NOS) return null;
  contador.n += 1;
  const tag = el.tagName.toLowerCase();
  const no: NoRetrato = { t: tag };
  const a: Record<string, string> = {};
  for (const nome of ATRIBUTOS) {
    const v = el.getAttribute(nome);
    if (v != null) a[nome] = valorSeguro(nome, v);
  }
  const titulo = el.getAttribute('title');
  if (titulo != null && tag !== 'svg') a.title = formaDeTelefone(titulo) ?? textoAnonimo(titulo.length);
  if (Object.keys(a).length > 0) no.a = a;
  const filhos: Array<NoRetrato | string> = [];
  for (const f of el.childNodes) {
    if (f.nodeType === 3) {
      const t = (f.textContent ?? '').trim();
      if (t) filhos.push(formaDeTelefone(t) ?? textoAnonimo(t.length));
    } else if (f.nodeType === 1) {
      const ftag = (f as Element).tagName.toLowerCase();
      if (ftag === 'script' || ftag === 'style' || ftag === 'img' || ftag === 'video' || ftag === 'audio' || ftag === 'canvas') {
        filhos.push({ t: ftag }); // mídia: só a existência da tag
        continue;
      }
      if (ftag === 'title' && tag === 'svg') {
        filhos.push({ t: 'title', c: [textoAnonimo((f.textContent ?? '').length)] });
        continue;
      }
      const n = serializar(f as Element, contador);
      if (n) filhos.push(n);
    }
  }
  if (filhos.length > 0) no.c = filhos;
  return no;
}

const um = (el: Element | null | undefined, c: { n: number }): NoRetrato | null => (el ? serializar(el, c) : null);

/** O retrato: lista (20 linhas), cabeçalho, rodapé, trecho de mensagens, busca com resultados e gaveta de dados, se abertos. */
export function gerarRetrato(versaoExtensao: string, agora: Date = new Date()): Record<string, unknown> {
  const c = { n: 0 };
  const caixaBusca = encontrar(document, 'caixaBusca');
  const emBusca = caixaBusca != null && ((caixaBusca as HTMLInputElement).value ?? caixaBusca.textContent ?? '').trim() !== '';
  const linhas = linhasDaLista().slice(0, 20).map((l) => serializar(l, c)).filter((n): n is NoRetrato => n != null);
  const painel = encontrar(document, 'painelConversa');
  const msgs = encontrarTodos(document, 'mensagem').slice(-8).map((m) => serializar(m, c)).filter((n): n is NoRetrato => n != null);
  // 0.7.83: a gaveta "Dados do contato" também quando o WhatsApp mudou o HTML e os seletores conhecidos não a acham (o bloco ao lado da conversa que mostra um +DDI).
  const gaveta = encontrar(document, 'painelDadosContato') ?? painelDeDadosDoContato();
  return {
    retratoDeEstrutura: VERSAO_RETRATO,
    extensao: versaoExtensao,
    geradoEm: agora.toISOString().slice(0, 10),
    aviso: 'Só estrutura: todo texto foi trocado por [txt:N]; dígitos de ids viraram 0. Sem nomes, números, mensagens ou mídia.',
    idioma: document.documentElement.lang || '',
    busca: { emUso: emBusca, caixa: um(caixaBusca, c), resultados: emBusca ? linhas : [] },
    lista: emBusca ? [] : linhas,
    cabecalho: um(painel?.querySelector('header'), c),
    rodape: um(painel?.querySelector('footer') ?? encontrar(document, 'caixaMensagem')?.closest('footer'), c),
    mensagens: msgs,
    gaveta: um(gaveta, c),
    nos: c.n,
  };
}
