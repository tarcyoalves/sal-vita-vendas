// ÚNICO módulo que fala com chrome.downloads (v0.7.69), como o RepositorioLocal é o único que fala com chrome.storage.
// O teste tests/backup-automatico-arquitetura.test.ts reprova o build se outro arquivo usar chrome.downloads.
//
// Como o arquivo é gerado no MV3: o service worker NÃO tem URL.createObjectURL, e uma URL "data:" com o backup inteiro passa do
// limite de tamanho de URL do Chrome (2 MB) assim que o histórico cresce. O painel lateral é uma página comum (tem DOM e
// Blob): ele monta o Blob, cria a URL, entrega ao chrome.downloads.download e só solta a URL depois que o Chrome terminou.

const ESPERA_MAXIMA_MS = 60_000;
const PASSO_MS = 250;

const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Grava `json` em Downloads/`nomeDoArquivo` (subpasta permitida, sobrescreve o arquivo de mesmo nome, sem janela de "salvar como").
 * Só resolve quando o Chrome confirmou o arquivo gravado; rejeita com uma frase em português se não deu.
 */
export async function baixarArquivoJson(nomeDoArquivo: string, json: string): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.downloads?.download) {
    throw new Error('o Chrome não liberou a permissão de downloads para o Vita Zap (recarregue a extensão e aceite o pedido de permissão)');
  }
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  try {
    const id = await chrome.downloads.download({ url, filename: nomeDoArquivo, conflictAction: 'overwrite', saveAs: false });
    if (typeof id !== 'number') throw new Error('o Chrome não aceitou o download');
    const limite = Date.now() + ESPERA_MAXIMA_MS;
    for (;;) {
      const [item] = await chrome.downloads.search({ id });
      if (item?.state === 'complete') return;
      if (item?.state === 'interrupted') throw new Error(`o Chrome interrompeu o download (${item.error ?? 'motivo desconhecido'})`);
      if (Date.now() > limite) throw new Error('o Chrome não confirmou que gravou o arquivo (confira se ele está pedindo onde salvar)');
      await dormir(PASSO_MS);
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}
