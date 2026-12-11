let interromper = false;

export function pararVarredura(): void {
  interromper = true;
}

/**
 * Pedido de pausa também pelo armazenamento da extensão (o painel grava a hora). Não depende da mensagem
 * painel→aba chegar: se ela se perder (extensão atualizada sem recarregar a aba etc.), a pausa vale assim mesmo.
 */
import { lerPausaVarredura } from './crm';

async function pausaPedidaDesde(inicio: number): Promise<boolean> {
  const em = await lerPausaVarredura(); // null: sem pedido, ou contexto inválido (aí vale só a mensagem)
  return em !== null && em >= inicio;
}

// Varredura da lista de conversas — SÓ LEITURA. Não abre conversa, não escreve mensagem.
// Rola a lista com pausas (ritmo calmo) e devolve as linhas lidas; a deduplicação e a
// interpretação das datas acontecem no painel (shared/contatos.ts).

import type { LinhaBruta } from '../shared/contatos';
import { aleatorioEntre, ancestralRolavel, esperar } from './dom';
import { lerLinhasDaVarredura, type EstadoSecaoMensagens } from './extrair';
import { buscar, ErroSeletor, exigir, linhasDaLista } from './lista';
import { encontrar } from './selectors';

const MAX_PASSOS = 400; // ~ alguns milhares de conversas
const MAX_LINHAS = 5000;

export async function varrerLista(termo: string, aoProgredir: (lidas: number, unicas: number) => void): Promise<{ linhas: LinhaBruta[]; avisos: string[] }> {
  interromper = false;
  const inicio = Date.now();
  exigir(encontrar(document, 'painelLateral'), 'lista de conversas');
  await buscar(termo);

  const avisos: string[] = [];
  const todas: LinhaBruta[] = [];
  const nomes = new Set<string>();

  let linhas = linhasDaLista();
  if (linhas.length === 0) {
    // Lista vazia: ou a busca não tem resultado, ou o seletor de linha quebrou. Não dá para
    // distinguir com segurança → para com erro (falha fechada).
    throw new ErroSeletor('linhas da lista de conversas (se a busca realmente não tem resultado, ignore este aviso)');
  }

  if (!linhas.some((el) => encontrar(el, 'tituloLinha'))) {
    // Há linhas, mas nenhuma com nome legível: o seletor do nome quebrou.
    throw new ErroSeletor('nome das conversas nas linhas da lista');
  }

  const rolavel = ancestralRolavel(linhas[0]);
  if (rolavel) rolavel.scrollTop = 0;
  await esperar(600);

  const secaoMensagens: EstadoSecaoMensagens = { posicao: null };
  let tentativasSemMover = 0;
  let chegouAoFim = false;
  for (let passo = 0; passo < MAX_PASSOS; passo += 1) {
    linhas = linhasDaLista();
    // Não corta nas seções: lê também os contatos da agenda. As linhas da seção "Mensagens" vêm marcadas (deMensagem).
    const lidas = lerLinhasDaVarredura(linhas, secaoMensagens);
    for (const l of lidas) {
      todas.push(l);
      nomes.add(l.nome);
    }
    aoProgredir(todas.length, nomes.size);
    if (!interromper && (await pausaPedidaDesde(inicio))) interromper = true;
    if (interromper) {
      avisos.push('Varredura pausada pelo usuário.');
      break;
    }
    if (!rolavel || nomes.size >= MAX_LINHAS) break;

    const antes = rolavel.scrollTop;
    rolavel.scrollTop = antes + Math.max(300, Math.floor(rolavel.clientHeight * 0.8));
    await esperar(aleatorioEntre(700, 1200));

    if (Math.abs(rolavel.scrollTop - antes) < 2) {
      tentativasSemMover += 1;
      // Dá tempo progressivo de o WhatsApp Web carregar o próximo lote assíncrono
      await esperar(1000 + tentativasSemMover * 500);
      rolavel.scrollTop = rolavel.scrollHeight;
      if (tentativasSemMover >= 4) {
        chegouAoFim = rolavel.scrollTop + rolavel.clientHeight >= rolavel.scrollHeight - 20;
        break;
      }
    } else {
      tentativasSemMover = 0;
    }
  }
  if (todas.length > 0 && todas.every((l) => l.rotuloData == null)) {
    avisos.push('Nenhuma data de última mensagem foi reconhecida — todos ficarão fora da campanha. Confira o idioma do WhatsApp (português) e os seletores.');
  }
  const fim = chegouAoFim || (rolavel ? rolavel.scrollTop + rolavel.clientHeight >= rolavel.scrollHeight - 20 : true);
  if (nomes.size >= MAX_LINHAS) avisos.push(`Varredura limitada a ${MAX_LINHAS} contatos únicos.`);
  if (!interromper && !fim && nomes.size < MAX_LINHAS) avisos.push('Atenção: a varredura parou antes do final da lista do WhatsApp. Parte dos contatos pode não ter sido lida.');
  if (rolavel) rolavel.scrollTop = 0;
  return { linhas: todas, avisos };
}