// Condutor da campanha no modo "uma tecla".
//
// Ciclo: checa a política → grava o marcador "em voo" → abre o próximo contato e cola o texto → ESPERA
// o usuário apertar Enter (envio manual, o padrão) ou o content script clicar (envio automático
// OPCIONAL, desligado por padrão) → o content script avisa que a mensagem saiu → registra → espera o
// intervalo → próximo. O executor nunca clica: não existe pedido "enviar" no protocolo.
//
// Marcador "em voo" (Campanha.emVoo): gravado ANTES de colar e apagado só quando o desfecho é conhecido.
// Se o painel fechar com ele presente, ao reabrir NÃO se cola de novo: consulta-se a conversa (saiu uma
// mensagem nossa nova com o texto?) → enviado; senão → "revisar". Nunca se reenvia sozinho.

import {
  type Campanha,
  type EmVoo,
  type ItemCampanha,
  type StatusItem,
  comAnexoEnviado,
  comTextoEnviado,
  marcarItem,
  proximoPendente,
  textoDoItem,
} from '../shared/campanha';
import { ESCOLHA_DEFINITIVA, novoNaoEnviar, type EscolhaBloqueio } from '../shared/bloqueio';
import { blobParaBase64, type ArquivoParaColar } from '../shared/anexos';
import { diasSemRepetir, ultimoEnvioPorChave } from '../shared/filtros';
import { diferencaDias, hojeNoFuso } from '../shared/datas';
import {
  type Banco,
  lerConfig,
  lerConfigFollowup,
  lerAnexoGuardado,
  lerConfigReativacao,
  lerReativacao,
  listarEnvios,
  listarFollowups,
  listarNaoEnviar,
  marcarNaoEnviar,
  registrarEnvio,
  registrarEnvioDoTexto,
  salvarCampanha,
} from '../shared/banco';
import { origemDaCampanha } from '../shared/equipe';
import { hashDoModelo } from '../shared/resultado-texto';
import type { ResultadoEquipe } from './sincronia-equipe';
import { podeEnviar, ROTULO_MODO } from '../shared/automaticos';
import { MOTIVO_CLIENTE_RESPONDEU } from '../shared/constantes';
import { referenciaDe, textoEsperadoDe } from '../shared/followup';
import type { EventoConteudo, PedidoConteudo, RespostaConteudo } from '../shared/mensagens';
import { type BaseDaDecisao, conferirAntesDeEnviar } from '../shared/reler-antes';
import { contarEnviosHoje, podeAbrirProximo, sortearIntervaloSeg } from '../shared/politica';
import type { ResultadoTrava } from '../shared/trava-agendamento';
import { MARGEM_DO_PROXIMO_MS } from '../shared/telefone-auto';
import { definirLivreAte } from './trava-whatsapp';

export interface DependenciasExecutor {
  db: Banco;
  pedir: (pedido: PedidoConteudo, trazerParaFrente?: boolean) => Promise<RespostaConteudo>;
  agora: () => Date;
  aleatorio: () => number;
  /** Agenda `fn` para daqui a `ms`; devolve a função que cancela. */
  agendar: (fn: () => void, ms: number) => () => void;
  obterEnvioAutomatico?: () => boolean;
  /**
   * Trava de agendamento (v0.7.56): conferida IMEDIATAMENTE antes de abrir cada contato, em qualquer campanha (comum,
   * cobrança, reativação). `agendado` → o contato é pulado (o agendamento prevalece). `indisponivel` (CRM fora do ar, sem
   * login, lista incompleta) → falha fechada: no envio automático a campanha PAUSA sem enviar; no manual (0.7.62) o contato vai para 'aguardando_crm' (nada aberto/colado).
   * Sem esta dependência (testes antigos) nada é conferido.
   */
  trava?: (item: ItemCampanha, campanha: Campanha) => Promise<ResultadoTrava>;
  /**
   * Equipe (v0.7.60): conferida IMEDIATAMENTE antes de abrir cada contato, junto com a trava. Está em "não enviar mais" (de qualquer
   * atendente/computador) ou foi contatado há menos de `limiteDias` por QUALQUER atendente → o contato é pulado. `indisponivel` (CRM
   * fora do ar) → falha fechada: no envio automático a campanha PAUSA sem enviar; no manual (0.7.62) o contato vai para 'aguardando_crm' (nada aberto/colado). Ausente (testes antigos) = nada.
   */
  equipe?: (item: ItemCampanha, campanha: Campanha, limiteDias: number) => Promise<ResultadoEquipe>;
  /** Depois de cada envio confirmado: avisa a equipe (melhor esforço; o registro local já está gravado). */
  aoEnviar?: (item: ItemCampanha, campanha: Campanha, enviadoEm: string) => void | Promise<void>;
  /**
   * 0.7.89: depois que o contato ficou COMPLETO (texto e anexos), com a conversa dele ainda aberta e antes do intervalo para o próximo: lê o número dele
   * (só leitura; abre e fecha "Dados do contato"). Melhor esforço com teto de tempo: nunca segura a campanha nem a faz falhar.
   */
  aposConcluir?: (item: ItemCampanha, campanha: Campanha) => Promise<void>;
}

/** Teto de tempo da leitura do número depois de cada contato (a campanha segue mesmo se a leitura travar). */
export const TETO_APOS_CONCLUIR_MS = 15_000;

/** Envio manual: depois de uma falha do CRM, por quanto tempo os próximos contatos nem tentam o CRM (vão direto para "aguardando"). */
export const JANELA_CRM_FORA_MS = 15_000;
export const MOTIVO_AGUARDANDO_CRM = 'Aguardando verificação do CRM';

/** Pausa por não conseguir conferir os agendamentos: o ciclo do follow-up/reativação tenta de novo sozinho (ver pausaBenigna). */
export const PREFIXO_PAUSA_CRM = 'CRM indisponível';
/** Pausa porque o automático não está no modo Ligado (Observação ou Desligado): nada é enviado. Benigna: não exige "Retomar". */
export const PREFIXO_PAUSA_MODO = 'automático em';

export type FaseExecucao = 'parada' | 'abrindo' | 'aguardando_envio' | 'aguardando_anexo' | 'rascunho_diferente' | 'intervalo' | 'concluida';

export interface EstadoExecutor {
  campanha: Campanha;
  fase: FaseExecucao;
  mensagem: string | null;
  itemAtual: ItemCampanha | null;
  /** Quando o intervalo libera o próximo (epoch ms). */
  liberaEm: number | null;
  enviosHoje: number;
  tetoDiario: number;
  envioAutomatico: boolean;
  /** Aviso solto do CRM (desde a 0.7.62 o envio manual não abre contato sem conferir: ver 'aguardando_crm'). Mantido por compatibilidade. */
  avisoTrava: string | null;
}

export type AcaoManual = 'pulado' | 'nao_cliente' | 'problema' | 'nao_enviar';

/** Erros do content script que indicam problema geral (não do contato): pausam sem marcar ninguém. */
const ERROS_GERAIS = new Set(['seletor', 'nao_pronto', 'ocupado', 'interno']);

/** O que o envio automático precisa saber da decisão: quando a conversa foi lida e qual foi a nossa última mensagem. */
async function baseDaDecisao(db: Banco, c: Campanha, item: ItemCampanha): Promise<BaseDaDecisao> {
  if (c.tipo === 'followup') {
    const f = (await listarFollowups(db)).filter((x) => x.chave === item.chave && x.estado === 'cobranca').sort((a, b) => b.atualizadoEm.localeCompare(a.atualizadoEm))[0];
    return f ? { desde: f.verificadoEm, ancoraTexto: textoEsperadoDe(f), ancoraEm: referenciaDe(f) } : { desde: null };
  }
  const r = await lerReativacao(db, item.chave);
  if (!r) return { desde: null };
  const ult = r.enviados[r.enviados.length - 1];
  return { desde: r.verificadoEm, ...(ult ? { ancoraTexto: ult.texto, ancoraEm: ult.em } : {}) };
}

export class Executor {
  private estado: EstadoExecutor;
  private readonly ouvintes = new Set<(e: EstadoExecutor) => void>();
  private cancelarTimer: (() => void) | null = null;
  private ativo = false;
  private avancando = false;
  /** Envio automático é OPCIONAL: desligado por padrão (envio manual). */
  private envioAutomatico = false;
  /** Última falha de conferência no CRM (envio manual): evita bater no CRM caído a cada contato da fila. */
  private crmFora: { em: number; motivo: string } | null = null;

  constructor(private readonly deps: DependenciasExecutor, campanha: Campanha) {
    this.estado = {
      campanha,
      fase: campanha.status === 'concluida' ? 'concluida' : 'parada',
      mensagem: campanha.motivoPausa,
      itemAtual: null,
      liberaEm: null,
      enviosHoje: 0,
      tetoDiario: 0,
      envioAutomatico: false,
      avisoTrava: null,
    };
  }

  private async gravarMarcador(emVoo: EmVoo | null): Promise<void> {
    if ((this.estado.campanha.emVoo ?? null) === emVoo) return;
    await this.gravar({ ...this.estado.campanha, emVoo });
  }

  /**
   * Se o painel foi fechado/travado com uma mensagem em voo, resolve isso ANTES de qualquer colagem:
   * consulta a conversa; saiu → registra como enviado; não achou → "revisar". Devolve false se não deu para
   * conferir (WhatsApp fechado etc.): a campanha não anda enquanto o marcador existir.
   */
  async reconciliar(): Promise<boolean> {
    const c = this.estado.campanha;
    const m = c.emVoo;
    if (!m) return true;
    const item = c.itens.find((i) => i.chave === m.chave);
    if (!item || item.status !== 'pendente') {
      await this.gravarMarcador(null);
      return true;
    }
    if (m.anexoIndice != null) {
      // O texto já saiu; o anexo estava em andamento quando o painel fechou. Não dá para provar se saiu: "revisar", sem reenviar nada.
      const agora = this.deps.agora();
      await this.gravar({
        ...marcarItem(c, item.chave, 'revisar', agora, `o painel fechou com o anexo ${m.anexoIndice + 1} em andamento e não dá para provar se saiu; não reenviei. Confira no WhatsApp`),
        emVoo: null,
      });
      return true;
    }
    const r = await this.deps.pedir({ tipo: 'consultarEnvio', nome: m.nome, texto: m.texto, idsAntes: m.idsAntes }, true);
    if (!r.ok) {
      this.publicar({
        mensagem: `Havia uma mensagem para "${m.nome}" em andamento quando o painel fechou e não consegui conferir a conversa (${r.erro}). Não colei nada. Abra o WhatsApp Web e use Retomar.`,
      });
      return false;
    }
    const agora = this.deps.agora();
    if (r.situacao === 'enviado') {
      await registrarEnvio(this.deps.db, { campanhaId: c.id, chave: item.chave, nome: item.nome, enviadoEm: agora.toISOString(), textoConfere: true });
      await this.depoisDoEnvio(item, c, agora.toISOString());
      if (this.temAnexos(c)) {
        // O texto saiu: grava o progresso e deixa o item pendente; o passo seguinte só continua pelos anexos (nunca reenvia o texto).
        await this.gravar({ ...comTextoEnviado(c, item.chave, 'texto confirmado ao reabrir o painel'), emVoo: null });
        return true;
      }
      const cfg = await lerConfig(this.deps.db);
      await this.gravar({
        ...marcarItem(c, item.chave, 'enviado', agora, 'confirmado ao reabrir o painel'),
        emVoo: null,
        ultimoEnvioEm: agora.toISOString(),
        intervaloAtualSeg: sortearIntervaloSeg(cfg, this.deps.aleatorio),
      });
      return true;
    }
    await this.gravar({
      ...marcarItem(c, item.chave, 'revisar', agora, 'o painel fechou com esta mensagem em andamento e não achei o envio na conversa; não reenviei. Confira no WhatsApp'),
      emVoo: null,
    });
    return true;
  }

  /** Resultado por texto (só local) e aviso à equipe. Nada disto pode derrubar o envio: o registro do envio já foi gravado. */
  private async depoisDoEnvio(item: ItemCampanha, c: Campanha, enviadoEm: string): Promise<void> {
    try {
      if (item.modelo.trim() !== '') await registrarEnvioDoTexto(this.deps.db, { id: `${c.id}:${item.chave}`, hash: hashDoModelo(item.modelo), chave: item.chave, enviadoEm, respondeuEm: null }, new Date(enviadoEm));
    } catch {
      /* contagem por texto é só informação */
    }
    try {
      if (this.deps.aoEnviar) await this.deps.aoEnviar(item, c, enviadoEm);
    } catch {
      /* a equipe fica sabendo na próxima sincronização */
    }
  }

  setEnvioAutomatico(ativo: boolean): void {
    this.envioAutomatico = ativo;
    this.publicar({ envioAutomatico: ativo });
  }

  get atual(): EstadoExecutor {
    return this.estado;
  }

  assinar(fn: (e: EstadoExecutor) => void): () => void {
    this.ouvintes.add(fn);
    fn(this.estado);
    return () => this.ouvintes.delete(fn);
  }

  private publicar(parcial: Partial<EstadoExecutor>): void {
    this.estado = { ...this.estado, ...parcial };
    // 0.7.90: a espera do intervalo libera o WhatsApp para a leitura (só leitura) do número da conversa aberta até 15 s antes do próximo contato; qualquer outra fase (abrindo, pausada, concluída) limpa.
    if (parcial.fase !== undefined) definirLivreAte(parcial.fase === 'intervalo' && this.estado.liberaEm != null ? this.estado.liberaEm - MARGEM_DO_PROXIMO_MS : null);
    for (const fn of this.ouvintes) fn(this.estado);
  }

  private async gravar(c: Campanha): Promise<void> {
    await salvarCampanha(this.deps.db, c);
    this.publicar({ campanha: c });
  }

  private limparTimer(): void {
    this.cancelarTimer?.();
    this.cancelarTimer = null;
  }

  /** Inicia ou retoma. Retomar zera o freio: o usuário confirmou que conferiu o WhatsApp. */
  async iniciar(): Promise<void> {
    if (this.ativo || this.estado.campanha.status === 'concluida') return;
    this.ativo = true;
    if (!(await this.reconciliar())) {
      this.ativo = false;
      return;
    }
    const faltando = await this.anexosAusentes();
    if (faltando.length > 0) {
      this.ativo = false;
      this.publicar({ mensagem: `Os arquivos anexados não estão neste computador (${faltando.join(', ')}). O backup não leva anexos: anexe de novo na campanha. Não enviei nada.` });
      return;
    }
    // Retomar também reconsidera quem ficou "aguardando o CRM" (nada foi aberto nem colado para eles).
    this.crmFora = null;
    const c0 = this.estado.campanha;
    await this.gravar({ ...c0, itens: this.devolvendoAguardandoCrm(c0), status: 'em_execucao', motivoPausa: null, problemasSeguidos: 0 });
    this.publicar({ mensagem: null });
    await this.avancar();
  }

  /** Itens que aguardavam o CRM voltam a 'pendente'. Só eles: enviado/em voo/revisar nunca mudam (nada duplica). */
  private devolvendoAguardandoCrm(c: Campanha): ItemCampanha[] {
    const em = this.deps.agora().toISOString();
    return c.itens.map((i) => (i.status === 'aguardando_crm' ? { ...i, status: 'pendente' as const, motivo: null, atualizadoEm: em } : i));
  }

  /** Botão "Conferir CRM novamente": devolve os que aguardavam o CRM a 'pendente' e tenta de novo agora. Devolve quantos voltaram. */
  async conferirCrmNovamente(): Promise<number> {
    if (this.ativo) return 0;
    const c = this.estado.campanha;
    const n = c.itens.filter((i) => i.status === 'aguardando_crm').length;
    if (n === 0) return 0;
    this.crmFora = null;
    await this.gravar({ ...c, itens: this.devolvendoAguardandoCrm(c), status: c.status === 'concluida' ? 'pausada' : c.status });
    await this.iniciar();
    return n;
  }

  async pausar(motivo: string | null = 'pausada por você'): Promise<void> {
    const estavaAguardando = this.estado.fase === 'aguardando_envio' ? this.estado.itemAtual : null;
    this.ativo = false;
    this.limparTimer();
    if (estavaAguardando) {
      const r = await this.deps.pedir({ tipo: 'limparCaixa', texto: textoDoItem(estavaAguardando) });
      // Só some o marcador se o texto era exatamente o nosso e foi apagado agora: nada ficou em voo.
      // Caixa vazia/editada = pode ter saído; o marcador fica e, ao retomar, a conversa é consultada.
      if (r.ok && r.limpou) await this.gravarMarcador(null);
    } else await this.deps.pedir({ tipo: 'pararObservacao' });
    const c = this.estado.campanha;
    if (c.status !== 'concluida') await this.gravar({ ...c, status: 'pausada', motivoPausa: motivo });
    this.publicar({ fase: c.status === 'concluida' ? 'concluida' : 'parada', mensagem: motivo, itemAtual: null, liberaEm: null });
  }

  /** Evento do content script: envio detectado, bloqueado antes do clique, não confirmado ou observação expirada. */
  async aoReceberEvento(ev: EventoConteudo): Promise<void> {
    if (ev.tipo === 'vitaZap:progressoVarredura') return;
    if (ev.tipo === 'vitaZap:anexoEnviado' || ev.tipo === 'vitaZap:anexoFalhou') return this.aoEventoDeAnexo(ev);
    const item = this.estado.itemAtual;
    if (!this.ativo || this.estado.fase !== 'aguardando_envio' || !item || ev.nome !== item.nome) return;

    if (ev.tipo === 'vitaZap:envioBloqueado') {
      // Nada foi clicado. Conta como problema (freio) e a campanha pausa para o atendente olhar.
      const motivo = `envio automático cancelado antes do clique (${ev.codigo}): ${ev.motivo}`;
      await this.gravarMarcador(null);
      await this.marcarComo(item, 'problema', motivo, true);
      if (this.ativo) await this.pausar(motivo);
      return;
    }
    if (ev.tipo === 'vitaZap:abriuProgramar') {
      // Nada foi programado nem enviado (o diálogo foi fechado ou deixado aberto). Revisar (nunca repetir sozinho), freio e pausa.
      const motivo = `abriu_programar: ${ev.motivo}`;
      await this.gravarMarcador(null);
      await this.marcarComo(item, 'revisar', motivo, true);
      if (this.ativo) await this.pausar(motivo);
      return;
    }
    if (ev.tipo === 'vitaZap:envioNaoConfirmado') {
      // Clicou e não viu sair: PODE ter saído. Revisar (nunca reenviar sozinho), conta no freio e pausa.
      const motivo = `envio_nao_confirmado: ${ev.motivo}`;
      await this.gravarMarcador(null);
      await this.marcarComo(item, 'revisar', motivo, true);
      if (this.ativo) await this.pausar(motivo);
      return;
    }
    if (ev.tipo === 'vitaZap:observacaoExpirada') {
      const motivo = `sem confirmação do envio de "${item.nome}" depois de 30 min: confira no WhatsApp se saiu`;
      await this.gravarMarcador(null);
      await this.marcarComo(item, 'revisar', motivo, false);
      if (this.ativo) await this.pausar(motivo);
      return;
    }

    const agora = this.deps.agora();
    const c = this.estado.campanha;
    await registrarEnvio(this.deps.db, {
      campanhaId: c.id,
      chave: item.chave,
      nome: item.nome,
      enviadoEm: agora.toISOString(),
      textoConfere: ev.textoConfere,
      // 0.7.73: só para o relatório da campanha ("manual" ou "automático"); não muda nada no envio.
      modo: (this.deps.obterEnvioAutomatico ? this.deps.obterEnvioAutomatico() : this.envioAutomatico) ? 'automatico' : 'manual',
    });
    await this.depoisDoEnvio(item, c, agora.toISOString());
    if (this.temAnexos(c)) {
      // Texto enviado: registra o progresso (o item segue pendente) e segue para os anexos, um por vez.
      await this.gravar({ ...comTextoEnviado(c, item.chave, ev.textoConfere ? null : 'texto enviado foi editado'), emVoo: null });
      this.publicar({ itemAtual: item });
      await this.proximoAnexo(item.chave);
      return;
    }
    const marcada = marcarItem(c, item.chave, 'enviado', agora, ev.textoConfere ? null : 'texto enviado foi editado');
    const cfg = await lerConfig(this.deps.db);
    await this.gravar({
      ...marcada,
      emVoo: null,
      ultimoEnvioEm: agora.toISOString(),
      intervaloAtualSeg: sortearIntervaloSeg(cfg, this.deps.aleatorio),
    });
    this.publicar({ itemAtual: null });
    await this.depoisDeConcluir(item, c);
    await this.avancar();
  }

  /** 0.7.89: leitura do número do contato que acabou de ser concluído (ver `aposConcluir`). Nunca lança e nunca passa do teto. */
  private async depoisDeConcluir(item: ItemCampanha, c: Campanha): Promise<void> {
    if (!this.deps.aposConcluir || !this.ativo) return;
    let pararDeEsperar: () => void = () => undefined;
    const teto = new Promise<void>((ok) => {
      pararDeEsperar = this.deps.agendar(ok, TETO_APOS_CONCLUIR_MS);
    });
    try {
      await Promise.race([this.deps.aposConcluir(item, c).catch(() => undefined), teto]);
    } finally {
      pararDeEsperar();
    }
  }

  // ── Anexos (0.7.65) ─────────────────────────────────────────────────────────────────────────────────────────────

  private temAnexos(c: Campanha): boolean {
    return (c.anexos?.length ?? 0) > 0;
  }

  /** Nomes dos anexos cujo arquivo (Blob) não está guardado neste computador (ex.: depois de restaurar um backup). */
  async anexosAusentes(): Promise<string[]> {
    const c = this.estado.campanha;
    const faltam: string[] = [];
    for (const a of c.anexos ?? []) if (!(await lerAnexoGuardado(this.deps.db, c.id, a.id))) faltam.push(a.nome);
    return faltam;
  }

  /** Troca os anexos da campanha (só parada e sem ninguém no meio dos anexos). `guardar` grava os Blobs, e só roda se a troca é permitida. */
  async definirAnexos(anexos: Campanha['anexos'], guardar: () => Promise<void> = async () => undefined): Promise<boolean> {
    const c = this.estado.campanha;
    if (this.ativo || c.itens.some((i) => i.progresso?.textoEnviado)) return false;
    await guardar();
    await this.gravar({ ...c, anexos: anexos && anexos.length > 0 ? anexos : undefined });
    return true;
  }

  /** Falha do anexo `indice`: NUNCA reenvia nada. O contato vai para "revisar" (progresso preservado), conta no freio e a campanha pausa. */
  private async falhaDoAnexo(item: ItemCampanha, indice: number, motivo: string): Promise<void> {
    const c = this.estado.campanha;
    const saiu = c.itens.find((i) => i.chave === item.chave)?.progresso?.anexosEnviados ?? indice;
    const texto = `anexo ${indice + 1}: ${motivo}. O texto já foi enviado${saiu > 0 ? ` e ${saiu} anexo(s)` : ''}; não reenviei o que já saiu`;
    await this.gravarMarcador(null);
    await this.marcarComo(item, 'revisar', texto, true);
    if (this.ativo) await this.pausar(texto);
  }

  private async arquivoParaColar(c: Campanha, indice: number): Promise<ArquivoParaColar | null> {
    const meta = c.anexos?.[indice];
    if (!meta) return null;
    const g = await lerAnexoGuardado(this.deps.db, c.id, meta.id);
    if (!g) return null;
    return { nome: meta.nome, tipo: meta.tipo, tamanho: meta.tamanho, base64: await blobParaBase64(g.blob) };
  }

  /** Cola o próximo anexo pendente do contato (ou fecha o item se todos saíram). */
  private async proximoAnexo(chave: string): Promise<void> {
    if (!this.ativo) return;
    const c = this.estado.campanha;
    const item = c.itens.find((i) => i.chave === chave);
    if (!item || item.status !== 'pendente' || !item.progresso?.textoEnviado) return;
    const total = c.anexos?.length ?? 0;
    const indice = item.progresso.anexosEnviados;
    if (indice >= total) {
      const agora = this.deps.agora();
      const cfg = await lerConfig(this.deps.db);
      await this.gravar({
        ...marcarItem(c, chave, 'enviado', agora, item.motivo),
        emVoo: null,
        ultimoEnvioEm: agora.toISOString(),
        intervaloAtualSeg: sortearIntervaloSeg(cfg, this.deps.aleatorio),
      });
      this.publicar({ itemAtual: null });
      await this.depoisDeConcluir(item, c);
      await this.avancar();
      return;
    }
    const envioAuto = this.deps.obterEnvioAutomatico ? this.deps.obterEnvioAutomatico() : this.envioAutomatico;
    this.publicar({ fase: 'aguardando_anexo', itemAtual: item, liberaEm: null, mensagem: null });
    const arquivo = await this.arquivoParaColar(c, indice);
    if (!arquivo) {
      await this.falhaDoAnexo(item, indice, `o arquivo "${c.anexos?.[indice]?.nome ?? '?'}" não está guardado neste computador (o backup não leva anexos)`);
      return;
    }
    await this.gravarMarcador({ chave, nome: item.nome, texto: '', idsAntes: null, desde: this.deps.agora().toISOString(), anexoIndice: indice });
    let r: RespostaConteudo;
    try {
      r = await this.deps.pedir({ tipo: 'colarAnexo', nome: item.nome, arquivo, indice, total, envioAutomatico: envioAuto }, true);
    } catch (e) {
      r = { ok: false, codigo: 'interno', erro: e instanceof Error ? e.message : String(e) };
    }
    if (!this.ativo) return; // pausado: o marcador fica e, ao retomar, o anexo vai para "revisar" (nunca reenvia sozinho)
    if (!r.ok) await this.falhaDoAnexo(item, indice, r.erro);
    // r.ok: a prévia está pronta; o desfecho chega por evento (anexoEnviado/anexoFalhou).
  }

  private async aoEventoDeAnexo(ev: Extract<EventoConteudo, { tipo: 'vitaZap:anexoEnviado' | 'vitaZap:anexoFalhou' }>): Promise<void> {
    const item = this.estado.itemAtual;
    if (!this.ativo || this.estado.fase !== 'aguardando_anexo' || !item || ev.nome !== item.nome) return;
    const atual = this.estado.campanha.itens.find((i) => i.chave === item.chave)?.progresso?.anexosEnviados;
    if (atual !== ev.indice) return; // evento de outro anexo (atrasado/repetido): ignora
    if (ev.tipo === 'vitaZap:anexoFalhou') {
      await this.falhaDoAnexo(item, ev.indice, `${ev.codigo}: ${ev.motivo}`);
      return;
    }
    await this.gravar({ ...comAnexoEnviado(this.estado.campanha, item.chave, ev.indice), emVoo: null });
    await this.proximoAnexo(item.chave);
  }

  /** Botões Pular / Não é cliente / Problema / Não enviar mais. */
  async acao(tipo: AcaoManual, motivo: string | null = null, escolha: EscolhaBloqueio = ESCOLHA_DEFINITIVA): Promise<void> {
    const item = this.estado.itemAtual;
    if (!item || this.estado.fase !== 'aguardando_envio') return;
    await this.deps.pedir({ tipo: 'limparCaixa', texto: textoDoItem(item) });
    await this.gravarMarcador(null); // decisão explícita do atendente: nada mais em voo
    if (await this.marcar(item, tipo, motivo, escolha)) await this.avancar();
  }

  /** Pula um item específico da campanha (remove dos próximos disparos). */
  async pularItem(chave: string, motivo: string = 'removido por você da lista'): Promise<void> {
    const c = this.estado.campanha;
    const novosItens = c.itens.map((i) =>
      i.chave === chave && (i.status === 'pendente' || i.status === 'problema' || i.status === 'revisar')
        ? { ...i, status: 'pulado' as const, motivo, atualizadoEm: this.deps.agora().toISOString() }
        : i,
    );
    await this.gravar({ ...c, itens: novosItens });
  }

  /** Bloqueia o contato (não enviar mais) e marca como 'nao_enviar' na campanha. */
  async bloquearItem(chave: string, motivo: string = 'não enviar mais', escolha: EscolhaBloqueio = ESCOLHA_DEFINITIVA): Promise<void> {
    const item = this.estado.campanha.itens.find((i) => i.chave === chave);
    if (item) {
      await marcarNaoEnviar(this.deps.db, novoNaoEnviar({ chave: item.chave, nome: item.nome, motivo, origem: origemDaCampanha(this.estado.campanha) }, escolha, this.deps.agora()));
    }
    const c = this.estado.campanha;
    const novosItens = c.itens.map((i) =>
      i.chave === chave && (i.status === 'pendente' || i.status === 'problema' || i.status === 'revisar')
        ? { ...i, status: 'nao_enviar' as const, motivo, atualizadoEm: this.deps.agora().toISOString() }
        : i,
    );
    await this.gravar({ ...c, itens: novosItens });
  }

  /** Edita o primeiro nome de um item antes do envio. */
  async editarItem(chave: string, novoPrimeiroNome: string): Promise<void> {
    const c = this.estado.campanha;
    const novosItens = c.itens.map((i) =>
      i.chave === chave && (i.status === 'pendente' || i.status === 'problema')
        ? { ...i, primeiroNome: novoPrimeiroNome }
        : i,
    );
    await this.gravar({ ...c, itens: novosItens });
  }

  /** Recoloca um item (problema ou pulado) de volta como pendente. */
  async recolocarPendente(chave: string): Promise<void> {
    const c = this.estado.campanha;
    const novosItens = c.itens.map((i) =>
      i.chave === chave && (i.status === 'problema' || i.status === 'pulado' || i.status === 'revisar')
        ? { ...i, status: 'pendente' as const, motivo: null, atualizadoEm: this.deps.agora().toISOString() }
        : i,
    );
    await this.gravar({ ...c, itens: novosItens, problemasSeguidos: 0, status: c.status === 'concluida' ? 'pausada' : c.status });
  }

  /** Recoloca todos os itens com problema de volta para pendente e zera o freio de problemas. */
  /** Ordena os itens pendentes por data decrescente (mais recente primeiro) e desempata por nome. */
  async ordenarPendentesPorData(mapaDatas: Map<string, string | null>): Promise<void> {
    const c = this.estado.campanha;
    const processados = c.itens.filter((i) => i.status !== 'pendente');
    const pendentes = c.itens
      .filter((i) => i.status === 'pendente')
      .sort((a, b) => {
        const dataA = a.ultimaConversa ?? mapaDatas.get(a.chave) ?? '';
        const dataB = b.ultimaConversa ?? mapaDatas.get(b.chave) ?? '';
        if (dataA && dataB && dataA !== dataB) return dataB.localeCompare(dataA);
        if (dataA && !dataB) return -1;
        if (!dataA && dataB) return 1;
        return a.nome.localeCompare(b.nome, 'pt-BR');
      });
    await this.gravar({ ...c, itens: [...processados, ...pendentes] });
  }

  async recolocarProblemasComoPendentes(): Promise<void> {
    const c = this.estado.campanha;
    const novosItens = c.itens.map((i) =>
      i.status === 'problema' ? { ...i, status: 'pendente' as const, motivo: null } : i,
    );
    await this.gravar({ ...c, itens: novosItens, problemasSeguidos: 0, status: c.status === 'concluida' ? 'pausada' : c.status });
  }

  /** Marca o item. Devolve false se o freio parou a campanha. */
  private async marcar(item: ItemCampanha, tipo: AcaoManual, motivo: string | null, escolha: EscolhaBloqueio = ESCOLHA_DEFINITIVA): Promise<boolean> {
    const agora = this.deps.agora();
    if (tipo === 'nao_cliente' || tipo === 'nao_enviar') {
      // "Não é cliente" é sempre definitivo; só o "Não enviar mais" aceita prazo.
      await marcarNaoEnviar(
        this.deps.db,
        novoNaoEnviar({ chave: item.chave, nome: item.nome, motivo: tipo === 'nao_cliente' ? 'não é cliente' : 'não enviar mais', origem: origemDaCampanha(this.estado.campanha) }, tipo === 'nao_cliente' ? ESCOLHA_DEFINITIVA : escolha, agora),
      );
    }
    return this.marcarComo(item, tipo, motivo);
  }

  /** Grava o status do item e aplica o freio. Devolve false se a campanha parou (freio acionado). */
  private async marcarComo(item: ItemCampanha, status: Exclude<StatusItem, 'pendente' | 'enviado'>, motivo: string | null, contaNoFreio?: boolean): Promise<boolean> {
    const agora = this.deps.agora();
    const c = marcarItem(this.estado.campanha, item.chave, status, agora, motivo, contaNoFreio);
    await this.gravar(c);
    this.publicar({ itemAtual: null });
    if (c.status === 'pausada') {
      // Freio acionado.
      this.ativo = false;
      this.limparTimer();
      this.publicar({ fase: 'parada', mensagem: c.motivoPausa });
      return false;
    }
    return true;
  }

  private async avancar(): Promise<void> {
    if (!this.ativo || this.avancando) return;
    this.avancando = true;
    try {
      await this.passo();
    } finally {
      this.avancando = false;
    }
  }

  /** Relê a conversa (só leitura) e confere com a decisão. 'ok' = pode seguir; qualquer outra coisa = o item já foi tratado aqui. */
  private async relerAntesDeEnviar(item: ItemCampanha, c: Campanha): Promise<'ok' | 'tratado'> {
    const base = await baseDaDecisao(this.deps.db, c, item);
    this.publicar({ fase: 'abrindo', itemAtual: item, liberaEm: null, mensagem: null });
    let r: RespostaConteudo;
    try {
      r = await this.deps.pedir({ tipo: 'lerConversa', nome: item.nome }, true);
    } catch (e) {
      r = { ok: false, codigo: 'interno', erro: e instanceof Error ? e.message : String(e) };
    }
    if (!this.ativo) {
      this.publicar({ itemAtual: null });
      return 'tratado';
    }
    if (!r.ok) {
      this.publicar({ itemAtual: null });
      if (ERROS_GERAIS.has(r.codigo)) {
        await this.pausar(r.erro);
        return 'tratado';
      }
      // Identidade da conversa não confere, grupo, nome repetido: nada colado, vai para "revisar" (não conta no freio).
      if (await this.marcarComo(item, 'revisar', `não enviei: não consegui reler a conversa antes de enviar (${r.erro})`)) await this.passo();
      return 'tratado';
    }
    const v = conferirAntesDeEnviar(r.mensagens ?? [], base);
    if (v.ok) return 'ok';
    this.publicar({ itemAtual: null });
    const motivo = v.respondeu ? `${MOTIVO_CLIENTE_RESPONDEU}: ${v.motivo}` : `não enviei: ${v.motivo}`;
    if (await this.marcarComo(item, 'pulado', motivo)) await this.passo();
    return 'tratado';
  }

  private async passo(): Promise<void> {
    this.limparTimer();
    const { db } = this.deps;
    const agora = this.deps.agora();
    let c = this.estado.campanha;

    const [envios, cfg, naoEnviar] = await Promise.all([listarEnvios(db), lerConfig(db), listarNaoEnviar(db)]);
    const enviosHoje = contarEnviosHoje(envios, agora);
    this.publicar({ enviosHoje, tetoDiario: cfg.tetoDiario });

    // Próximo contato, revalidado agora (pode ter mudado desde a aprovação).
    const bloqueados = new Set(naoEnviar.map((n) => n.chave));
    const ultimo = ultimoEnvioPorChave(envios);
    // Campanha comum: piso fixo de 14 dias entre campanhas. Follow-up: o disparo original JÁ é recente por definição,
    // então vale o intervalo mínimo entre contatos escolhido para o follow-up (X dias, gravado em filtros).
    const limiteSemRepetir = c.tipo != null ? Math.max(1, c.filtros.excluirContatadosHaDias) : diasSemRepetir(c.filtros);
    const idsEnviados = new Set(envios.map((e) => e.id));
    let item = proximoPendente(c);
    while (item) {
      // 0.7.65: o texto deste contato JÁ saiu (retomada com anexos pendentes). Nada de reenviar o texto: só os anexos faltantes, e só
      // se ele não entrou em "não enviar mais" nesse meio-tempo (a checagem de "contatado recentemente" seria a do nosso próprio texto).
      if (item.progresso?.textoEnviado) {
        if (!bloqueados.has(item.chave)) break;
        c = marcarItem(c, item.chave, 'revisar', agora, 'marcado "Não enviar mais" depois do texto; os anexos que faltavam não foram enviados');
        item = proximoPendente(c);
        continue;
      }
      const ultimoEnvio = ultimo.get(item.chave);
      let motivo: string | null = null;
      let status: 'pulado' | 'nao_enviar' | 'enviado' | null = null;
      if (idsEnviados.has(`${c.id}:${item.chave}`)) {
        status = 'enviado';
        motivo = 'já registrado nesta campanha';
      } else if (bloqueados.has(item.chave)) {
        status = 'nao_enviar';
        motivo = 'marcado "Não enviar mais"';
      } else if (ultimoEnvio && diferencaDias(hojeNoFuso(agora), hojeNoFuso(new Date(ultimoEnvio))) < limiteSemRepetir) {
        status = 'pulado';
        motivo = 'recebeu outra campanha recentemente';
      }
      if (!status) break;
      c = marcarItem(c, item.chave, status, agora, motivo);
      item = proximoPendente(c);
    }
    if (c !== this.estado.campanha) await this.gravar(c);

    if (!item) {
      const aguardando = c.itens.filter((i) => i.status === 'aguardando_crm').length;
      if (aguardando > 0) {
        // Ninguém foi perdido nem enviado: ficam esperando o CRM. A campanha NÃO conclui; "Conferir CRM novamente" ou Retomar tenta de novo.
        await this.pausar(`${MOTIVO_AGUARDANDO_CRM}: ${aguardando} contato(s) não foram abertos nem enviados porque o CRM não respondeu. Use "Conferir CRM novamente" quando ele voltar.`);
        return;
      }
      this.ativo = false;
      await this.gravar({ ...c, status: 'concluida', motivoPausa: null });
      this.publicar({ fase: 'concluida', itemAtual: null, liberaEm: null, mensagem: 'Campanha concluída.' });
      return;
    }

    if (item.progresso?.textoEnviado) {
      await this.proximoAnexo(item.chave);
      return;
    }

    const v = podeAbrirProximo(
      { enviosHoje, ultimoEnvioEm: c.ultimoEnvioEm, intervaloAtualSeg: c.intervaloAtualSeg, problemasSeguidos: c.problemasSeguidos },
      cfg,
      agora,
    );
    if (!v.pode) {
      if (v.tipo === 'intervalo') {
        this.publicar({ fase: 'intervalo', liberaEm: agora.getTime() + v.esperarMs, mensagem: null });
        this.cancelarTimer = this.deps.agendar(() => void this.avancar(), v.esperarMs);
        return;
      }
      await this.pausar(v.motivo);
      return;
    }

    const envioAuto = this.deps.obterEnvioAutomatico ? this.deps.obterEnvioAutomatico() : this.envioAutomatico;
    // v0.7.59: o envio AUTOMÁTICO do follow-up e da reativação só acontece no modo Ligado (Observação e Desligado nunca enviam, nem se
    // um Executor ficou rodando de antes). Campanha comum e envio manual (você aperta o Enter) não mudam.
    if (envioAuto && c.tipo != null) {
      const cfg = c.tipo === 'followup' ? await lerConfigFollowup(db) : await lerConfigReativacao(db);
      if (!podeEnviar(cfg)) {
        await this.pausar(`${PREFIXO_PAUSA_MODO} ${ROTULO_MODO[cfg.automatico]}: o envio automático só acontece no modo Ligado`);
        return;
      }
    }
    // Envio MANUAL com o CRM caído há pouco: nem tenta de novo para cada contato; todos vão para "aguardando" (nada aberto/colado).
    if (!envioAuto && this.crmFora && agora.getTime() - this.crmFora.em < JANELA_CRM_FORA_MS) {
      if (await this.marcarComo(item, 'aguardando_crm', `${MOTIVO_AGUARDANDO_CRM}: ${this.crmFora.motivo}`)) await this.passo();
      return;
    }
    // Equipe (v0.7.60), ANTES de abrir o contato: "não enviar mais" de qualquer atendente e contato recente de qualquer atendente.
    // CRM sem resposta: automático PAUSA; manual (0.7.62) NÃO abre nem cola: o contato fica "aguardando verificação do CRM".
    const semResposta: string[] = [];
    let equipeFora = false;
    if (this.deps.equipe) {
      let q: ResultadoEquipe;
      try {
        q = await this.deps.equipe(item, c, limiteSemRepetir);
      } catch (e) {
        q = { tipo: 'indisponivel', motivo: e instanceof Error ? e.message : String(e) };
      }
      if (!this.ativo) return;
      if (q.tipo === 'bloqueado') {
        if (await this.marcarComo(item, q.status, q.motivo)) await this.passo();
        return;
      }
      if (q.tipo === 'indisponivel') {
        if (envioAuto) {
          await this.pausar(`${PREFIXO_PAUSA_CRM}: não envio sem conferir o "não enviar mais" e os contatos da equipe (${q.motivo})`);
          return;
        }
        equipeFora = true;
        semResposta.push(`"não enviar mais" e contatos da equipe (${q.motivo})`);
      }
    }
    // Trava de agendamento, ANTES de abrir o contato (e de novo a cada passo: depois de esperar o intervalo o CRM pode ter mudado).
    if (this.deps.trava) {
      let t: ResultadoTrava;
      try {
        t = await this.deps.trava(item, c);
      } catch (e) {
        t = { tipo: 'indisponivel', motivo: e instanceof Error ? e.message : String(e) };
      }
      if (!this.ativo) return;
      if (t.tipo === 'agendado') {
        if (await this.marcarComo(item, 'pulado', t.motivo)) await this.passo();
        return;
      }
      if (t.tipo === 'indisponivel') {
        if (envioAuto) {
          await this.pausar(`${PREFIXO_PAUSA_CRM}: não envio sem conferir os agendamentos (${t.motivo})`);
          return;
        }
        semResposta.push(`agendamentos (${t.motivo})`);
      }
    }
    if (semResposta.length > 0) {
      const motivo = `não consegui conferir ${semResposta.join(' e ')}`;
      // Só a falha da EQUIPE (consulta ao CRM em si) vale para os próximos contatos; trava incompleta é por contato.
      if (equipeFora) this.crmFora = { em: agora.getTime(), motivo };
      if (await this.marcarComo(item, 'aguardando_crm', `${MOTIVO_AGUARDANDO_CRM}: ${motivo}`)) await this.passo();
      return;
    }
    this.crmFora = null;
    if (this.estado.avisoTrava !== null) this.publicar({ avisoTrava: null });
    // v0.7.59: RELER a conversa imediatamente antes de cada envio AUTOMÁTICO (este é o ponto ÚNICO por onde o follow-up e a reativação
    // passam; não há segundo caminho de clique). A última mensagem tem que continuar sendo nossa e o cliente não pode ter respondido
    // desde a decisão. Respondeu: não envia e o contato volta para a classificação. Dúvida: não envia.
    if (envioAuto && c.tipo != null) {
      const seguir = await this.relerAntesDeEnviar(item, c);
      if (seguir !== 'ok') return;
    }
    await this.abrirEColarItem(item, envioAuto, false);
  }

  /** Abre a conversa do item e cola o texto (ou, com `substituir` explícito no manual, troca o rascunho diferente). */
  private async abrirEColarItem(item: ItemCampanha, envioAuto: boolean, substituir: boolean): Promise<void> {
    this.publicar({ fase: 'abrindo', itemAtual: item, liberaEm: null, mensagem: null });
    const texto = textoDoItem(item);
    // Marcador "em voo": ANTES de colar. A foto dos ids chega na resposta (a conversa só abre lá dentro).
    const marcador: EmVoo = { chave: item.chave, nome: item.nome, texto, idsAntes: null, desde: this.deps.agora().toISOString() };
    await this.gravarMarcador(marcador);
    let r: RespostaConteudo;
    try {
      r = await this.deps.pedir({ tipo: 'abrirEColar', nome: item.nome, texto, envioAutomatico: envioAuto, ...(substituir && !envioAuto ? { substituirRascunho: true } : {}) }, true);
    } catch (e) {
      r = { ok: false, codigo: 'interno', erro: e instanceof Error ? e.message : String(e) };
    }
    if (!this.ativo) {
      // Pausado enquanto abria: se colou, tira o texto; o marcador só some se a caixa foi mesmo limpa.
      if (r.ok) {
        const l = await this.deps.pedir({ tipo: 'limparCaixa', texto });
        if (l.ok && l.limpou) await this.gravarMarcador(null);
      } else if (r.codigo !== 'interno') await this.gravarMarcador(null);
      return;
    }
    if (r.ok) {
      await this.gravarMarcador({ ...marcador, idsAntes: r.idsAntes ?? null });
      this.publicar({ fase: 'aguardando_envio', itemAtual: item, mensagem: null });
      return;
    }
    // Erro 'interno' pode ter acontecido depois de colar: o marcador fica (a retomada consulta a conversa).
    // Qualquer outro erro é anterior à colagem (ou o content script já limpou a caixa).
    if (r.codigo !== 'interno') await this.gravarMarcador(null);
    // Rascunho diferente na caixa: nada foi tocado. Envio automático NUNCA substitui: o item vai para "revisar" (não conta no
    // freio) e a campanha segue. No manual de campanha comum o atendente decide (Manter / Substituir).
    if (r.codigo === 'rascunho_diferente') {
      if (envioAuto || this.estado.campanha.tipo != null) {
        if (await this.marcarComo(item, 'revisar', `${r.erro} Não substituí: confira no WhatsApp.`)) await this.passo();
        return;
      }
      this.publicar({ fase: 'rascunho_diferente', itemAtual: item, mensagem: r.erro });
      return;
    }
    if (ERROS_GERAIS.has(r.codigo)) {
      this.publicar({ itemAtual: null });
      await this.pausar(r.erro);
      return;
    }
    // Sem sinal positivo de conversa individual: não colou, vai para "revisar" e NÃO conta no freio.
    if (r.codigo === 'nao_confirmado') {
      if (await this.marcarComo(item, 'revisar', r.erro)) await this.passo();
      return;
    }
    if (await this.marcar(item, 'problema', r.erro)) await this.passo();
  }

  /** Atendente escolheu "Manter o rascunho": nada é escrito; o item fica em "revisar" (não conta no freio) e a campanha segue. */
  async manterRascunho(): Promise<void> {
    const item = this.estado.itemAtual;
    if (!item || this.estado.fase !== 'rascunho_diferente') return;
    if (await this.marcarComo(item, 'revisar', 'rascunho do atendente mantido na caixa; decida no WhatsApp')) await this.avancar();
  }

  /**
   * Atendente escolheu "Substituir pelo texto da campanha" (clique explícito). Só escreve na caixa; quem envia segue sendo o
   * atendente (Enter). Nunca no automático.
   */
  async substituirRascunho(): Promise<void> {
    const item = this.estado.itemAtual;
    if (!item || this.estado.fase !== 'rascunho_diferente' || !this.ativo) return;
    const envioAuto = this.deps.obterEnvioAutomatico ? this.deps.obterEnvioAutomatico() : this.envioAutomatico;
    if (envioAuto) return;
    await this.abrirEColarItem(item, false, true);
  }
}
