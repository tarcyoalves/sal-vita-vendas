// Protocolo entre o painel lateral e o content script do WhatsApp Web.
//
// Envio manual por padrão: o content script abre a conversa, cola o texto e observa se a mensagem
// saiu; quem aperta Enter é o usuário. O envio automático é OPCIONAL (`envioAutomatico` no pedido
// abrirEColar, desligado por padrão) e vive isolado em content/envio-humano.ts, com reconferência
// imediatamente antes do clique e confirmação depois. Não existe pedido "enviar" avulso.

import type { ArquivoParaColar } from './anexos';
import type { LinhaBruta } from './contatos';

export type PedidoConteudo =
  | { tipo: 'verificar' }
  | { tipo: 'varrer'; termo: string }
  /**
   * `substituirRascunho` só vale no envio MANUAL e só com clique explícito do atendente ("Substituir pelo texto da campanha"):
   * troca o rascunho diferente da caixa pelo texto da campanha. Só escreve na caixa; nunca clica em enviar. Ignorado no automático.
   */
  | { tipo: 'abrirEColar'; nome: string; texto: string; envioAutomatico?: boolean; substituirRascunho?: boolean }
  | { tipo: 'abrirPorTelefone'; telefone: string; nomeDica?: string }
  | { tipo: 'limparCaixa'; texto: string }
  /**
   * 0.7.97: põe o texto na caixa da conversa ABERTA (cotação de frete). Só preenche o campo: quem manda é o atendente. Caixa com rascunho diferente
   * devolve 'rascunho_diferente' sem mexer; `substituirRascunho` só vai depois da confirmação dele, com `conversa` = o nome que o aviso mostrou.
   */
  | { tipo: 'colarNaConversa'; texto: string; substituirRascunho?: boolean; conversa?: string }
  | { tipo: 'pararObservacao' }
  | { tipo: 'pararVarredura' }
  /** Batimento do painel: sem ele por ~45 s o content script não clica no envio automático. */
  | { tipo: 'batimento' }
  /** Abre a conversa e diz se há mensagem NOSSA nova (id fora de `idsAntes`) com exatamente `texto`. Só leitura. */
  | { tipo: 'consultarEnvio'; nome: string; texto: string; idsAntes: string[] | null }
  /**
   * Follow-up: abre a conversa de `nome` (identidade estrita, só individual) e devolve as últimas mensagens lidas.
   * Só leitura: não escreve na caixa nem clica em nada além de abrir a conversa pela busca.
   */
  | {
      tipo: 'lerConversa';
      nome: string;
      /**
       * 0.7.76, só a "Conferir nas conversas": espera até mais 3 s as mensagens aparecerem e PARA de ler na primeira mensagem nossa (lendo do fim
       * para o começo): devolve só as mensagens até ela. Ausente/false = leitura de sempre (as últimas 40).
       */
      conferir?: boolean;
    }
  /**
   * "Buscar telefones dos clientes sem número" (0.7.83), SÓ LEITURA: abre a conversa de `nome` pelo caminho ESTRITO (identidade conferida, só individual),
   * lê o telefone (id das mensagens e, se preciso, o painel "Dados do contato", que é fechado em seguida) e devolve `telefone`. Não digita, não cola e não envia.
   */
  | { tipo: 'lerTelefone'; nome: string }
  /** Diagnóstico (0.7.64): rótulo/ícone/data-testid/título svg dos botões do rodapé, sem texto de mensagem. Volta em `avisos`. */
  | { tipo: 'diagnosticarRodape' }
  /**
   * Autoteste no WhatsApp real (0.7.81), SÓ LEITURA: confere a estrutura da página, lê 10 linhas, ABRE as conversas de `alvos` (até 3) pelo
   * caminho estrito do envio, confere cabeçalho e telefone, os seletores do rodapé (sem digitar) e os selos sobre a prévia, e volta à
   * conversa que estava aberta. Devolve os passos em `passos`.
   */
  | { tipo: 'autoteste'; alvos: Array<{ nome: string; telefone?: string }> }
  /** Retrato ANÔNIMO da estrutura do WhatsApp Web (0.7.81): só tags e atributos de estrutura; todo texto vira [txt:N]. Volta em `retrato`. */
  | { tipo: 'retratoDom' }
  /**
   * Anexo (0.7.65): com o texto JÁ enviado, cola UM arquivo na caixa da conversa aberta (ClipboardEvent), espera a prévia de mídia do
   * WhatsApp (até ~8 s), confere que ela mostra o arquivo e deixa a legenda VAZIA. Manual: a prévia fica aberta para o atendente enviar.
   * Automático: clica no enviar DA PRÉVIA (regras exatas de envio-humano.ts). O desfecho vem em eventos (anexoEnviado/anexoFalhou).
   */
  | { tipo: 'colarAnexo'; nome: string; arquivo: ArquivoParaColar; indice: number; total: number; envioAutomatico?: boolean };

/** Uma mensagem da conversa aberta, como o follow-up a lê. `quando` = ISO (carimbo do WhatsApp, fuso de Fortaleza) ou null. */
export interface MensagemLida {
  de: 'eu' | 'cliente';
  /** Texto (com emoji). Vazio = mídia/figurinha sem legenda. */
  texto: string;
  quando: string | null;
}

export type CodigoErro =
  | 'seletor' // estrutura do WhatsApp Web não reconhecida → falha fechada, pausa tudo
  | 'nao_pronto' // WhatsApp Web não carregado / sem login
  | 'nao_encontrado' // contato não apareceu na busca
  | 'ambiguo' // mais de uma conversa com o mesmo nome
  | 'grupo' // a conversa aberta é grupo/transmissão
  | 'nao_confirmado' // não deu para confirmar que é conversa individual
  | 'cabecalho' // a conversa aberta não é a do contato
  | 'caixa_ocupada' // já havia rascunho na caixa (não sobrescrevemos)
  | 'rascunho_diferente' // a caixa tem texto diferente do que seria colado (nem igual, nem vazia): não mexemos; o atendente decide
  | 'colar_falhou' // o texto não ficou na caixa
  | 'anexo_previa' // anexo: a prévia de mídia não abriu / não mostra o arquivo / já havia uma aberta (nada foi enviado)
  | 'botao_enviar_ausente' // envio automático: sem botão Enviar confiável (nunca cai no microfone)
  | 'ocupado' // outra operação em andamento
  | 'interno';

export type RespostaConteudo =
  | {
      ok: true;
      linhas?: LinhaBruta[];
      avisos?: string[];
      /** abrirPorTelefone: nome da conversa aberta. */
      nome?: string;
      /** abrirEColar: ids das mensagens da conversa antes de colar (para o marcador "em voo"). */
      idsAntes?: string[];
      /** limparCaixa: true só se o texto era exatamente o nosso e foi apagado agora. */
      limpou?: boolean;
      /** consultarEnvio: saiu uma mensagem nossa nova com o texto? */
      situacao?: 'enviado' | 'nao_encontrado';
      /** lerConversa: as últimas mensagens da conversa, da mais antiga para a mais nova. */
      mensagens?: MensagemLida[];
      /** lerConversa: telefone da conversa (dígitos com DDI), lido do id das mensagens ou do título quando é só o número. Ausente = não deu para ler. */
      telefone?: string;
      /** lerTelefone: por que o telefone não veio (painel não abriu, não achou número, grupo...). Só o código. */
      motivoTelefone?: 'ok' | 'sem-conversa' | 'grupo' | 'painel-nao-abriu' | 'sem-numero';
      /** autoteste: os passos feitos na página (ver shared/autoteste.ts). */
      passos?: Array<{ id: number; titulo: string; ok: boolean | 'aviso'; motivo: string }>;
      /** autoteste: nomes citados nos passos (o relatório para copiar troca por "Contato n"). */
      nomesCitados?: string[];
      /** retratoDom: a estrutura anônima. */
      retrato?: unknown;
    }
  | { ok: false; codigo: CodigoErro; erro: string };

/** Pedido da página do WhatsApp ao service worker: abrir o painel lateral (a aba vem pelo pedido gravado na configuração). */
export interface PedidoPainelAberto {
  vz: 'painel';
  aba: 'clientes' | 'dados' | 'lembretes';
}

export function ehPedidoPainelAberto(v: unknown): v is PedidoPainelAberto {
  const x = v as Partial<PedidoPainelAberto> | null;
  return typeof x === 'object' && x !== null && x.vz === 'painel' && (x.aba === 'clientes' || x.aba === 'dados' || x.aba === 'lembretes');
}

/** Eventos espontâneos do content script → painel (chrome.runtime.sendMessage). */
export type EventoConteudo =
  | { tipo: 'vitaZap:envioDetectado'; nome: string; texto: string; textoConfere: boolean }
  /** Envio automático cancelado ANTES do clique (reconferência falhou, sem botão, painel sumiu). Nada foi clicado. */
  | { tipo: 'vitaZap:envioBloqueado'; nome: string; codigo: 'reconferencia_falhou' | 'botao_enviar_ausente' | 'painel_ausente'; motivo: string; limpou: boolean }
  /** Clique feito, mas o detector não viu a mensagem sair em 20 s. Pode ter saído: conferir. */
  | { tipo: 'vitaZap:envioNaoConfirmado'; nome: string; motivo: string }
  /** O WhatsApp abriu "Programar mensagem" em vez de enviar (0.7.64). Nada foi programado; `fechou` = o diálogo foi fechado pelo X. */
  | { tipo: 'vitaZap:abriuProgramar'; nome: string; motivo: string; fechou: boolean }
  /** Anexo de índice `indice` saiu (prévia fechou e a mensagem de mídia apareceu na conversa). */
  | { tipo: 'vitaZap:anexoEnviado'; nome: string; indice: number }
  /** Anexo NÃO confirmado. Nada foi reenviado. `fechou` = a prévia/diálogo foi fechado pelo X. */
  | { tipo: 'vitaZap:anexoFalhou'; nome: string; indice: number; codigo: 'reconferencia_falhou' | 'botao_enviar_ausente' | 'painel_ausente' | 'abriu_programar' | 'envio_nao_confirmado' | 'sem_confirmacao'; motivo: string; fechou: boolean }
  /** O observador desistiu (30 min sem ver a mensagem sair). */
  | { tipo: 'vitaZap:observacaoExpirada'; nome: string }
  | { tipo: 'vitaZap:progressoVarredura'; lidas: number; unicas: number };

export function ehEventoConteudo(v: unknown): v is EventoConteudo {
  if (typeof v !== 'object' || v === null || !('tipo' in v)) return false;
  const tipo = (v as { tipo: unknown }).tipo;
  return (
    tipo === 'vitaZap:envioDetectado' ||
    tipo === 'vitaZap:envioBloqueado' ||
    tipo === 'vitaZap:envioNaoConfirmado' ||
    tipo === 'vitaZap:abriuProgramar' ||
    tipo === 'vitaZap:anexoEnviado' ||
    tipo === 'vitaZap:anexoFalhou' ||
    tipo === 'vitaZap:observacaoExpirada' ||
    tipo === 'vitaZap:progressoVarredura'
  );
}

