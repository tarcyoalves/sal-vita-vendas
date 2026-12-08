// Telefone da conversa aberta, descoberto sozinho (0.7.80). Duas fontes, nesta ordem:
//  1) o `data-id` das mensagens (`true_<número>@c.us_...`): leitura pura do que o WhatsApp já desenhou (`@lid` e grupos `@g.us` não são telefone) — isto já
//     está em conversa-aberta.ts e chega aqui como `ref.telefone`;
//  2) sem número ali, abre "Dados do contato" (clique no cabeçalho), lê o número exibido e fecha — no MÁXIMO uma vez por contato a cada 7 dias (se a leitura falhar, de novo só depois de 1 dia), só com a
//     conversa parada (nada de envio, varredura, conferência, triagem ou painel usando o WhatsApp) e só se o atendente não estiver digitando. Desde a
//     0.7.85, para toda conversa individual (antes só "CLIENTE" ou contato anotado); grupo nunca.
// O telefone novo é guardado no contato (origem 'automatico') pela memória de telefones (telefone-conhecido.ts) e vai para a Carteira. Um telefone lido
// sozinho NUNCA vincula o lead sem perguntar (ver `confirmarVinculo`).

import { chaveDaConversa } from '../../shared/crm-regras';
import { acharContato } from '../../shared/crm-contatos';
import { CHAVES_CRM } from '../../shared/crm-remoto';
import type { RefContato } from '../../shared/crm-tipos';
import type { ArmazemChaves } from '../../shared/leads';
import { decidirLeituraAutomatica, marcarFalha, marcarLeitura, marcarNaoVincular, marcarSucesso, normalizarMapaTelefone, podeAbrirDados, TEXTO_MOTIVO_ESPERA, vinculaSemPerguntar, type DecisaoLeitura, type LeituraDados, type MapaTelefoneLido, type MotivoLeitura, type TravaPainelLida } from '../../shared/telefone-auto';
import { lerTravaDoPainel, marcarLendoDados, operacaoEmAndamentoAgora, terminouUltimaOperacaoEm } from '../ocupacao';
import { encontrar } from '../selectors';
import type { Estado } from './estado';

export interface DepsTelefoneAuto {
  estado: Estado;
  agora: () => number;
  /** Abre "Dados do contato", lê o número e fecha (dados-do-contato.ts). Pode devolver só o telefone ou, melhor, o telefone com o motivo da falha. */
  lerDados: () => Promise<string | null | LeituraDados>;
  /** Redesenha (o telefone novo muda a faixa do lead). */
  aoMudar: () => void;
  /** Quanto a conversa precisa estar aberta antes de abrir os Dados (as mensagens levam um instante para aparecer). */
  esperaMs?: number;
}

const DIGITACAO_RECENTE_MS = 5000;
/** Quanto a conversa precisa estar aberta antes de ler (as mensagens e o cabeçalho levam um instante para aparecer). */
export const ESPERA_PADRAO_MS = 1200;
/** A trava do painel é relida no máximo a cada tanto (só quando há uma conversa sem número aberta; sem relógio novo: pega carona no ciclo que já existe). */
const RELER_TRAVA_MS = 5000;

export class TelefoneAutomatico {
  private chaveAtual = '';
  private abertaEm = 0;
  private lendo = false;
  private readonly feitos = new Set<string>();
  private mapa: MapaTelefoneLido = {};
  private trava: TravaPainelLida | null = null;
  private travaLidaEm = -Infinity;
  private lendoTrava = false;
  private refAtual: RefContato | null = null;
  private motivo: string | null = null;
  private ultimaTecla = 0;
  private readonly aoTecla = (): void => {
    this.ultimaTecla = this.d.agora();
  };

  constructor(private readonly d: DepsTelefoneAuto) {
    document.addEventListener('input', this.aoTecla, true);
    const arm = this.armazem();
    if (arm) void arm.lerChave(CHAVES_CRM.telefoneLido).then((m) => (this.mapa = { ...normalizarMapaTelefone(m), ...this.mapa })).catch(() => undefined);
  }

  parar(): void {
    document.removeEventListener('input', this.aoTecla, true);
  }

  private armazem(): Pick<ArmazemChaves, 'lerChave' | 'gravarChave'> | null {
    const r = this.d.estado.repo as unknown as Partial<ArmazemChaves>;
    return typeof r.lerChave === 'function' && typeof r.gravarChave === 'function' ? (r as ArmazemChaves) : null;
  }

  private guardar(): void {
    void this.armazem()?.gravarChave(CHAVES_CRM.telefoneLido, this.mapa).catch(() => undefined);
  }

  private digitando(): boolean {
    const caixa = encontrar(document, 'caixaMensagem');
    if ((caixa?.textContent ?? '').trim() !== '') return true;
    return this.d.agora() - this.ultimaTecla < DIGITACAO_RECENTE_MS;
  }

  /** Um telefone lido SOZINHO não vincula o lead sem perguntar (só quem já tinha o telefone de antes, ou digitado à mão, vincula como antes). */
  confirmarVinculo(ref: RefContato): boolean {
    return !vinculaSemPerguntar(acharContato(this.d.estado.dados, ref));
  }

  /** 0.7.83: o usuário clicou em "Ler telefone desta conversa": o resultado conta como a leitura do contato (sucesso vale 7 dias; falha, 1 dia). */
  registrarLeitura(ref: RefContato, r: LeituraDados): void {
    const chave = chaveDaConversa(ref.nome);
    this.mapa = r.telefone ? marcarSucesso(this.mapa, chave, this.d.agora()) : marcarFalha(this.mapa, chave, this.d.agora(), r.motivo);
    if (r.telefone) this.feitos.add(chave);
    this.guardar();
  }

  /** O usuário já respondeu "Não" para este contato. */
  recusado(ref: RefContato): boolean {
    return this.mapa[chaveDaConversa(ref.nome)]?.naoVincular === true;
  }

  recusar(ref: RefContato): void {
    this.mapa = marcarNaoVincular(this.mapa, chaveDaConversa(ref.nome), this.d.agora());
    this.guardar();
  }

  /**
   * A cada ciclo, com a conversa aberta. `ref.telefone` vem do nome, do `data-id` das mensagens, dos Dados abertos ou da memória: se já há número, não
   * há nada a fazer. Sem número, tenta os Dados do contato (uma vez por conversa aberta, e no máximo 1 vez a cada 7 dias por contato).
   */
  atualizar(ref: RefContato | null): void {
    this.avaliar(ref, false);
  }

  /** `assincrono`: veio de uma leitura que acabou fora do ciclo; se o motivo mudou, manda redesenhar (no ciclo normal a faixa é desenhada logo depois). */
  private avaliar(ref: RefContato | null, assincrono: boolean): void {
    this.refAtual = ref;
    if (!ref) {
      this.chaveAtual = '';
      this.definirMotivo(null, assincrono);
      return;
    }
    const chave = chaveDaConversa(ref.nome);
    if (chave !== this.chaveAtual) {
      this.chaveAtual = chave;
      this.abertaEm = this.d.agora();
    }
    if (ref.telefone || this.lendo || this.feitos.has(chave)) {
      this.definirMotivo(null, assincrono);
      return;
    }
    if (this.d.agora() - this.abertaEm < (this.d.esperaMs ?? ESPERA_PADRAO_MS)) return;
    // 0.7.85 (pedido do dono): toda conversa INDIVIDUAL aberta tem o número lido logo ao abrir, não só a de cliente. Grupo é recusado em
    // lerDadosDoContato (ícone de grupo e painel de grupo). O número fica na memória deste computador; só vai ao CRM se o contato estiver na Carteira.
    this.reler();
    const d = this.decidir(chave, this.trava);
    this.definirMotivo(d.ler ? null : TEXTO_MOTIVO_ESPERA[d.motivo], assincrono);
    if (!d.ler) return;
    this.lendo = true;
    void this.lerOsDados(ref, chave).finally(() => {
      this.lendo = false;
      // Mostra o motivo (já tentei / esperando a campanha...) logo depois da tentativa, sem esperar o próximo ciclo.
      if (this.refAtual && chaveDaConversa(this.refAtual.nome) === chave) this.avaliar(this.refAtual, true);
    });
  }

  /** 0.7.90: por que a leitura automática do número NÃO aconteceu nesta conversa (texto curto para a faixa), ou null. Só devolve o que já foi decidido no ciclo. */
  motivoDaEspera(): string | null {
    return this.motivo;
  }

  private decidir(chave: string, trava: TravaPainelLida | null): DecisaoLeitura {
    const agora = this.d.agora();
    return decidirLeituraAutomatica({
      agora,
      digitando: this.digitando(),
      podeAbrir: podeAbrirDados(this.mapa, chave, agora),
      ultimaFoiSucesso: this.mapa[chave]?.ok === true,
      emAndamento: operacaoEmAndamentoAgora(),
      terminouEm: terminouUltimaOperacaoEm(),
      trava,
    });
  }

  private definirMotivo(m: string | null, redesenhar: boolean): void {
    if (m === this.motivo) return;
    this.motivo = m;
    if (redesenhar) this.d.aoMudar();
  }

  /** Relê a trava do painel (no máximo a cada 5 s) e reavalia quando ela chega. Depois da primeira leitura a decisão deste ciclo já usa a trava guardada. */
  private reler(): void {
    const arm = this.armazem();
    if (!arm || this.lendoTrava || this.d.agora() - this.travaLidaEm < RELER_TRAVA_MS) return;
    this.lendoTrava = true;
    void lerTravaDoPainel((k) => arm.lerChave(k))
      .then((t) => {
        this.trava = t;
        this.travaLidaEm = this.d.agora();
      })
      .finally(() => {
        this.lendoTrava = false;
        if (this.refAtual) this.avaliar(this.refAtual, true);
      });
  }

  private async lerOsDados(ref: RefContato, chave: string): Promise<void> {
    // Trava recém-lida (não a guardada): pode ter mudado desde o último ciclo. Também pode ter começado a digitar ou a conversa pode ter mudado.
    const arm = this.armazem();
    const trava = arm ? await lerTravaDoPainel((k) => arm.lerChave(k)) : null;
    this.trava = trava;
    this.travaLidaEm = this.d.agora();
    if (this.chaveAtual !== chave || !this.decidir(chave, trava).ler) return;
    // Anota ANTES de abrir, já como FALHA: se algo travar no meio, só espera 1 dia (0.7.83: antes eram 7 dias, e uma leitura que não achava o número
    // bloqueava o contato por uma semana sem ninguém saber).
    this.feitos.add(chave);
    this.mapa = marcarLeitura(this.mapa, chave, this.d.agora());
    this.guardar();
    let motivo: MotivoLeitura = 'sem-numero';
    let achou = false;
    marcarLendoDados(true); // o Executor espera isto acabar antes de abrir o próximo contato
    try {
      const r = await this.d.lerDados(); // guarda o número na memória de telefones (e no contato, se ele já existe)
      if (typeof r === 'string') achou = true;
      else if (r && typeof r === 'object') {
        achou = r.telefone != null;
        motivo = r.motivo;
      }
    } catch {
      motivo = 'painel-nao-abriu';
    } finally {
      marcarLendoDados(false);
    }
    if (achou) {
      this.mapa = marcarSucesso(this.mapa, chave, this.d.agora()); // leitura boa vale 7 dias
    } else {
      this.mapa = marcarFalha(this.mapa, chave, this.d.agora(), motivo); // falha: tenta de novo em 1 dia
      this.feitos.delete(chave);
    }
    this.guardar();
    this.d.aoMudar();
  }
}
