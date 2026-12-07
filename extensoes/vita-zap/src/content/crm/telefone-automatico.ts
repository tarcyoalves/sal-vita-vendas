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
import { marcarFalha, marcarLeitura, marcarNaoVincular, marcarSucesso, normalizarMapaTelefone, podeAbrirDados, vinculaSemPerguntar, type LeituraDados, type MapaTelefoneLido, type MotivoLeitura } from '../../shared/telefone-auto';
import { operacaoLongaEmAndamento, painelSegurandoWhatsapp } from '../ocupacao';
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

export class TelefoneAutomatico {
  private chaveAtual = '';
  private abertaEm = 0;
  private lendo = false;
  private readonly feitos = new Set<string>();
  private mapa: MapaTelefoneLido = {};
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
    if (!ref) {
      this.chaveAtual = '';
      return;
    }
    const chave = chaveDaConversa(ref.nome);
    if (chave !== this.chaveAtual) {
      this.chaveAtual = chave;
      this.abertaEm = this.d.agora();
    }
    if (ref.telefone || this.lendo || this.feitos.has(chave)) return;
    if (this.d.agora() - this.abertaEm < (this.d.esperaMs ?? ESPERA_PADRAO_MS)) return;
    // 0.7.85 (pedido do dono): toda conversa INDIVIDUAL aberta tem o número lido logo ao abrir, não só a de cliente. Grupo é recusado em
    // lerDadosDoContato (ícone de grupo e painel de grupo). O número fica na memória deste computador; só vai ao CRM se o contato estiver na Carteira.
    if (operacaoLongaEmAndamento(this.d.agora()) || this.digitando() || !podeAbrirDados(this.mapa, chave, this.d.agora())) return;
    this.lendo = true;
    void this.lerOsDados(ref, chave).finally(() => {
      this.lendo = false;
    });
  }

  private async lerOsDados(ref: RefContato, chave: string): Promise<void> {
    const arm = this.armazem();
    if (arm && (await painelSegurandoWhatsapp((k) => arm.lerChave(k), this.d.agora()))) return;
    // Pode ter começado a digitar ou a conversa pode ter mudado enquanto lia a trava.
    if (this.digitando() || operacaoLongaEmAndamento(this.d.agora()) || this.chaveAtual !== chave) return;
    // Anota ANTES de abrir, já como FALHA: se algo travar no meio, só espera 1 dia (0.7.83: antes eram 7 dias, e uma leitura que não achava o número
    // bloqueava o contato por uma semana sem ninguém saber).
    this.feitos.add(chave);
    this.mapa = marcarLeitura(this.mapa, chave, this.d.agora());
    this.guardar();
    let motivo: MotivoLeitura = 'sem-numero';
    let achou = false;
    try {
      const r = await this.d.lerDados(); // guarda o número na memória de telefones (e no contato, se ele já existe)
      if (typeof r === 'string') achou = true;
      else if (r && typeof r === 'object') {
        achou = r.telefone != null;
        motivo = r.motivo;
      }
    } catch {
      motivo = 'painel-nao-abriu';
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
