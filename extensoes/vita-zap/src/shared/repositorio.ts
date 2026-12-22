// Interface ÚNICA de acesso aos dados do CRM (contatos, notas, etiquetas, fase, lembretes, último
// contato, respostas rápidas, conversas lidas da lista). Toda a UI (WhatsApp Web, painel lateral,
// service worker) fala só com ela, nunca com chrome.storage.
//
// Hoje a implementação é o RepositorioLocal (chrome.storage.local). Um segundo adaptador, que
// sincroniza com o CRM Lembretes (tasks: phone, notes, tags[], reminderDate, lastContactedAt,
// convertedAt), poderá implementar a mesma interface sem mexer na UI.
//
// Convenções:
// - `RefContato` identifica o contato por id interno, telefone e/ou nome exibido; o repositório
//   resolve (ver crm-contatos.ts) e cria o contato na primeira anotação;
// - telefone sempre normalizado (só dígitos, DDI 55) — ver telefone.ts;
// - nada aqui envia mensagem.

import type { ResumoImportacao } from './crm-importacao';
import type { ResultadoLembrete } from './crm-lembretes';
import type { Colecao } from './crm-store';
import type { ResumoFusao } from './duplicados';
import type { AcaoPendente, ConfigCrm, Contato, Conversa, DadosCrm, Etiqueta, Fase, GrupoEtiqueta, Lembrete, PendenciaEtiquetas, RefContato } from './crm-tipos';
import type { TagDoCrm } from './etiquetas-crm';
import type { AnotacoesAntigas, PrevisaoRecuperacao } from './recuperar-etiquetas';
import type { ResultadoEnvioContato, ResumoAplicarEnvio, ResumoPuxada } from './carteira-contatos';
import type { EntradaCarteira } from './carteira-remoto';
import type { DestinoVinculo, EntradaFunil, EstadoFase, ResumoAplicarFunil } from './crm-contatos';

export type { DestinoVinculo, EntradaFunil, EstadoFase, RefContato, ResumoAplicarFunil };

/** O que mudou no armazenamento (por qualquer parte da extensão). */
export interface EventoRepositorio {
  colecoes: Colecao[];
  /** Chegou um pedido de abrir conversa (ver pedirAbertura). */
  abertura: boolean;
}

export interface ItemVisto {
  ref: RefContato;
  /** Instante estimado da última mensagem da conversa. */
  ultimoContatoEm?: number;
}

export type ModoImportacao = 'mesclar' | 'substituir';

export type ResultadoImportar = { ok: true; resumo: ResumoImportacao } | { ok: false; erro: string };

export interface RepositorioContatos {
  // ── Leitura ──
  /** Tudo (inclusive as conversas lidas da lista) ou só as coleções pedidas (as não pedidas vêm vazias). */
  carregar(colecoes?: readonly Colecao[]): Promise<DadosCrm>;
  listarContatos(): Promise<Contato[]>;
  obterContato(ref: RefContato): Promise<Contato | null>;
  listarLembretes(): Promise<Lembrete[]>;
  listarEtiquetas(): Promise<Etiqueta[]>;

  // ── Contatos ──
  /** Acha ou cria o contato (e grava telefone/nome descobertos). */
  registrarContato(ref: RefContato): Promise<Contato>;
  /** Vincula o contato a outro contato, a um telefone ou a outro nome (juntando registros da mesma pessoa). */
  vincular(contatoId: string, destino: DestinoVinculo): Promise<{ ok: true; contato: Contato } | { ok: false; erro: string }>;
  /** Contatos que a extensão VIU na lista: aprende telefone e último contato dos que já existem (não cria). */
  registrarVistos(itens: ItemVisto[]): Promise<void>;
  registrarUltimoContato(ref: RefContato, em: number): Promise<void>;

  // ── Notas ──
  /** Devolve o erro em texto, ou null se salvou. */
  adicionarNota(ref: RefContato, texto: string): Promise<string | null>;
  editarNota(ref: RefContato, notaId: string, texto: string): Promise<string | null>;
  excluirNota(ref: RefContato, notaId: string): Promise<void>;

  // ── Fase, etiquetas ──
  definirFase(ref: RefContato, fase: Fase | null): Promise<void>;
  /** Volta a fase ao estado anterior (fase, data de entrada e conversão): o "Desfazer" do Funil (0.7.71). */
  restaurarFase(ref: RefContato, antes: EstadoFase): Promise<void>;
  /** Aplica de uma vez o que o CRM respondeu sobre o funil (0.7.72): confirmações, recusas, listagem do servidor, transferências. Uma gravação só. */
  aplicarFunil(entradas: EntradaFunil[]): Promise<ResumoAplicarFunil>;
  /** 0.7.80: o CRM respondeu ao envio da Carteira: aceitos viram a nova foto confirmada; recusados guardam o motivo. Uma gravação só. */
  aplicarEnvioCarteira(resultados: ResultadoEnvioContato[]): Promise<ResumoAplicarEnvio>;
  /** 0.7.80: o que o CRM tem da Carteira (listar) entra nos contatos: etiquetas de cliente, notas, e "saiu da Carteira" limpa só o que veio do CRM. Nunca apaga etiqueta interna. */
  aplicarPuxadaCarteira(entradas: EntradaCarteira[], catalogo: ReadonlyArray<TagDoCrm>, vinculos: Record<string, number> | undefined): Promise<ResumoPuxada>;
  /** 0.7.83: o telefone do lead vinculado vai para o contato sem telefone (origem 'lead'). Devolve quantos guardou. Nunca sobrescreve nem repete número de outro contato. */
  guardarTelefonesDeLeads(itens: Array<{ contatoId: string; telefone: string }>): Promise<number>;
  /** 0.7.96: desvinculou o lead: o telefone que só veio dele (origem 'lead') sai do contato. Devolve se removeu. */
  limparTelefoneDeLead(contatoId: string): Promise<boolean>;
  /** 0.7.80: outro usuário entrou no CRM neste computador: o que o CRM sabia do anterior não vale (as fotos confirmadas e as recusas somem; as marcações ficam e sobem de novo). */
  esquecerCarteira(): Promise<void>;
  /** `crmId`: cria a etiqueta como espelho de uma do CRM Lembretes (0.7.76). */
  /** `grupo` (0.7.83): a aba de etiquetas (só para etiqueta interna; a de cliente fica sempre na aba Cliente). */
  criarEtiqueta(nome: string, cor: string, crmId?: number, grupo?: string): Promise<{ erro: string } | { etiqueta: Etiqueta }>;
  /** 0.7.83: junta o registro ANTIGO ao ATUAL (só por clique do usuário; ver duplicados.ts). Também move o vínculo de lead e avisa o painel para juntar o histórico (IndexedDB). */
  juntarRepetidos(atualId: string, antigoId: string): Promise<{ erro: string } | ResumoFusao>;
  /** 0.7.83: "não são a mesma pessoa": o par não é perguntado de novo. */
  recusarRepetido(idA: string, idB: string): Promise<void>;
  /** 0.7.83: abas de etiquetas. Todas devolvem o erro em texto (ou null). Excluir a aba NÃO apaga etiquetas: elas vão para "Outras". */
  criarGrupoEtiqueta(nome: string): Promise<{ erro: string } | { grupo: GrupoEtiqueta }>;
  renomearGrupoEtiqueta(id: string, nome: string): Promise<string | null>;
  excluirGrupoEtiqueta(id: string): Promise<number>;
  /** Etiqueta INTERNA para outra aba interna (para a aba Cliente é "Tornar de cliente"). */
  moverEtiquetaDeGrupo(etiquetaId: string, grupoId: string): Promise<string | null>;
  /** 0.7.76: põe o catálogo do CRM (tags.list) em dia nas etiquetas locais: renomeou no CRM, vale o nome novo (casa por id). Devolve true se mudou. */
  sincronizarEtiquetasCrm(tags: ReadonlyArray<TagDoCrm>): Promise<boolean>;
  /** 0.7.76: a etiqueta local desta etiqueta do CRM (por id ou nome); cria se não houver. */
  garantirEtiquetaDoCrm(tag: TagDoCrm): Promise<Etiqueta>;
  /** 0.7.76: o que ainda não chegou ao lead do CRM (null limpa). */
  definirPendenciaEtiquetas(ref: RefContato, pendencia: PendenciaEtiquetas | null): Promise<void>;
  alternarEtiqueta(ref: RefContato, etiquetaId: string): Promise<boolean>;
  renomearEtiqueta(etiquetaId: string, nome: string, cor: string): Promise<string | null>;
  excluirEtiqueta(etiquetaId: string): Promise<void>;
  /** 0.7.79: devolve aos contatos as etiquetas de um backup antigo que sumiram (só adiciona; ver recuperar-etiquetas.ts). */
  recuperarEtiquetas(antigas: AnotacoesAntigas): Promise<PrevisaoRecuperacao>;

  // ── Triagem ──
  /** Tira o contato de "Precisa de resposta" até a conversa mudar (a assinatura muda). */
  dispensar(ref: RefContato, assinaturaDaConversa: string): Promise<void>;
  reativar(ref: RefContato): Promise<void>;

  // ── Lembretes ──
  criarLembrete(entrada: { ref: RefContato; venceEm: number | null; rascunho?: string }, agora: Date): Promise<ResultadoLembrete>;
  /** Muda status ("concluido", "disparado") e/ou rascunho. */
  atualizarLembrete(id: string, patch: Partial<Pick<Lembrete, 'status' | 'rascunho' | 'disparadoEm'>>): Promise<void>;
  /** Volta a "pendente" no novo horário. */
  adiarLembrete(id: string, venceEm: number, agora: Date): Promise<void>;
  /** 0.7.97, "Desfazer": devolve o lembrete ao que era antes de Concluir ou Adiar. `false` = não consegui (nada foi desfeito no CRM). */
  restaurarLembrete(antes: Lembrete): Promise<boolean>;
  excluirLembrete(id: string): Promise<void>;

  // ── Respostas rápidas ──
  salvarResposta(entrada: { id?: string; titulo: string; atalho: string; texto: string }): Promise<string | null>;
  excluirResposta(id: string): Promise<void>;

  // ── Estado da tela ──
  /** Conversas lidas da lista do WhatsApp (estado derivado, recalculável). */
  salvarConversas(conversas: Record<string, Conversa>): Promise<void>;
  salvarConfig(config: ConfigCrm): Promise<void>;

  // ── Backup ──
  exportarJson(): Promise<string>;
  importar(texto: string, modo: ModoImportacao): Promise<ResultadoImportar>;

  // ── Abrir conversa (lembrete, painel) ──
  pedirAbertura(acao: Omit<AcaoPendente, 'tipo' | 'ts'>): Promise<void>;
  /** Devolve o pedido pendente (recente) e o apaga; null se não há. */
  consumirAbertura(): Promise<AcaoPendente | null>;

  // ── Mudanças ──
  /** Avisa quando algo mudou no armazenamento (inclusive por outra parte da extensão). Devolve a função que cancela. */
  aoMudar(cb: (e: EventoRepositorio) => void): () => void;
}
