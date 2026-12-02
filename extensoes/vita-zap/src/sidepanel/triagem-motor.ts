// Motor da Triagem (0.7.75), sem React.
//
//  CAMADA 1 (sem IA): `atualizarCrm` faz a ÚNICA consulta ao CRM (zapCrm.situacaoLembretes) e guarda o resultado com a data;
//    `montarTriagem` junta o que já está guardado (contatos da varredura, "não enviar mais", CRM local, última consulta ao CRM) e chama
//    a função pura `triar`. Não abre conversa, não lê o WhatsApp, não fala com a IA, não grava nada além do que `atualizarCrm` guarda.
//  CAMADA 2 (IA, só sob pedido): `MotorTriagemIa.analisar` abre cada conversa SÓ PARA LER (lerConversa), manda as últimas mensagens já
//    limpas ao CRM (zapIa.triarConversa) e guarda o resultado por contato (7 dias). NADA é enviado, marcado ou agendado aqui: aplicar o
//    que a IA sugere é um clique separado, na tela (shared/triagem-acoes.ts).
// Uma coisa de cada vez no WhatsApp Web: quem chama pega a trava 'triagem' (sidepanel/trava-whatsapp.ts).

import { listarContatos, listarNaoEnviarTodos, lerEstadoTriagem, salvarEstadoTriagem, type Banco } from '../shared/banco';
import { CHAVES_CRM } from '../shared/crm-remoto';
import type { DadosCrm } from '../shared/crm-tipos';
import type { LeadsCRM } from '../shared/leads';
import type { CodigoErro, PedidoConteudo, RespostaConteudo } from '../shared/mensagens';
import { primeiroNome as extrairPrimeiroNome } from '../shared/nomes';
import type { ArmazemChaves } from '../shared/leads';
import type { RepositorioContatos } from '../shared/repositorio';
import { prepararMensagens } from '../shared/sugestao-resposta';
import { triar, type ConfigTriagem, type ItemTriagem, type ResultadoTriagem } from '../shared/triagem';
import { escolherParaAnalisar, MAX_ANALISE, podarIa, type EstadoTriagem, type ResultadoIaContato } from '../shared/triagem-estado';
import { falhaDaIa, iaFuncionou } from './saude-painel';
import { relacaoComOContato } from '../shared/filtros';
import { contextoDeSinais } from './sinais-da-conversa';

/** Erros que valem para o WhatsApp todo (não só para esta conversa): a análise para. */
const ERROS_GERAIS: ReadonlySet<CodigoErro> = new Set<CodigoErro>(['seletor', 'nao_pronto', 'ocupado', 'interno']);

// ── Camada 1 ─────────────────────────────────────────────────────────────────

/**
 * A ÚNICA consulta ao CRM da triagem. Chamada no fim de cada varredura completa e no clique em "Atualizar" (nunca por timer).
 * Sem login: não chama nada e diz isso. Falha: mantém a lista antiga (marcada como desatualizada) e guarda o motivo.
 */
export async function atualizarCrmDaTriagem(db: Banco, servico: Pick<LeadsCRM, 'situacaoLembretes'>, agora: Date = new Date()): Promise<EstadoTriagem> {
  const antes = await lerEstadoTriagem(db);
  let estado: EstadoTriagem;
  try {
    const r = await servico.situacaoLembretes();
    if (r.ok) estado = { ...antes, crm: r.valor, situacaoCrm: 'ok', tentativaCrmEm: agora.getTime() };
    else if (r.situacao === 'sem-login') estado = { ...antes, crm: null, situacaoCrm: 'sem-login', tentativaCrmEm: agora.getTime() };
    else estado = { ...antes, situacaoCrm: 'falhou', motivoCrm: r.motivo, tentativaCrmEm: agora.getTime() };
  } catch (e) {
    estado = { ...antes, situacaoCrm: 'falhou', motivoCrm: e instanceof Error ? e.message : String(e), tentativaCrmEm: agora.getTime() };
  }
  return salvarEstadoTriagem(db, { ...estado, ia: podarIa(estado.ia, agora.getTime()) });
}

export interface TriagemMontada {
  resultado: ResultadoTriagem;
  estado: EstadoTriagem;
  /** Há contatos varridos guardados? Sem varredura não há o que triar. */
  temContatos: boolean;
}

/** Junta o que está guardado e roda `triar`. Só leitura local. */
export async function montarTriagem(db: Banco, repo: Pick<RepositorioContatos, 'carregar'> & Pick<ArmazemChaves, 'lerChave'>, config: ConfigTriagem, agora: Date): Promise<TriagemMontada> {
  const [contatos, naoEnviar, estado, dadosCrm, vinculos] = await Promise.all([
    listarContatos(db),
    listarNaoEnviarTodos(db),
    lerEstadoTriagem(db),
    repo.carregar(['contatos', 'lembretes', 'etiquetas']) as Promise<DadosCrm>,
    repo.lerChave<Record<string, number>>(CHAVES_CRM.vinculos).then((v) => v ?? {}),
  ]);
  // 0.7.76: "já falei / nunca falei / a conferir" pelos sinais (lista, envios, registro, conferência, lead no CRM por telefone, equipe). Só leitura local.
  const sinais = await contextoDeSinais({ db, repo, dadosCrm, agora }, contatos).catch(() => null);
  const relacaoPorChave = sinais ? new Map(contatos.map((c) => [c.chave, relacaoComOContato(c, sinais)] as const)) : undefined;
  const resultado = triar(contatos, { agora, config, naoEnviar, dadosCrm, crm: estado.crm, vinculos, ...(relacaoPorChave ? { relacaoPorChave } : {}) });
  return { resultado, estado, temContatos: contatos.length > 0 };
}

// ── Camada 2 ─────────────────────────────────────────────────────────────────

export interface DependenciasAnalise {
  db: Banco;
  pedir: (pedido: PedidoConteudo, trazerParaFrente?: boolean) => Promise<RespostaConteudo>;
  ia: Pick<LeadsCRM, 'triarConversa'>;
  agora: () => Date;
  aleatorio: () => number;
  esperar: (ms: number) => Promise<void>;
}

export interface OpcoesAnalise {
  /** O atendente clicou em Parar. */
  parar?: () => boolean;
  /** "3 de 30": quantos já foram, quantos serão, e o contato da vez. */
  aoProgredir?: (feitos: number, total: number, nome: string) => void;
  /** Contatos que o atendente pediu para analisar DE NOVO (mesmo com resultado vigente). */
  refazer?: ReadonlySet<string>;
}

export interface ResumoAnalise {
  /** Quantos iam ser analisados neste pedido (no máximo 30). */
  planejados: number;
  analisados: number;
  /** Conversas que não deu para ler ou a IA não respondeu para elas. */
  semResultado: number;
  /** Já tinham resultado vigente (7 dias) e não foram reanalisados. */
  jaAnalisados: number;
  /** Passaram do limite de 30 e ficam para o próximo pedido. */
  restantes: number;
  parou: boolean;
  /** Motivo de a análise ter acabado antes do fim (IA fora do ar, limite, WhatsApp ocupado), em português simples. */
  aviso: string | null;
}

export class MotorTriagemIa {
  constructor(private readonly d: DependenciasAnalise) {}

  private async guardar(r: ResultadoIaContato): Promise<void> {
    const e = await lerEstadoTriagem(this.d.db);
    await salvarEstadoTriagem(this.d.db, { ...e, ia: podarIa({ ...e.ia, [r.chave]: r }, this.d.agora().getTime()) });
  }

  /** Muda o estado de um resultado (aplicado, ignorado). Não faz nada se o resultado não existe mais. */
  async marcar(chave: string, estado: 'aplicado' | 'ignorado'): Promise<void> {
    const e = await lerEstadoTriagem(this.d.db);
    const r = e.ia[chave];
    if (!r) return;
    await salvarEstadoTriagem(this.d.db, { ...e, ia: { ...e.ia, [chave]: { ...r, estado } } });
  }

  /**
   * Analisa até 30 contatos do grupo (os mais urgentes primeiro), um por vez: abre a conversa só para ler, espera um intervalo
   * humano (1,5 a 4 s) e pede a análise. O resultado de cada um é guardado na hora (parar no meio não perde o que já saiu).
   */
  async analisar(itens: ReadonlyArray<ItemTriagem>, opcoes: OpcoesAnalise = {}): Promise<ResumoAnalise> {
    const agora0 = this.d.agora();
    const estado = await lerEstadoTriagem(this.d.db);
    const { escolhidos, jaAnalisados, restantes } = escolherParaAnalisar(itens, estado.ia, agora0.getTime(), opcoes.refazer);
    const resumo: ResumoAnalise = { planejados: Math.min(escolhidos.length, MAX_ANALISE), analisados: 0, semResultado: 0, jaAnalisados, restantes, parou: false, aviso: null };

    for (const [i, item] of escolhidos.entries()) {
      if (opcoes.parar?.()) {
        resumo.parou = true;
        break;
      }
      opcoes.aoProgredir?.(i + 1, escolhidos.length, item.nome);
      let resp: RespostaConteudo;
      try {
        resp = await this.d.pedir({ tipo: 'lerConversa', nome: item.nome }, true);
      } catch (e) {
        resp = { ok: false, codigo: 'interno', erro: e instanceof Error ? e.message : String(e) };
      }
      const agora = this.d.agora();
      if (!resp.ok) {
        if (ERROS_GERAIS.has(resp.codigo)) {
          resumo.aviso = resp.erro;
          break;
        }
        // Identidade da conversa não confere, grupo, nome repetido, não achei: falha fechada, sem IA.
        resumo.semResultado += 1;
        await this.guardar({ chave: item.chave, nome: item.nome, analisadoEm: agora.getTime(), estado: 'erro', erro: `não consegui ler a conversa: ${resp.erro}` });
      } else {
        const mensagens = prepararMensagens(resp.mensagens ?? []);
        if (mensagens.length === 0) {
          resumo.semResultado += 1;
          await this.guardar({ chave: item.chave, nome: item.nome, analisadoEm: agora.getTime(), estado: 'erro', erro: 'a conversa não tem mensagens para ler' });
        } else {
          let r;
          try {
            r = await this.d.ia.triarConversa({
              mensagens,
              primeiroNome: extrairPrimeiroNome(item.nome, ['cliente']),
              ...(item.fase ? { fase: item.fase } : {}),
              ...(item.diasSemConversa != null ? { diasSemConversa: item.diasSemConversa } : {}),
            });
          } catch (e) {
            r = { ok: false as const, erro: { tipo: 'rede' as const, mensagem: e instanceof Error ? e.message : String(e) }, motivo: 'rede' as const };
          }
          if (!r.ok) {
            // IA fora do ar, limite diário, sessão caída: a análise PARA (não adianta insistir) e o que já saiu fica guardado.
            resumo.aviso = r.erro.mensagem;
            falhaDaIa(r.erro.mensagem, this.d.agora().getTime());
            break;
          }
          iaFuncionou();
          resumo.analisados += 1;
          await this.guardar({ chave: item.chave, nome: item.nome, analisadoEm: this.d.agora().getTime(), estado: 'aberto', ia: r.valor });
        }
      }
      if (i < escolhidos.length - 1 && !opcoes.parar?.()) await this.d.esperar(1500 + Math.floor(this.d.aleatorio() * 2500));
    }
    if (opcoes.parar?.()) resumo.parou = true;
    return resumo;
  }
}
