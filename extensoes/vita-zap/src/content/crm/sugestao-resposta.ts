// Sugestão de resposta com IA na conversa aberta (0.7.74). Opcional, desligada por padrão, e só SUGERE texto.
//
// Regras de ouro:
//  - o botão só existe se (a) o atendente ligou a opção na aba Dados, (b) há login no CRM e (c) o admin ligou a função no servidor
//    (o estado vale 1 hora no service worker; aqui só se pergunta de novo depois de 5 min, sem rede: é uma leitura local);
//  - NENHUM timer, nenhum polling: tudo acontece quando o cabeçalho da conversa é desenhado ou quando a pessoa clica;
//  - a IA só é chamada no clique de "Sugerir resposta" / "Outra", com as últimas mensagens que JÁ estão na tela (até 12), limpas;
//  - [Usar] só COLOCA o texto na caixa (e pergunta antes se ela já tem texto). Quem revisa e aperta o envio é a pessoa.

import { chaveDaConversa } from '../../shared/crm-regras';
import type { RefContato } from '../../shared/crm-tipos';
import type { LeadsCRM } from '../../shared/leads';
import { montarPedido, normalizarConfigSugestaoIa, podePedirOutra, registrarUso, outrasRecentes, TEXTOS, temMensagemDoCliente, type MensagemLida, type ResultadoUso } from '../../shared/sugestao-resposta';
import { sugestoesDaConfig } from '../../shared/sugestoes';
import { acrescentarNoCampo, escreverNoCampo, textoDoCampo } from '../dom';
import type { Estado } from './estado';
import { lerMensagensAbertas } from './mensagens-abertas';
import { mostrarAviso } from './popover';
import { CartaoSugestaoIa, type EstadoCartaoIa } from './sugestao-resposta-cartao';

/** O content script só volta a perguntar ao service worker (que guarda por 1 h) depois deste tempo. */
const REVALIDAR_ESTADO_MS = 5 * 60_000;
/** Sugestões velhas não reaparecem ao voltar para a conversa. */
const VALIDADE_SUGESTAO_MS = 10 * 60_000;

export interface DepsSugestaoIa {
  estado: Estado;
  agora: () => Date;
  /** A caixa de digitação da conversa aberta (ou null). */
  caixa: () => HTMLElement | null;
  /** Null = sem integração com o CRM: o botão nunca aparece. */
  leads: LeadsCRM | null;
  /** Há login no CRM? */
  logado: () => boolean;
  /** Redesenha a conversa (o ciclo do CRM). */
  redesenhar: () => void;
}

export class SugestaoRespostaIa {
  private readonly cartao = new CartaoSugestaoIa();
  private chave = '';
  private nome = '';
  private fluxo: EstadoCartaoIa = { tipo: 'botao' };
  /** Quando as sugestões atuais foram mostradas (para expirar). */
  private mostradaEm = 0;
  private admin: { ligado: boolean; perguntouEm: number; perguntando: boolean } = { ligado: false, perguntouEm: 0, perguntando: false };
  private readonly outras = new Map<string, number[]>();
  private pedindo = false;
  /** Cada pedido tem um número: resposta de um pedido velho (a conversa mudou) é jogada fora. */
  private seq = 0;

  constructor(private readonly d: DepsSugestaoIa) {}

  /** Some da tela (a conversa fechou ou trocou). Não apaga o estado: a mesma conversa pode voltar logo em seguida. */
  remover(): void {
    this.cartao.remover();
  }

  private agoraMs(): number {
    return this.d.agora().getTime();
  }

  private opcaoLigada(): boolean {
    return sugestoesDaConfig(this.d.estado.dados.config).sugestaoIa?.ligada === true;
  }

  /**
   * Chamado quando o cabeçalho da conversa aberta é desenhado. `ancora` = o que fica logo acima (cartão de sugestões, faixa do lead
   * ou cabeçalho). Opção desligada, sem login ou admin desligado: nada é lido da tela e o botão não existe.
   */
  atualizar(ancora: HTMLElement | null, ref: RefContato | null): void {
    if (!ancora || !ref || !this.d.leads || !this.opcaoLigada() || !this.d.logado()) {
      this.cartao.remover();
      return;
    }
    const chave = chaveDaConversa(ref.nome);
    if (chave !== this.chave) {
      this.encerrar('descartou');
      this.chave = chave;
      this.fluxo = { tipo: 'botao' };
      this.seq += 1; // um pedido em andamento da conversa anterior não vale mais
      this.pedindo = false;
    } else if (this.fluxo.tipo === 'sugestoes' && this.agoraMs() - this.mostradaEm > VALIDADE_SUGESTAO_MS) {
      this.encerrar('descartou');
      this.fluxo = { tipo: 'botao' };
    }
    this.nome = ref.nome;
    this.revalidarEstado();
    // Desligada no servidor: o botão some. Só a frase do erro (ex.: "desligada pelo administrador") fica até a pessoa fechar.
    if (!this.admin.ligado && this.fluxo.tipo !== 'erro') {
      this.cartao.remover();
      return;
    }
    this.cartao.atualizar(ancora, this.fluxo, {
      pedir: () => void this.pedir(false),
      usar: (i) => void this.usar(i),
      decidirCaixa: (i, modo) => void this.decidirCaixa(i, modo),
      outra: () => void this.pedir(true),
      fechar: () => this.fechar(),
    });
  }

  /** Pergunta ao service worker se o admin ligou (ele guarda a resposta por 1 h; aqui, no máximo uma vez a cada 5 min). */
  private revalidarEstado(): void {
    const leads = this.d.leads;
    if (!leads || this.admin.perguntando || this.agoraMs() - this.admin.perguntouEm < REVALIDAR_ESTADO_MS) return;
    this.admin.perguntando = true;
    this.admin.perguntouEm = this.agoraMs();
    leads.sugestaoRespostaEstado().then(
      (r) => {
        const ligado = r.ok && r.valor.ligado;
        this.admin = { ligado, perguntouEm: this.agoraMs(), perguntando: false };
        this.d.redesenhar();
      },
      () => {
        this.admin = { ligado: false, perguntouEm: this.agoraMs(), perguntando: false };
      },
    );
  }

  // ── Pedir ────────────────────────────────────────────────────────────────

  private erro(mensagem: string): void {
    this.fluxo = { tipo: 'erro', mensagem };
    this.d.redesenhar();
  }

  private async pedir(ehOutra: boolean): Promise<void> {
    const leads = this.d.leads;
    if (!leads || this.pedindo || this.chave === '') return;
    const lidas: MensagemLida[] = lerMensagensAbertas(12).map((m) => ({ de: m.de, texto: m.texto }));
    if (!temMensagemDoCliente(lidas)) {
      this.erro(TEXTOS.semMensagemDoCliente);
      return;
    }
    const agora = this.agoraMs();
    if (ehOutra) {
      const antes = this.outras.get(this.chave) ?? [];
      if (!podePedirOutra(antes, agora)) {
        mostrarAviso(TEXTOS.limiteOutra, 'erro');
        return;
      }
      this.outras.set(this.chave, [...outrasRecentes(antes, agora), agora]);
      this.encerrar('descartou'); // as de antes ficam para trás
    }
    const meu = ++this.seq;
    const chave = this.chave;
    this.pedindo = true;
    this.fluxo = { tipo: 'carregando' };
    this.d.redesenhar();
    try {
      if (!ehOutra) {
        // Ao clicar, confirma de novo com o servidor que o admin ainda deixa a função ligada (antes de qualquer texto sair).
        const e = await leads.sugestaoRespostaEstado({ forcar: true });
        if (meu !== this.seq) return;
        if (!e.ok || !e.valor.ligado) {
          if (e.ok) this.admin = { ligado: false, perguntouEm: this.agoraMs(), perguntando: false };
          this.erro(e.ok ? TEXTOS.desligadaPeloAdmin : e.erro.mensagem);
          return;
        }
      }
      const r = await leads.sugerirResposta(montarPedido(lidas, this.nome, ''));
      if (meu !== this.seq || chave !== this.chave) return;
      if (!r.ok) {
        if (r.motivo === 'desligada') this.admin = { ligado: false, perguntouEm: this.agoraMs(), perguntando: false };
        this.erro(r.erro.mensagem);
        return;
      }
      this.mostradaEm = this.agoraMs();
      this.fluxo = { tipo: 'sugestoes', textos: r.valor.sugestoes, perguntaCaixa: null };
      this.d.redesenhar();
    } catch (e) {
      if (meu === this.seq) this.erro(e instanceof Error && e.message !== '' ? e.message : TEXTOS.generico);
    } finally {
      if (meu === this.seq) this.pedindo = false;
    }
  }

  // ── Usar, Outra, Fechar ─────────────────────────────────────────────────

  private fechar(): void {
    this.encerrar('descartou');
    this.fluxo = { tipo: 'botao' };
    this.d.redesenhar();
  }

  private usar(posicao: number): void {
    if (this.fluxo.tipo !== 'sugestoes' || this.fluxo.textos[posicao] === undefined) return;
    const caixa = this.d.caixa();
    if (!caixa) {
      mostrarAviso(TEXTOS.semCaixa, 'erro');
      return;
    }
    if (textoDoCampo(caixa).trim() !== '') {
      // Nunca escreve por cima sem perguntar.
      this.fluxo = { ...this.fluxo, perguntaCaixa: posicao };
      this.d.redesenhar();
      return;
    }
    this.colocar(posicao, 'substituir');
  }

  private decidirCaixa(posicao: number, modo: 'substituir' | 'adicionar' | 'cancelar'): void {
    if (this.fluxo.tipo !== 'sugestoes') return;
    if (modo === 'cancelar') {
      this.fluxo = { ...this.fluxo, perguntaCaixa: null };
      this.d.redesenhar();
      return;
    }
    this.colocar(posicao, modo);
  }

  /** Coloca o texto na caixa (a mesma escrita das respostas rápidas e das sugestões da 0.7.73). Nada é enviado. */
  private colocar(posicao: number, modo: 'substituir' | 'adicionar'): void {
    if (this.fluxo.tipo !== 'sugestoes') return;
    const texto = this.fluxo.textos[posicao];
    const caixa = this.d.caixa();
    if (texto === undefined || !caixa) {
      mostrarAviso(TEXTOS.semCaixa, 'erro');
      return;
    }
    if (modo === 'substituir') escreverNoCampo(caixa, texto);
    else acrescentarNoCampo(caixa, texto);
    caixa.focus();
    this.encerrar('usou');
    this.fluxo = { tipo: 'botao' };
    mostrarAviso(TEXTOS.colocada);
    this.d.redesenhar();
  }

  // ── Registro local de usos ──────────────────────────────────────────────

  /** As sugestões que estavam na tela terminaram (usada ou descartada): grava uma linha no registro local. */
  private encerrar(resultado: ResultadoUso): void {
    if (this.fluxo.tipo !== 'sugestoes' || this.chave === '') return;
    const contato = this.chave;
    const em = this.agoraMs();
    void this.d.estado
      .fazer(async (repo) => {
        const atual = (await repo.carregar(['config'])).config;
        const cfg = sugestoesDaConfig(atual);
        const ia = normalizarConfigSugestaoIa(cfg.sugestaoIa);
        await repo.salvarConfig({ ...atual, sugestoes: { ...cfg, sugestaoIa: registrarUso(ia, { em, contato, resultado }, em) } });
      })
      .catch(() => undefined);
  }
}
