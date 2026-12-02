// Sugestões com um clique na conversa aberta (0.7.73). Liga as regras (shared/sugestoes.ts) à tela.
//
// Regras de ouro:
//  - só avalia quando a conversa aberta está na tela e o cabeçalho é desenhado (o mesmo momento da faixa do lead);
//    NENHUM timer aqui, nenhuma leitura de outra conversa e nenhuma chamada ao CRM;
//  - nada acontece sozinho: cada ação só roda no clique de "Aplicar" / "Usar";
//  - resposta rápida só COLOCA o texto já cadastrado na caixa (e pergunta antes se a caixa já tem texto): quem manda é o atendente.

import { acharContato } from '../../shared/crm-contatos';
import { chaveDaConversa } from '../../shared/crm-regras';
import { renderizarModelo } from '../../shared/crm-modelos';
import { CORES_ETIQUETA, type RefContato } from '../../shared/crm-tipos';
import { normalizarTexto } from '../../shared/nomes';
import {
  podar,
  registrarAplicada,
  registrarVisto,
  silenciar,
  sugestoesDaConfig,
  sugestoesParaConversa,
  textoDaNota,
  type ConfigSugestoes,
  type Sugestao,
} from '../../shared/sugestoes';
import { acrescentarNoCampo, escreverNoCampo, textoDoCampo } from '../dom';
import type { Estado } from './estado';
import { mostrarAviso } from './popover';
import { lerMensagensAbertas } from './mensagens-abertas';
import { CartaoSugestoes } from './sugestoes-cartao';

export interface DepsSugestoes {
  estado: Estado;
  agora: () => Date;
  /** A caixa de digitação da conversa aberta (ou null). */
  caixa: () => HTMLElement | null;
  /** Redesenha a conversa (o ciclo do CRM). */
  redesenhar: () => void;
}

export class SugestoesDaConversa {
  private readonly cartao = new CartaoSugestoes();
  /** Regra cuja resposta rápida espera o atendente decidir (a caixa já tinha texto). */
  private perguntaCaixa: string | null = null;
  private visto = new Set<string>();
  private ocupada = false;

  constructor(private readonly d: DepsSugestoes) {}

  remover(): void {
    this.cartao.remover();
    this.perguntaCaixa = null;
  }

  /** O cartão na tela (se houver): âncora do botão de sugestão de resposta (0.7.74). */
  get host(): HTMLElement | null {
    return this.cartao.h.host.isConnected ? this.cartao.h.host : null;
  }

  private config(): ConfigSugestoes {
    return sugestoesDaConfig(this.d.estado.dados.config);
  }

  /** Grava uma mudança na configuração das sugestões (regras e estado ficam na configuração local do CRM). */
  private async mudar(f: (c: ConfigSugestoes) => ConfigSugestoes): Promise<void> {
    const novo = podar(f(this.config()), this.d.agora());
    await this.d.estado.fazer((r) => r.salvarConfig({ ...this.d.estado.dados.config, sugestoes: novo }));
  }

  /**
   * Chamado quando o cabeçalho da conversa aberta é desenhado. `ancora` = o que fica logo acima (a faixa do lead, ou o cabeçalho).
   * Interruptor geral desligado: não lê nada da tela e o cartão não existe.
   */
  atualizar(ancora: HTMLElement | null, ref: RefContato | null): void {
    const cfg = this.config();
    if (!ancora || !ref || !cfg.ligadas) {
      this.remover();
      return;
    }
    const agora = this.d.agora();
    const chave = chaveDaConversa(ref.nome);
    // A primeira vez que a conversa é vista conta para "contato novo" (grava uma vez por conversa).
    let efetiva = cfg;
    if (cfg.vistos[chave] == null) {
      efetiva = registrarVisto(cfg, chave, agora);
      if (!this.visto.has(chave)) {
        this.visto.add(chave);
        void this.mudar((c) => registrarVisto(c, chave, agora)).catch(() => undefined);
      }
    }
    const contato = acharContato(this.d.estado.dados, ref);
    const pendentes = contato ? this.d.estado.dados.lembretes.filter((l) => l.contatoId === contato.id && l.status === 'pendente').length : 0;
    const sugestoes = sugestoesParaConversa(efetiva, {
      agora,
      chave,
      nome: ref.nome,
      mensagens: lerMensagensAbertas(),
      contato: contato ? { fase: contato.fase, notas: contato.notas.length, etiquetas: contato.etiquetas, lembretesPendentes: pendentes } : null,
      etiquetas: this.d.estado.dados.etiquetas,
      respostas: this.d.estado.dados.respostas,
    });
    if (this.perguntaCaixa && !sugestoes.some((s) => s.regraId === this.perguntaCaixa)) this.perguntaCaixa = null;
    this.cartao.atualizar(ancora, sugestoes, this.perguntaCaixa, {
      aplicar: (s) => void this.aplicar(s, ref, chave),
      agoraNao: (s) => void this.agoraNao(s, chave),
      decidirCaixa: (s, modo) => void this.decidirCaixa(s, modo, ref, chave),
    });
  }

  private async agoraNao(s: Sugestao, chave: string): Promise<void> {
    this.perguntaCaixa = null;
    await this.mudar((c) => silenciar(c, s.regraId, chave, this.d.agora())).catch(() => undefined);
    this.d.redesenhar();
  }

  private async aplicar(s: Sugestao, ref: RefContato, chave: string): Promise<void> {
    if (this.ocupada) return;
    if (s.acao.tipo === 'resposta') {
      const caixa = this.d.caixa();
      if (!caixa) {
        mostrarAviso('Abra uma conversa para usar uma resposta rápida.', 'erro');
        return;
      }
      if (textoDoCampo(caixa).trim() !== '') {
        // Nunca escreve por cima sem perguntar.
        this.perguntaCaixa = s.regraId;
        this.d.redesenhar();
        return;
      }
      await this.concluir(s, ref, chave, () => this.colocarTexto(s, ref, 'substituir'));
      return;
    }
    await this.concluir(s, ref, chave, () => this.executar(s, ref));
  }

  private async decidirCaixa(s: Sugestao, modo: 'substituir' | 'adicionar' | 'cancelar', ref: RefContato, chave: string): Promise<void> {
    this.perguntaCaixa = null;
    if (modo === 'cancelar') {
      this.d.redesenhar();
      return;
    }
    await this.concluir(s, ref, chave, () => this.colocarTexto(s, ref, modo));
  }

  /** Roda a ação; se deu certo, deixa a nota "Sugestão aplicada: ..." no contato e conta. Erro = nada é registrado. */
  private async concluir(s: Sugestao, ref: RefContato, chave: string, acao: () => Promise<string | null>): Promise<void> {
    this.ocupada = true;
    try {
      const erro = await acao();
      if (erro) {
        mostrarAviso(erro, 'erro');
        return;
      }
      await this.d.estado.fazer((r) => r.adicionarNota(this.refAtual(ref), textoDaNota(s)));
      await this.mudar((c) => registrarAplicada(c, s.regraId, chave, this.d.agora()));
      mostrarAviso(s.acao.tipo === 'resposta' ? 'Resposta colocada na caixa. Confira e aperte Enter se estiver certo.' : 'Pronto. Ficou uma nota no contato.');
    } catch {
      mostrarAviso('Não consegui aplicar a sugestão. Nada foi alterado.', 'erro');
    } finally {
      this.ocupada = false;
      this.d.redesenhar();
    }
  }

  private refAtual(ref: RefContato): RefContato {
    return { ...ref, contatoId: acharContato(this.d.estado.dados, ref)?.id };
  }

  private async colocarTexto(s: Sugestao, ref: RefContato, modo: 'substituir' | 'adicionar'): Promise<string | null> {
    if (s.acao.tipo !== 'resposta') return null;
    const caixa = this.d.caixa();
    if (!caixa) return 'Abra uma conversa para usar uma resposta rápida.';
    const texto = renderizarModelo(s.acao.resposta.texto, ref.nome);
    if (modo === 'substituir') escreverNoCampo(caixa, texto);
    else acrescentarNoCampo(caixa, texto);
    caixa.focus();
    return null;
  }

  /** Etiqueta, etapa ou lembrete: tudo local, pelo repositório. Devolve o erro em texto, ou null. */
  private async executar(s: Sugestao, ref: RefContato): Promise<string | null> {
    const a = s.acao;
    const r = this.refAtual(ref);
    if (a.tipo === 'etapa') {
      await this.d.estado.fazer((repo) => repo.definirFase(r, a.fase));
      return null;
    }
    if (a.tipo === 'lembrete') {
      const res = await this.d.estado.fazer((repo) => repo.criarLembrete({ ref: r, venceEm: a.venceEm }, this.d.agora()));
      return res.ok ? null : res.erro;
    }
    if (a.tipo === 'etiqueta') {
      const alvo = normalizarTexto(a.etiqueta);
      let id = this.d.estado.dados.etiquetas.find((e) => normalizarTexto(e.nome) === alvo)?.id;
      if (!id) {
        const cor = CORES_ETIQUETA[this.d.estado.dados.etiquetas.length % CORES_ETIQUETA.length];
        const criada = await this.d.estado.fazer((repo) => repo.criarEtiqueta(a.etiqueta, cor));
        if ('erro' in criada) return criada.erro;
        id = criada.etiqueta.id;
      }
      const contato = acharContato(this.d.estado.dados, r);
      if (!contato?.etiquetas.includes(id)) await this.d.estado.fazer((repo) => repo.alternarEtiqueta(r, id as string));
      return null;
    }
    return null;
  }
}
