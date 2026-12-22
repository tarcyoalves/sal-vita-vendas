// RepositorioLocal: a implementação do RepositorioContatos em chrome.storage.local.
// É o ÚNICO arquivo da extensão que toca em chrome.storage (tests/arquitetura-repositorio.test.ts
// garante). Uma chave por coleção (vz.*); as mutações são serializadas (uma de cada vez) e só
// regravam as coleções que de fato mudaram.

import { CHAVE_PARAR_VARREDURA } from './constantes';
import { CHAVE_FUSOES, juntarRepetidos as opJuntarRepetidos, recusarRepetido as opRecusarRepetido, registrarFusaoPendente, type FusaoPendente, type ResumoFusao } from './duplicados';
import { criarGrupo as opCriarGrupo, excluirGrupo as opExcluirGrupo, moverEtiqueta as opMoverEtiqueta, renomearGrupo as opRenomearGrupo } from './grupos-etiqueta';
import { aplicarEnvioCarteira, aplicarPuxadaCarteira, aplicarTelefonesDeLeads, removerTelefoneDeLead, type ResultadoEnvioContato, type ResumoAplicarEnvio, type ResumoPuxada } from './carteira-contatos';
import type { EntradaCarteira } from './carteira-remoto';
import {
  acharContato,
  adicionarNota as opAdicionarNota,
  alternarEtiqueta as opAlternarEtiqueta,
  aplicarFunil as opAplicarFunil,
  atualizarSeExistir,
  criarEtiqueta as opCriarEtiqueta,
  definirFase as opDefinirFase,
  restaurarFase as opRestaurarFase,
  dispensarContato,
  editarNota as opEditarNota,
  excluirEtiqueta as opExcluirEtiqueta,
  excluirNota as opExcluirNota,
  garantirContato,
  reativarContato,
  registrarUltimoContatoEm,
  renomearEtiqueta as opRenomearEtiqueta,
  telefoneDaRef,
  validarNota,
  vincularContato,
  type EntradaFunil,
  type EstadoFase,
  type ResumoAplicarFunil,
} from './crm-contatos';
import { exportarJson, lerImportacao, mesclarDados, substituirDados } from './crm-importacao';
import { adiarLembrete, criarLembrete as opCriarLembrete, type ResultadoLembrete } from './crm-lembretes';
import { excluirResposta as opExcluirResposta, MODELOS_INICIAIS, salvarResposta as opSalvarResposta } from './crm-modelos';
import { CHAVE_ACAO_PENDENTE, CHAVES, COLECOES, CONFIG_PADRAO, dadosVazios, ehAcaoPendente, novoId, sanearDados, type Colecao } from './crm-store';
import type { AcaoPendente, ConfigCrm, Contato, Conversa, DadosCrm, Etiqueta, Fase, GrupoEtiqueta, Lembrete, PendenciaEtiquetas, RefContato } from './crm-tipos';
import { aplicarRecuperacao, type AnotacoesAntigas, type PrevisaoRecuperacao } from './recuperar-etiquetas';
import { garantirEtiquetaDoCrm, sincronizarCatalogo, type TagDoCrm } from './etiquetas-crm';
import { CHAVES_CRM, PREFIXO_CHAVES_CRM } from './crm-remoto';
import { entrarNaFilaDeRemocao, type RemocaoPendente } from './remocao-carteira';
import { criarProxyLeads } from './crm-transporte';
import { mesclarAtividade, normalizarEstadoAtividade } from './atividade';
import { mesclarTransporte, normalizarEstadoTransporte } from './transporte-base';
import { CHAVE_ATIVIDADE, CHAVE_TRANSPORTE, lerAtividade, lerTransporte, registrarAtividade } from './zap-extras';
import type { ArmazemChaves, LeadsCRM } from './leads';
import { criarRepositorioCRM, type RepositorioComCrm } from './repositorio-crm';
import type { DestinoVinculo, EventoRepositorio, ItemVisto, ModoImportacao, RepositorioContatos, ResultadoImportar } from './repositorio';

const VALIDADE_ABERTURA_MS = 15 * 60_000;

/** Coleções que as mutações leem e regravam (as conversas lidas da lista ficam de fora: são grandes). */
export const COLECOES_DE_ANOTACAO: Colecao[] = COLECOES.filter((c) => c !== 'conversas');

type Ouvinte = (e: EventoRepositorio) => void;

export class RepositorioLocal implements RepositorioContatos, ArmazemChaves {
  private fila: Promise<unknown> = Promise.resolve();
  private readonly ouvintes = new Set<Ouvinte>();
  private pararStorage: (() => void) | null = null;

  constructor(private readonly relogio: () => number = Date.now) {}

  // ── Infraestrutura ─────────────────────────────────────────────────────────

  private async ler(colecoes: Colecao[]): Promise<DadosCrm> {
    const bruto = (await chrome.storage.local.get(colecoes.map((c) => CHAVES[c]))) as Record<string, unknown>;
    const lido: Partial<Record<Colecao, unknown>> = {};
    for (const c of colecoes) lido[c] = bruto[CHAVES[c]];
    const san = sanearDados(lido);
    const d: DadosCrm = { ...dadosVazios(), ...san, config: { ...CONFIG_PADRAO, ...san.config } };
    // Primeira vez: um modelo de exemplo (id fixo: dois lugares semeando ao mesmo tempo não duplicam).
    if (colecoes.includes('respostas') && !(CHAVES.respostas in bruto)) {
      d.respostas = MODELOS_INICIAIS.map((m) => ({ ...m }));
      await chrome.storage.local.set({ [CHAVES.respostas]: d.respostas });
    }
    return d;
  }

  /** Lê, aplica `fn`, grava só o que mudou e avisa os ouvintes. Uma de cada vez. */
  private mutar<T>(fn: (d: DadosCrm) => T): Promise<T> {
    const tarefa = this.fila.then(async () => {
      const d = await this.ler(COLECOES_DE_ANOTACAO);
      const antes = new Map(COLECOES_DE_ANOTACAO.map((c) => [c, JSON.stringify(d[c])]));
      const r = fn(d);
      const mudadas = COLECOES_DE_ANOTACAO.filter((c) => JSON.stringify(d[c]) !== antes.get(c));
      if (mudadas.length > 0) {
        await chrome.storage.local.set(Object.fromEntries(mudadas.map((c) => [CHAVES[c], d[c]])));
        this.emitir({ colecoes: mudadas, abertura: false });
      }
      return r;
    });
    this.fila = tarefa.catch(() => undefined);
    return tarefa;
  }

  private emitir(e: EventoRepositorio): void {
    for (const o of this.ouvintes) o(e);
  }

  aoMudar(cb: Ouvinte): () => void {
    this.ouvintes.add(cb);
    if (!this.pararStorage) {
      const ouvinte = (mudancas: Record<string, chrome.storage.StorageChange>, area: string): void => {
        if (area !== 'local') return;
        const colecoes = COLECOES.filter((c) => CHAVES[c] in mudancas);
        // Mudou algo da integração com o CRM (lembretes em cache, avisados, conta...): quem lista lembretes relê.
        if (Object.keys(mudancas).some((k) => k.startsWith(PREFIXO_CHAVES_CRM)) && !colecoes.includes('lembretes')) colecoes.push('lembretes');
        const abertura = CHAVE_ACAO_PENDENTE in mudancas && mudancas[CHAVE_ACAO_PENDENTE].newValue !== undefined;
        if (colecoes.length > 0 || abertura) this.emitir({ colecoes, abertura });
      };
      chrome.storage.onChanged.addListener(ouvinte);
      this.pararStorage = () => chrome.storage.onChanged.removeListener(ouvinte);
    }
    return () => {
      this.ouvintes.delete(cb);
      if (this.ouvintes.size === 0 && this.pararStorage) {
        this.pararStorage();
        this.pararStorage = null;
      }
    };
  }

  // ── Chaves da integração com o CRM (vz.crm.*): cache, vínculos, fila ──────

  async lerChave<T>(chave: string): Promise<T | undefined> {
    return (await chrome.storage.local.get(chave))[chave] as T | undefined;
  }

  async gravarChave(chave: string, valor: unknown): Promise<void> {
    await chrome.storage.local.set({ [chave]: valor });
  }

  /**
   * Lê, muda e grava UMA chave pela mesma fila das mutações (várias leituras da atividade e da base de transportadoras no mesmo contexto não se atropelam).
   * Só grava se o valor mudou.
   */
  atualizarChave<T>(chave: string, fn: (atual: T | undefined) => T): Promise<T> {
    const tarefa = this.fila.then(async () => {
      const atual = (await chrome.storage.local.get(chave))[chave] as T | undefined;
      const novo = fn(atual);
      if (JSON.stringify(novo) !== JSON.stringify(atual)) await chrome.storage.local.set({ [chave]: novo });
      return novo;
    });
    this.fila = tarefa.catch(() => undefined);
    return tarefa;
  }

  async limparChaves(prefixo: string, manter: readonly string[]): Promise<void> {
    const todas = Object.keys(await chrome.storage.local.get(null));
    const apagar = todas.filter((k) => k.startsWith(prefixo) && !manter.includes(k));
    if (apagar.length > 0) await chrome.storage.local.remove(apagar);
    // remove() não avisa os ouvintes desta página: avisa quem lista lembretes.
    if (apagar.length > 0) this.emitir({ colecoes: ['lembretes'], abertura: false });
  }

  // ── Leitura ────────────────────────────────────────────────────────────────

  carregar(colecoes: readonly Colecao[] = COLECOES): Promise<DadosCrm> {
    return this.ler([...colecoes]);
  }

  async listarContatos(): Promise<Contato[]> {
    return Object.values((await this.ler(['contatos'])).contatos);
  }

  async obterContato(ref: RefContato): Promise<Contato | null> {
    return acharContato(await this.ler(['contatos']), ref) ?? null;
  }

  async listarLembretes(): Promise<Lembrete[]> {
    return (await this.ler(['lembretes'])).lembretes;
  }

  async listarEtiquetas(): Promise<Etiqueta[]> {
    return (await this.ler(['etiquetas'])).etiquetas;
  }

  // ── Contatos ───────────────────────────────────────────────────────────────

  registrarContato(ref: RefContato): Promise<Contato> {
    return this.mutar((d) => structuredClone(garantirContato(d, ref, this.relogio())));
  }

  vincular(contatoId: string, destino: DestinoVinculo): Promise<{ ok: true; contato: Contato } | { ok: false; erro: string }> {
    return this.mutar((d) => {
      const r = vincularContato(d, contatoId, destino, this.relogio());
      return 'erro' in r ? { ok: false as const, erro: r.erro } : { ok: true as const, contato: structuredClone(r.contato) };
    });
  }

  registrarVistos(itens: ItemVisto[]): Promise<void> {
    if (itens.length === 0) return Promise.resolve();
    return this.mutar((d) => {
      const agora = this.relogio();
      for (const i of itens) {
        const c = atualizarSeExistir(d, i.ref, agora);
        if (c && i.ultimoContatoEm != null) registrarUltimoContatoEm(c, i.ultimoContatoEm);
      }
    });
  }

  registrarUltimoContato(ref: RefContato, em: number): Promise<void> {
    return this.mutar((d) => {
      registrarUltimoContatoEm(garantirContato(d, ref, this.relogio()), em);
    });
  }

  // ── Notas ──────────────────────────────────────────────────────────────────

  adicionarNota(ref: RefContato, texto: string): Promise<string | null> {
    return this.mutar((d) => {
      const agora = this.relogio();
      const invalida = validarNota(texto); // antes de criar o contato: nota recusada não deixa contato à toa
      return invalida ?? opAdicionarNota(garantirContato(d, ref, agora), texto, agora);
    });
  }

  editarNota(ref: RefContato, notaId: string, texto: string): Promise<string | null> {
    return this.mutar((d) => {
      const c = acharContato(d, ref);
      return c ? opEditarNota(c, notaId, texto, this.relogio()) : 'Contato não encontrado.';
    });
  }

  excluirNota(ref: RefContato, notaId: string): Promise<void> {
    return this.mutar((d) => {
      const c = acharContato(d, ref);
      if (c) opExcluirNota(c, notaId, this.relogio());
    });
  }

  // ── Fase, etiquetas ────────────────────────────────────────────────────────

  async definirFase(ref: RefContato, fase: Fase | null): Promise<void> {
    let mudou = false;
    await this.mutar((d) => {
      const c = garantirContato(d, ref, this.relogio());
      mudou = fase != null && c.fase !== fase;
      opDefinirFase(c, fase, this.relogio());
    });
    // 0.7.86: mover o contato para uma fase é uma das ações que o dono vê na atividade do atendente (tirar da fase ou reverter uma recusa do CRM não conta).
    if (mudou) await registrarAtividade(this, { tipo: 'fase' }, new Date(this.relogio()));
  }

  restaurarFase(ref: RefContato, antes: EstadoFase): Promise<void> {
    return this.mutar((d) => {
      const c = acharContato(d, ref);
      if (c) opRestaurarFase(c, antes, this.relogio());
    });
  }

  aplicarFunil(entradas: EntradaFunil[]): Promise<ResumoAplicarFunil> {
    return this.mutar((d) => opAplicarFunil(d, entradas, this.relogio()));
  }

  aplicarEnvioCarteira(resultados: ResultadoEnvioContato[]): Promise<ResumoAplicarEnvio> {
    return this.mutar((d) => aplicarEnvioCarteira(d, resultados, this.relogio()));
  }

  aplicarPuxadaCarteira(entradas: EntradaCarteira[], catalogo: ReadonlyArray<TagDoCrm>, vinculos: Record<string, number> | undefined): Promise<ResumoPuxada> {
    return this.mutar((d) => aplicarPuxadaCarteira(d, entradas, catalogo, vinculos, this.relogio()));
  }

  guardarTelefonesDeLeads(itens: Array<{ contatoId: string; telefone: string }>): Promise<number> {
    if (itens.length === 0) return Promise.resolve(0);
    return this.mutar((d) => aplicarTelefonesDeLeads(d, itens, this.relogio()));
  }

  limparTelefoneDeLead(contatoId: string): Promise<boolean> {
    return this.mutar((d) => removerTelefoneDeLead(d, contatoId, this.relogio()));
  }

  esquecerCarteira(): Promise<void> {
    return this.mutar((d) => {
      for (const c of Object.values(d.contatos)) delete c.carteira;
    });
  }

  criarEtiqueta(nome: string, cor: string, crmId?: number, grupo?: string): Promise<{ erro: string } | { etiqueta: Etiqueta }> {
    return this.mutar((d) => opCriarEtiqueta(d, nome, cor, undefined, crmId, grupo));
  }

  async juntarRepetidos(atualId: string, antigoId: string): Promise<{ erro: string } | ResumoFusao> {
    const r = await this.mutar((d) => opJuntarRepetidos(d, atualId, antigoId, this.relogio()));
    if ('erro' in r) return r;
    // O vínculo de lead feito pelo id do registro antigo passa a valer para o que ficou (as chaves de nome e telefone já valem pelos aliases).
    const v = await this.lerChave<Record<string, number>>(`${PREFIXO_CHAVES_CRM}vinculos`);
    if (v && typeof v[`id:${antigoId}`] === 'number') {
      const novo = { ...v };
      if (typeof novo[`id:${atualId}`] !== 'number') novo[`id:${atualId}`] = v[`id:${antigoId}`]!;
      delete novo[`id:${antigoId}`];
      await this.gravarChave(`${PREFIXO_CHAVES_CRM}vinculos`, novo);
    }
    await this.gravarChave(CHAVE_FUSOES, registrarFusaoPendente(await this.lerChave<FusaoPendente[]>(CHAVE_FUSOES), { antigo: r.nomeAntigo, atual: r.nomeAtual, em: this.relogio() }));
    // 0.7.83: o registro antigo também tem de sair da Carteira do CRM (a fila persiste; quem fala com o CRM é o carteira-sync.ts).
    if (r.remocaoCarteira) await this.gravarChave(CHAVES_CRM.carteiraRemover, entrarNaFilaDeRemocao(await this.lerChave<RemocaoPendente[]>(CHAVES_CRM.carteiraRemover), r.remocaoCarteira, this.relogio()));
    return r;
  }

  recusarRepetido(idA: string, idB: string): Promise<void> {
    return this.mutar((d) => opRecusarRepetido(d, idA, idB));
  }

  criarGrupoEtiqueta(nome: string): Promise<{ erro: string } | { grupo: GrupoEtiqueta }> {
    return this.mutar((d) => opCriarGrupo(d, nome));
  }

  renomearGrupoEtiqueta(id: string, nome: string): Promise<string | null> {
    return this.mutar((d) => opRenomearGrupo(d, id, nome));
  }

  excluirGrupoEtiqueta(id: string): Promise<number> {
    return this.mutar((d) => opExcluirGrupo(d, id));
  }

  moverEtiquetaDeGrupo(etiquetaId: string, grupoId: string): Promise<string | null> {
    return this.mutar((d) => opMoverEtiqueta(d, etiquetaId, grupoId));
  }

  recuperarEtiquetas(antigas: AnotacoesAntigas): Promise<PrevisaoRecuperacao> {
    return this.mutar((d) => aplicarRecuperacao(d, antigas, this.relogio()));
  }

  sincronizarEtiquetasCrm(tags: ReadonlyArray<TagDoCrm>): Promise<boolean> {
    return this.mutar((d) => sincronizarCatalogo(d, tags));
  }

  garantirEtiquetaDoCrm(tag: TagDoCrm): Promise<Etiqueta> {
    return this.mutar((d) => ({ ...garantirEtiquetaDoCrm(d, tag) }));
  }

  definirPendenciaEtiquetas(ref: RefContato, pendencia: PendenciaEtiquetas | null): Promise<void> {
    return this.mutar((d) => {
      const c = acharContato(d, ref);
      if (!c && !pendencia) return;
      const alvo = c ?? garantirContato(d, ref, this.relogio());
      if (pendencia && pendencia.adicionar.length + pendencia.remover.length > 0) alvo.etiquetasPendentes = pendencia;
      else delete alvo.etiquetasPendentes;
    });
  }

  alternarEtiqueta(ref: RefContato, etiquetaId: string): Promise<boolean> {
    return this.mutar((d) => opAlternarEtiqueta(garantirContato(d, ref, this.relogio()), etiquetaId, this.relogio()));
  }

  renomearEtiqueta(etiquetaId: string, nome: string, cor: string): Promise<string | null> {
    return this.mutar((d) => opRenomearEtiqueta(d, etiquetaId, nome, cor));
  }

  excluirEtiqueta(etiquetaId: string): Promise<void> {
    return this.mutar((d) => opExcluirEtiqueta(d, etiquetaId));
  }

  // ── Triagem ────────────────────────────────────────────────────────────────

  dispensar(ref: RefContato, assinaturaDaConversa: string): Promise<void> {
    return this.mutar((d) => dispensarContato(garantirContato(d, ref, this.relogio()), assinaturaDaConversa, this.relogio()));
  }

  reativar(ref: RefContato): Promise<void> {
    return this.mutar((d) => {
      const c = acharContato(d, ref);
      if (c) reativarContato(c, this.relogio());
    });
  }

  // ── Lembretes ──────────────────────────────────────────────────────────────

  async criarLembrete(entrada: { ref: RefContato; venceEm: number | null; rascunho?: string }, agora: Date): Promise<ResultadoLembrete> {
    const r = await this.criarLembreteLocal(entrada, agora);
    // 0.7.86: lembrete criado = um agendamento a mais na atividade do atendente.
    if (r.ok) await registrarAtividade(this, { tipo: 'agendamento' }, agora);
    return r;
  }

  private criarLembreteLocal(entrada: { ref: RefContato; venceEm: number | null; rascunho?: string }, agora: Date): Promise<ResultadoLembrete> {
    return this.mutar((d) => {
      // Valida antes de criar o contato: lembrete recusado não deixa contato à toa.
      const teste = opCriarLembrete({ contatoId: 'x', nome: entrada.ref.nome, venceEm: entrada.venceEm }, agora, 'x');
      if (!teste.ok) return teste;
      const c = garantirContato(d, entrada.ref, agora.getTime());
      const r = opCriarLembrete(
        { contatoId: c.id, nome: entrada.ref.nome, telefone: telefoneDaRef(entrada.ref) ?? c.telefone, venceEm: entrada.venceEm, rascunho: entrada.rascunho },
        agora,
        novoId(),
      );
      if (r.ok) d.lembretes.push(r.lembrete);
      return r;
    });
  }

  atualizarLembrete(id: string, patch: Partial<Pick<Lembrete, 'status' | 'rascunho' | 'disparadoEm'>>): Promise<void> {
    return this.mutar((d) => {
      const l = d.lembretes.find((x) => x.id === id);
      if (l) Object.assign(l, patch);
    });
  }

  adiarLembrete(id: string, venceEm: number, agora: Date): Promise<void> {
    return this.mutar((d) => {
      const i = d.lembretes.findIndex((x) => x.id === id);
      if (i >= 0) d.lembretes[i] = adiarLembrete(d.lembretes[i], venceEm, agora);
    });
  }

  restaurarLembrete(antes: Lembrete): Promise<boolean> {
    return this.mutar((d) => {
      const i = d.lembretes.findIndex((x) => x.id === antes.id);
      if (i >= 0) d.lembretes[i] = { ...antes };
      return i >= 0;
    });
  }

  excluirLembrete(id: string): Promise<void> {
    return this.mutar((d) => {
      d.lembretes = d.lembretes.filter((l) => l.id !== id);
    });
  }

  // ── Respostas rápidas ──────────────────────────────────────────────────────

  salvarResposta(entrada: { id?: string; titulo: string; atalho: string; texto: string }): Promise<string | null> {
    return this.mutar((d) => opSalvarResposta(d, entrada));
  }

  excluirResposta(id: string): Promise<void> {
    return this.mutar((d) => opExcluirResposta(d, id));
  }

  // ── Estado da tela ─────────────────────────────────────────────────────────

  salvarConversas(conversas: Record<string, Conversa>): Promise<void> {
    const tarefa = this.fila.then(async () => {
      await chrome.storage.local.set({ [CHAVES.conversas]: conversas });
      this.emitir({ colecoes: ['conversas'], abertura: false });
    });
    this.fila = tarefa.catch(() => undefined);
    return tarefa;
  }

  salvarConfig(config: ConfigCrm): Promise<void> {
    return this.mutar((d) => {
      d.config = config;
    });
  }

  // ── Backup ─────────────────────────────────────────────────────────────────

  async exportarJson(): Promise<string> {
    return exportarJson(await this.ler(COLECOES_DE_ANOTACAO), new Date(this.relogio()), { atividade: await lerAtividade(this), transporte: await lerTransporte(this) });
  }

  async importar(texto: string, modo: ModoImportacao): Promise<ResultadoImportar> {
    const r = lerImportacao(texto);
    if (!r.ok) return r;
    await this.mutar((d) => {
      const novo = modo === 'substituir' ? substituirDados(d, r.dados) : mesclarDados(d, r.dados);
      d.contatos = novo.contatos;
      d.etiquetas = novo.etiquetas;
      d.lembretes = novo.lembretes;
      d.respostas = novo.respostas;
    });
    // 0.7.86: base de transportadoras e contadores de atividade que vieram no arquivo (exportação antiga: nada muda).
    if (r.extras?.transporte) {
      const vindo = r.extras.transporte;
      await this.atualizarChave(CHAVE_TRANSPORTE, (b) => mesclarTransporte(normalizarEstadoTransporte(b), vindo, modo));
    }
    if (r.extras?.atividade) {
      const vindo = r.extras.atividade;
      await this.atualizarChave(CHAVE_ATIVIDADE, (b) => mesclarAtividade(normalizarEstadoAtividade(b), vindo, modo));
    }
    return { ok: true, resumo: r.resumo };
  }

  // ── Abrir conversa ─────────────────────────────────────────────────────────

  async pedirAbertura(acao: Omit<AcaoPendente, 'tipo' | 'ts'>): Promise<void> {
    const pedido: AcaoPendente = { tipo: 'abrirConversa', ...acao, ts: this.relogio() };
    await chrome.storage.local.set({ [CHAVE_ACAO_PENDENTE]: pedido });
  }

  async consumirAbertura(): Promise<AcaoPendente | null> {
    const bruto = (await chrome.storage.local.get(CHAVE_ACAO_PENDENTE))[CHAVE_ACAO_PENDENTE];
    if (bruto === undefined) return null;
    await chrome.storage.local.remove(CHAVE_ACAO_PENDENTE);
    if (!ehAcaoPendente(bruto) || this.relogio() - bruto.ts > VALIDADE_ABERTURA_MS) return null;
    return bruto;
  }
}

let padrao: RepositorioComCrm | null = null;
let servicoCrm: LeadsCRM | null = null;

/**
 * O service worker registra aqui o ServicoCrm real (com rede). As outras partes da extensão (WhatsApp Web,
 * painel) usam um proxy que o chama por mensagem. Só o RepositorioLocal toca em chrome.storage.
 */
export function usarServicoCrm(s: LeadsCRM | null): void {
  servicoCrm = s;
  padrao = null;
}

/** Repositório usado pela extensão (um por contexto: página, painel, service worker): dados locais + lembretes e leads do CRM. */
export function repositorioPadrao(): RepositorioComCrm {
  padrao ??= criarRepositorioCRM(new RepositorioLocal(), servicoCrm ?? criarProxyLeads());
  return padrao;
}

/** Só para testes: descarta o repositório padrão (e os ouvintes dele) para o próximo teste começar limpo. */
export function reiniciarRepositorioPadrao(): void {
  padrao = null;
  servicoCrm = null;
}

// ── Sinal de pausa da varredura (painel grava, content script lê a cada passo) ──────────────────────────────

/** Painel: grava a hora do pedido de pausa. Vale mesmo se a mensagem painel→aba se perder. */
export async function gravarPausaVarredura(agora: number = Date.now()): Promise<void> {
  await chrome.storage.local.set({ [CHAVE_PARAR_VARREDURA]: agora });
}

/** Content script: hora do último pedido de pausa, ou null (sem pedido, ou contexto da extensão inválido). */
export async function lerPausaVarredura(): Promise<number | null> {
  try {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) return null;
    const em = (await chrome.storage.local.get(CHAVE_PARAR_VARREDURA))[CHAVE_PARAR_VARREDURA];
    return typeof em === 'number' ? em : null;
  } catch {
    return null;
  }
}
