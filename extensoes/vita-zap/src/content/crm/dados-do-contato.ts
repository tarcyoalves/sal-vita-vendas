// Telefone do contato da conversa aberta lido do painel "Dados do contato" do WhatsApp Web.
//
// Contato salvo mostra só o nome; o número fica nesse painel (à direita). Ler é só leitura de dados: para isso o
// código abre o painel (clique no nome do cabeçalho), lê o "+55 ..." e fecha o painel de novo (clique no X dele).
// Nada é escrito nem enviado. Os dois cliques ficam em abrir-conversa.ts (único arquivo que simula clique).

import { telefoneSoDoTexto } from '../../shared/telefone';
import type { LeituraDados, MotivoLeitura } from '../../shared/telefone-auto';
import { abrirPainelDadosDoContato, fecharPainelDadosDoContato } from '../abrir-conversa';
import { esperarAte } from '../dom';
import { nomeDaConversaAberta } from '../execucao';
import { encontrar, existeAlgum } from '../selectors';
import { ignorarCliquesForaPor } from './popover';
import { memorizarTelefone } from './telefone-conhecido';

/** Títulos do painel de grupo/comunidade (que lista participantes). */
const PADRAO_PAINEL_DE_GRUPO = /dados d[oa] (grupo|comunidade)|group info|community info|participantes|participants/i;

/** Tempos (ms) da leitura. Exportado para os testes encurtarem. */
export const TEMPOS_DADOS = { abrir: 3500, ler: 2500 };

/** Elemento "pequeno": o texto dele cabe num telefone. Blocos grandes (o painel inteiro) nunca são lidos como número. */
const MAX_TEXTO_ELEMENTO = 60;

/**
 * 0.7.83: o primeiro elemento do painel cujo conteúdo, limpo das marcas invisíveis, é SÓ um telefone "+DDI ...". Vale o texto do elemento (com ou sem filhos:
 * o número pode estar dentro de span com span, ou ter marcas LRM/RLM, espaços especiais e "~") e também `title`/`aria-label` quando forem só o telefone.
 * Texto com mais coisa junto ("Telefone +55...") não conta.
 */
function telefoneNoPainel(painel: ParentNode): string | null {
  for (const el of painel.querySelectorAll<HTMLElement>('*')) {
    if (/^(script|style|svg|path|title)$/i.test(el.tagName)) continue;
    const texto = el.textContent ?? '';
    if (texto.length <= MAX_TEXTO_ELEMENTO) {
      const t = telefoneSoDoTexto(texto);
      if (t) return t;
    }
    for (const atributo of ['title', 'aria-label']) {
      const t = telefoneSoDoTexto(el.getAttribute(atributo));
      if (t) return t;
    }
  }
  return null;
}

const pareceGrupo = (painel: ParentNode | null): boolean => painel != null && PADRAO_PAINEL_DE_GRUPO.test(painel.textContent ?? '');

/**
 * Painel à direita da conversa. Primeiro pelos seletores conhecidos; se o WhatsApp mudou o HTML, procura entre os
 * "irmãos" da coluna da conversa um bloco que mostre um número no formato +DDI ....
 */
export function painelDeDadosDoContato(): HTMLElement | null {
  const conhecido = encontrar(document, 'painelDadosContato');
  if (conhecido && telefoneNoPainel(conhecido)) return conhecido;
  const principal = encontrar(document, 'painelConversa');
  if (!principal) return conhecido;
  const lateral = encontrar(document, 'colunaEsquerda');
  let no: HTMLElement | null = principal;
  for (let nivel = 0; nivel < 6 && no?.parentElement && no !== document.body; nivel += 1) {
    for (const irmao of Array.from(no.parentElement.children)) {
      if (!(irmao instanceof HTMLElement) || irmao === no || irmao.contains(principal) || (lateral && irmao.contains(lateral))) continue;
      if (telefoneNoPainel(irmao)) return irmao;
    }
    no = no.parentElement;
  }
  return conhecido;
}

/**
 * Telefone que o painel "Dados do contato" mostra agora (se estiver aberto), normalizado; senão null. Painel de GRUPO/comunidade nunca devolve número
 * (ele lista participantes: o número não é da conversa).
 */
export function telefoneDoPainelDeDados(): string | null {
  const painel = painelDeDadosDoContato();
  if (!painel || pareceGrupo(painel)) return null;
  return telefoneNoPainel(painel);
}

/**
 * Abre "Dados do contato" da conversa aberta, lê o número, fecha o painel e diz o que aconteceu (0.7.83: com o MOTIVO quando não deu). Se o painel já
 * estava aberto, só lê e deixa como está. Em grupo não faz nada.
 */
export async function lerDadosDoContato(): Promise<LeituraDados> {
  const falha = (motivo: MotivoLeitura): LeituraDados => ({ telefone: null, motivo });
  const nome = nomeDaConversaAberta();
  const cabecalho = encontrar(document, 'cabecalhoConversa');
  if (!nome || !cabecalho) return falha('sem-conversa');
  if (existeAlgum(cabecalho, 'iconeGrupo')) return falha('grupo');

  const jaAberto = telefoneDoPainelDeDados();
  if (jaAberto) {
    memorizarTelefone(nome, jaAberto);
    return { telefone: jaAberto, motivo: 'ok' };
  }

  // O WhatsApp de 12/2026 põe um botão transparente por cima do nome: só ele abre os Dados. Sem esse botão, o nome (versões antigas).
  const titulo = encontrar(document, 'botaoDadosContato') ?? encontrar(document, 'tituloCabecalho');
  if (!titulo) return falha('sem-conversa');
  ignorarCliquesForaPor(TEMPOS_DADOS.abrir + TEMPOS_DADOS.ler + 2000); // o clique sintético não pode fechar o popover aberto
  abrirPainelDadosDoContato(titulo);
  let telefone: string | null = null;
  let grupo = false;
  let abriuPainel = false;
  try {
    // Para cedo se for painel de grupo (nada a esperar): lista participantes, o número não é desta conversa.
    const lido = await esperarAte<{ grupo: true } | { tel: string }>(() => {
      const painel = painelDeDadosDoContato();
      if (painel) abriuPainel = true;
      if (pareceGrupo(painel)) return { grupo: true as const };
      const t = painel ? telefoneNoPainel(painel) : null;
      return t ? { tel: t } : null;
    }, TEMPOS_DADOS.abrir + TEMPOS_DADOS.ler);
    if (lido && 'tel' in lido) telefone = lido.tel;
    else if (lido) grupo = true;
  } finally {
    const painel = painelDeDadosDoContato();
    const fechar = painel ? encontrar(painel, 'botaoFecharPainel') : null;
    if (fechar) fecharPainelDadosDoContato(fechar);
  }
  if (grupo) return falha('grupo');
  if (telefone && nomeDaConversaAberta() === nome) {
    memorizarTelefone(nome, telefone);
    return { telefone, motivo: 'ok' };
  }
  return falha(abriuPainel ? 'sem-numero' : 'painel-nao-abriu');
}

/** Como antes: só o telefone (ou null). Quem precisa do motivo usa `lerDadosDoContato`. */
export async function lerTelefoneDosDadosDoContato(): Promise<string | null> {
  return (await lerDadosDoContato()).telefone;
}
