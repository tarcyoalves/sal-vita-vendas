// ServicoCrm: tudo o que a extensão faz com o CRM Lembretes (login, lead da conversa, registrar contato,
// reagendar, etiquetas, converter, lembretes) e a fila local de reenvio. Roda SÓ no service worker
// (único lugar com rede e dono da fila); o resto da extensão o chama por mensagem (crm-transporte.ts).
//
// - A senha só existe na chamada `entrar`: não é guardada. Fica a sessão (cookie do navegador).
// - Nada aqui envia mensagem de WhatsApp.
// - Sem login a extensão segue 100% local (modo misto); com login o lead vem do CRM e o que está em
//   chrome.storage é só cache (vz.crm.*).
// - Rede fora do ar: a ação do usuário entra numa fila local e é reenviada (login, "Atualizar do CRM",
//   próxima ação do usuário). Nada digitado é perdido; o que o CRM recusar de vez vai para "falhas".
// - CONSUMO DO BANCO (Neon grátis suspende sem consultas e tem horas de compute limitadas): o CRM só é
//   consultado por uso, com teto. Nada aqui roda por timer. Lembretes: no login, ao abrir o painel ou a
//   aba do WhatsApp (no máximo 1 busca por hora) e no botão "Atualizar do CRM". Lead da conversa: só ao
//   abrir a conversa e se o cache do contato tem mais de 30 min. Cada chamada ao CRM é registrada em
//   console.debug com o motivo, para auditar.

import { URL_CRM_PADRAO } from './constantes';
import { emAcompanhamento, MINIMO_ACOMPANHANDO_MS } from './crm-acompanhar';
import { instanteNoFuso } from './crm-lembretes';
import { criarClienteTrpc, ErroDoCrm, normalizarBaseUrl, type ClienteTrpc, type ErroCrm, type Transporte } from './crm-rede';
import {
  anexarNota,
  CHAVES_CRM,
  chavesDoVinculo,
  erroValidacao,
  ETIQUETA_ACOMPANHAR,
  leadDeTask,
  lembreteDeTask,
  idLembreteCrm,
  LIMITE_TEXTO_CONTATO,
  linhaDeContato,
  MANTER_AVISADOS_MS,
  TOLERANCIA_AVISO_MS,
  type LeadCrm,
  type LembreteCrm,
  type UsuarioCrm,
} from './crm-remoto';
import type { RefContato, ResponsavelFunil } from './crm-tipos';
import { hojeNoFuso, somarDias } from './datas';
import { leadRecusado, lerDesvinculos, perdoarLead, recusarLead, removerChavesDoVinculo } from './desvincular';
import { novoId } from './id';
import type { Acompanhamento, ArmazemChaves, EstadoConta, EstadoLead, FalhaFila, LeadsCRM, MotivoAcompanhando, MotivoSync, ResultadoAcao, ResultadoAcompanhando, ResultadoBusca, ResultadoConta, ResultadoLead } from './leads';
import { normalizarTelefone } from './telefone';
import * as email from './servico-email';
import * as ia from './servico-ia';
import * as agendamentos from './servico-agendamentos';
import * as equipe from './servico-equipe';
import * as funil from './servico-funil';
import * as carteira from './servico-carteira';
import * as atividade from './servico-atividade';
import * as transporte from './servico-transporte';
import type { DiaNoFio } from './atividade';
import type { ItemTransporteNoFio } from './transporte-base';
import { REVALIDAR_TRANSPORTE_INDISPONIVEL_MS } from './transporte-base';
import type { ItemCarteira, PaginaListada, ResultadoItemCarteira } from './carteira-remoto';
import { REVALIDAR_INDISPONIVEL_MS } from './carteira-remoto';
import * as sugestaoIa from './servico-sugestao-resposta';
import * as triagemCrm from './servico-triagem';
import * as comprasCrm from './servico-compras';
import * as freteCrm from './servico-frete';
import * as backupCrm from './servico-backup';
import type { EntradaEnvio } from './backup-crm';
import type { PedidoSugestao } from './sugestao-resposta';
import type { Atendente, EventoHistorico, ItemParaSalvar, ListaRemota, ResultadoItemSalvar } from './funil-remoto';
import type { RefEquipe } from './equipe';
import type { AvaliacaoReativacao, ConversaReativacaoParaIa } from './reativacao';
import type { RefTrava, ResultadoTrava } from './trava-agendamento';
import { CHAVE_ORIENTACOES, normalizarOrientacoes } from './orientacoes';
import type { ConferenciaIa, ConversaParaPedido, PedidoInterpretado, PlanoPedido } from './pedido-ia';
import type { ClassificacaoIa } from './followup';

const MAX_FILA = 200;
const MAX_FALHAS = 20;
const MAX_CACHE_LEADS = 200;
/** Intervalo mínimo entre buscas de lembretes disparadas por abrir o painel / a aba do WhatsApp. */
export const MINIMO_LEMBRETES_MS = 60 * 60_000;
/** Quanto tempo o lead guardado vale ao abrir a conversa, antes de consultar o CRM de novo. */
export const VALIDADE_LEAD_MS = 30 * 60_000;
const MAX_BUSCAS = 200;
/** Catálogo de etiquetas do CRM: vale 1 hora (0.7.76). */
export const VALIDADE_CATALOGO_TAGS_MS = 60 * 60_000;
const CHAVE_CATALOGO_TAGS_EM = 'vz.crm.catalogoTagsEm';
/** Etiquetas que o próprio CRM gerencia (conversão e e-mail confirmado): a extensão não mexe. */
const ETIQUETAS_RESERVADAS = ['ativo', 'Email Confirmado'];

interface ContaGravada {
  baseUrl: string;
  usuario: UsuarioCrm | null;
  erro?: ErroCrm;
  token?: string | null;
}

export type OpFila =
  | { tipo: 'contato'; linha: string }
  | { tipo: 'reagendar'; em: number }
  | { tipo: 'etiquetas'; adicionar: string[]; remover: string[] }
  | { tipo: 'converter'; valor?: number };

export interface ItemFila {
  id: string;
  usuarioId: number;
  taskId: number;
  criadoEm: number;
  tentativas?: number;
  op: OpFila;
}

/** O que fica em vz.crm.acompanhando. `em` = última consulta bem-sucedida; `tentouEm` = última tentativa (limita as automáticas). */
interface GuardadoAcompanhando {
  em: number;
  tentouEm: number;
  leads: LeadCrm[];
}

interface CacheLead {
  lead: LeadCrm;
  em: number;
}

/** Resultado de "não achei"/"vários" guardado por contato (para abrir a mesma conversa não consultar de novo). */
interface BuscaGuardada {
  em: number;
  estado: { tipo: 'nao-encontrado'; semTelefone: false } | { tipo: 'varios'; candidatos: LeadCrm[] };
}

const ROTULO_SYNC: Record<MotivoSync, string> = {
  login: 'login',
  painel: 'painel lateral aberto',
  'aba-whatsapp': 'aba do WhatsApp Web carregou',
  botao: 'botão Atualizar do CRM',
};

type Chamada<T> = { ok: true; valor: T } | { ok: false; erro: ErroCrm };

function usuarioDe(bruto: unknown): UsuarioCrm | null {
  const o = (typeof bruto === 'object' && bruto !== null ? bruto : {}) as Record<string, unknown>;
  if (typeof o.id !== 'number' || typeof o.email !== 'string') return null;
  return { id: o.id, name: typeof o.name === 'string' ? o.name : o.email, email: o.email, role: typeof o.role === 'string' ? o.role : 'user' };
}

function resumoDaOp(op: OpFila): string {
  if (op.tipo === 'contato') return `Contato: ${op.linha}`;
  if (op.tipo === 'reagendar') return `Reagendar lembrete para ${new Date(op.em).toLocaleString('pt-BR', { timeZone: 'America/Fortaleza' })}`;
  if (op.tipo === 'etiquetas') return `Etiquetas: +${op.adicionar.join(', ') || '-'} / -${op.remover.join(', ') || '-'}`;
  return `Marcar convertido${op.valor != null ? ` (R$ ${op.valor})` : ''}`;
}

/** O que a tela deve mostrar enquanto a ação não chegou ao CRM. */
export function aplicarLocal(lead: LeadCrm, item: Pick<ItemFila, 'op' | 'criadoEm'>): LeadCrm {
  const op = item.op;
  if (op.tipo === 'contato') return { ...lead, notas: anexarNota(lead.notas, op.linha), contatos: lead.contatos + 1, ultimoContatoEm: item.criadoEm };
  if (op.tipo === 'reagendar') return { ...lead, lembreteEm: op.em, lembreteAtivo: true };
  if (op.tipo === 'etiquetas') return { ...lead, etiquetas: calcularEtiquetas(lead.etiquetas, op.adicionar, op.remover) };
  // Converter encerra o acompanhamento: a etiqueta "Acompanhar" sai junto com a conversão.
  return { ...lead, convertidoEm: lead.convertidoEm ?? item.criadoEm, etiquetas: calcularEtiquetas(lead.etiquetas, ['ativo'], [ETIQUETA_ACOMPANHAR]) };
}

export function calcularEtiquetas(atuais: string[], adicionar: string[], remover: string[]): string[] {
  const fora = new Set(remover);
  const saida = atuais.filter((t) => !fora.has(t));
  for (const t of adicionar) if (!saida.includes(t)) saida.push(t);
  return saida;
}

export class ServicoCrm implements LeadsCRM {
  private cadeia: Promise<unknown> = Promise.resolve();
  private readonly cliente: ClienteTrpc;
  /** Por que a operação em andamento foi pedida (as operações são em série, então um campo basta). */
  private motivo = '';

  constructor(
    private readonly arm: ArmazemChaves,
    transporte: Transporte,
    private readonly relogio: () => number = Date.now,
    /** O jeito de escrever do dono (aba Follow-up, guardado no painel). Só é lido quando o atendente pede uma sugestão de resposta. */
    private readonly lerEstilo: () => Promise<string> = async () => '',
  ) {
    this.cliente = criarClienteTrpc(
      transporte,
      async () => (await this.lerConta()).baseUrl,
      async () => (await this.lerConta()).token,
    );
  }

  // ── Infraestrutura ─────────────────────────────────────────────────────────

  /** Uma operação de cada vez (as chamadas chegam de vários contextos da extensão). */
  private exclusivo<T>(motivo: string, fn: () => Promise<T>): Promise<T> {
    const rodar = (): Promise<T> => {
      this.motivo = motivo;
      return fn();
    };
    const t = this.cadeia.then(rodar, rodar);
    this.cadeia = t.catch(() => undefined);
    return t;
  }

  /** Toda chamada ao CRM passa por aqui: fica registrada com o motivo (auditoria do consumo do banco). */
  private consultar<T>(caminho: string, entrada?: unknown): Promise<T> {
    console.debug(`[Vita Zap] CRM consulta ${caminho} | motivo: ${this.motivo}`);
    return this.cliente.consultar<T>(caminho, entrada);
  }

  private alterar<T>(caminho: string, entrada?: unknown): Promise<T> {
    console.debug(`[Vita Zap] CRM alteração ${caminho} | motivo: ${this.motivo}`);
    return this.cliente.alterar<T>(caminho, entrada);
  }

  private semConsulta(porque: string): void {
    console.debug(`[Vita Zap] CRM sem consulta (${porque}) | motivo: ${this.motivo}`);
  }

  private async ler<T>(chave: string, padrao: T): Promise<T> {
    return (await this.arm.lerChave<T>(chave)) ?? padrao;
  }

  private async lerConta(): Promise<ContaGravada> {
    return this.ler<ContaGravada>(CHAVES_CRM.conta, { baseUrl: URL_CRM_PADRAO, usuario: null });
  }

  private gravarConta(c: ContaGravada): Promise<void> {
    return this.arm.gravarChave(CHAVES_CRM.conta, c);
  }

  private async gravarSeDiferente(chave: string, valor: unknown): Promise<void> {
    const atual = await this.arm.lerChave<unknown>(chave);
    if (JSON.stringify(atual ?? null) !== JSON.stringify(valor)) await this.arm.gravarChave(chave, valor);
  }

  private async estadoConta(): Promise<EstadoConta> {
    const c = await this.lerConta();
    const fila = await this.ler<ItemFila[]>(CHAVES_CRM.fila, []);
    const lembretes = await this.ler<{ em: number } | null>(CHAVES_CRM.lembretes, null);
    return {
      baseUrl: c.baseUrl,
      usuario: c.usuario,
      ...(c.erro ? { erro: c.erro } : {}),
      pendentes: c.usuario ? fila.filter((i) => i.usuarioId === c.usuario!.id).length : 0,
      falhas: await this.ler<FalhaFila[]>(CHAVES_CRM.falhas, []),
      sincronizadoEm: lembretes?.em ?? null,
    };
  }

  /** Chama o CRM sem lançar. Se a sessão caiu (401), registra e o app volta ao modo local. */
  private async chamar<T>(fn: () => Promise<T>): Promise<Chamada<T>> {
    try {
      return { ok: true, valor: await fn() };
    } catch (e) {
      const erro: ErroCrm = e instanceof ErroDoCrm ? e.erro : { tipo: 'servidor', mensagem: 'Falha inesperada ao falar com o CRM.' };
      if (erro.tipo === 'nao-autenticado' || erro.tipo === 'ip') {
        const c = await this.lerConta();
        // Sessão caiu (expirou, senha trocada, revogada): o token guardado não vale mais. Não fica no armazenamento.
        if (c.usuario || c.token) await this.gravarConta({ ...c, usuario: null, erro, token: null });
      }
      return { ok: false, erro };
    }
  }

  private async resultadoConta(r: { ok: true } | { ok: false; erro: ErroCrm }): Promise<ResultadoConta> {
    const conta = await this.estadoConta();
    return r.ok ? { ok: true, conta } : { ok: false, erro: r.erro, conta };
  }

  // ── Conta ──────────────────────────────────────────────────────────────────

  conta(): Promise<EstadoConta> {
    return this.estadoConta();
  }

  definirUrl(url: string): Promise<ResultadoConta> {
    return this.exclusivo('trocar endereço do CRM', async () => {
      const base = normalizarBaseUrl(url);
      if (!base) return this.resultadoConta({ ok: false, erro: erroValidacao('Endereço inválido. Use https://... (ou http://localhost).') });
      const c = await this.lerConta();
      if (base !== c.baseUrl) {
        // O cookie e os ids são do outro servidor: recomeça (vínculos, cache e fila ficam para trás).
        await this.arm.limparChaves('vz.crm.', [CHAVES_CRM.conta, CHAVES_CRM.vinculos, CHAVES_CRM.desvinculos, CHAVES_CRM.fila, CHAVES_CRM.falhas]);
        await this.gravarConta({ baseUrl: base, usuario: null });
      }
      return this.resultadoConta({ ok: true });
    });
  }

  entrar(email: string, senha: string): Promise<ResultadoConta> {
    return this.exclusivo('login', async () => {
      const e = email.trim();
      if (!e || !senha) return this.resultadoConta({ ok: false, erro: erroValidacao('Informe o e-mail e a senha.') });
      let tokenLogin: string | null = null;
      const r = await this.chamar(async () => {
        const loginResp = await this.alterar<{ token?: string }>('auth.login', { email: e, password: senha });
        if (loginResp && typeof loginResp.token === 'string') tokenLogin = loginResp.token;
        return this.consultar<unknown>('auth.me');
      });
      if (!r.ok) return this.resultadoConta(r);
      const c = await this.lerConta();
      const u = usuarioDe(r.valor);
      const tokenMe = (typeof r.valor === 'object' && r.valor && 'token' in r.valor && typeof (r.valor as { token: unknown }).token === 'string')
        ? (r.valor as { token: string }).token
        : null;
      // Só o token DESTE login. Nunca o de uma sessão anterior (podia ser de outro usuário ou já revogado).
      const tokenFinal = tokenMe ?? tokenLogin;
      if (!u) {
        const erro: ErroCrm = {
          tipo: 'nao-autenticado',
          mensagem: 'O CRM aceitou o login, mas não reconheceu a sessão em seguida: o seu IP pode não estar liberado para este usuário, ou o Chrome não enviou o cookie da sessão.',
        };
        await this.gravarConta({ ...c, usuario: null, erro, token: null });
        return this.resultadoConta({ ok: false, erro });
      }
      await this.gravarConta({ baseUrl: c.baseUrl, usuario: u, token: tokenFinal });
      await this.sincronizarInterno();
      await this.reenviarInterno();
      return this.resultadoConta({ ok: true });
    });
  }

  /**
   * Login sem senha: o CRM e a extensão usam o MESMO cookie de sessão. Se o atendente já está logado no site,
   * um auth.me devolve o usuário e a extensão fica conectada. Só roda por pedido do usuário (abrir o painel,
   * botão Conectar): nada periódico.
   */
  conectarPelaSessao(): Promise<ResultadoConta> {
    return this.exclusivo('conectar pela sessão do site (pedido do usuário)', async () => {
      const c = await this.lerConta();
      const r = await this.chamar(() => this.consultar<unknown>('auth.me'));
      if (!r.ok) return this.resultadoConta(r);
      const u = usuarioDe(r.valor);
      const tokenMe = (typeof r.valor === 'object' && r.valor && 'token' in r.valor && typeof (r.valor as { token: unknown }).token === 'string')
        ? (r.valor as { token: string }).token
        : null;
      if (!u) {
        const erro: ErroCrm = { tipo: 'nao-autenticado', mensagem: 'Você ainda não entrou no site do CRM neste Chrome.' };
        if (c.usuario) await this.gravarConta({ ...c, usuario: null, erro, token: null });
        return this.resultadoConta({ ok: false, erro });
      }
      // Outro usuário no site: o cache do anterior (leads, lembretes) não vale para este (vínculos e fila ficam, como no sair).
      if (c.usuario && c.usuario.id !== u.id) await this.arm.limparChaves('vz.crm.', [CHAVES_CRM.conta, CHAVES_CRM.vinculos, CHAVES_CRM.desvinculos, CHAVES_CRM.fila, CHAVES_CRM.falhas]);
      // Outro usuário (ou nenhum antes): o token antigo não é dele.
      const mesmoUsuario = c.usuario !== null && c.usuario.id === u.id;
      await this.gravarConta({ baseUrl: c.baseUrl, usuario: u, token: tokenMe ?? (mesmoUsuario ? c.token : null) });
      if (!mesmoUsuario) {
        await this.sincronizarInterno();
        await this.reenviarInterno();
      }
      return this.resultadoConta({ ok: true });
    });
  }

  verificarSessao(): Promise<ResultadoConta> {
    return this.exclusivo('verificar sessão (pedido do usuário)', async () => {
      const c = await this.lerConta();
      if (!c.usuario) return this.resultadoConta(c.erro ? { ok: false, erro: c.erro } : { ok: true });
      const r = await this.chamar(() => this.consultar<unknown>('auth.me'));
      if (!r.ok) return this.resultadoConta(r);
      const u = usuarioDe(r.valor);
      if (!u) {
        const erro: ErroCrm = { tipo: 'nao-autenticado', mensagem: 'A sessão no CRM expirou. Entre de novo.' };
        await this.gravarConta({ ...c, usuario: null, erro, token: null });
        return this.resultadoConta({ ok: false, erro });
      }
      const tokenMe = (typeof r.valor === 'object' && r.valor && 'token' in r.valor && typeof (r.valor as { token: unknown }).token === 'string')
        ? (r.valor as { token: string }).token
        : null;
      await this.gravarConta({ baseUrl: c.baseUrl, usuario: u, token: tokenMe ?? c.token });
      return this.resultadoConta({ ok: true });
    });
  }

  sair(): Promise<EstadoConta> {
    return this.exclusivo('logout', async () => {
      const c = await this.lerConta();
      if (c.usuario) await this.chamar(() => this.alterar('auth.logout'));
      // Some o cache do usuário (leads, lembretes). Ficam vínculos e a fila (do usuário certo, para quando ele voltar).
      await this.arm.limparChaves('vz.crm.', [CHAVES_CRM.conta, CHAVES_CRM.vinculos, CHAVES_CRM.desvinculos, CHAVES_CRM.fila, CHAVES_CRM.falhas]);
      await this.gravarConta({ baseUrl: c.baseUrl, usuario: null, token: null });
      return this.estadoConta();
    });
  }

  // ── Vínculo e cache ────────────────────────────────────────────────────────

  private async taskDoVinculo(ref: RefContato): Promise<number | null> {
    const v = await this.ler<Record<string, number>>(CHAVES_CRM.vinculos, {});
    for (const k of chavesDoVinculo(ref)) if (typeof v[k] === 'number') return v[k];
    return null;
  }

  private async gravarVinculo(ref: RefContato, taskId: number): Promise<void> {
    const v = await this.ler<Record<string, number>>(CHAVES_CRM.vinculos, {});
    for (const k of chavesDoVinculo(ref)) v[k] = taskId;
    await this.arm.gravarChave(CHAVES_CRM.vinculos, v);
    const recusas = lerDesvinculos(await this.ler<unknown>(CHAVES_CRM.desvinculos, {}));
    if (leadRecusado(recusas, chavesDoVinculo(ref), taskId)) await this.arm.gravarChave(CHAVES_CRM.desvinculos, perdoarLead(recusas, chavesDoVinculo(ref), taskId)); // vinculou de novo por clique
    await this.guardarBusca(ref, null); // o "não achei" de antes não vale mais
  }

  /**
   * 0.7.83: o lead desta conversa foi achado por UMA chave do vínculo (por exemplo só pelo telefone). Grava também as outras chaves da mesma referência (id
   * interno do contato, telefone, nome), SÓ onde ainda não há vínculo: assim a Carteira (que procura pelo contato) enxerga o mesmo lead que a faixa. Só
   * armazenamento local; chave que já aponta para outro lead não é tocada.
   */
  private async completarVinculo(ref: RefContato, taskId: number): Promise<void> {
    const v = await this.ler<Record<string, number>>(CHAVES_CRM.vinculos, {});
    let mudou = false;
    for (const k of chavesDoVinculo(ref)) {
      if (v[k] === undefined) {
        v[k] = taskId;
        mudou = true;
      }
    }
    if (mudou) await this.arm.gravarChave(CHAVES_CRM.vinculos, v);
  }

  /**
   * 0.7.96: desfaz o vínculo contato <-> lead (o lead continua no CRM). Tira TODAS as chaves do contato que apontam para o lead (id interno, telefone, nome e os
   * nomes antigos em `chavesExtras`, que o content monta com os aliases do contato) e grava a recusa: o mesmo lead não volta sozinho, nem como vínculo
   * automático nem como "Lead encontrado. Vincular?". Não faz chamada ao CRM: a Carteira manda a remoção no envio seguinte (ver carteira-remoto.ts).
   * Devolve o lead que foi desvinculado (null = não havia vínculo).
   */
  async desvincularLead(ref: RefContato, chavesExtras: string[] = []): Promise<number | null> {
    return this.exclusivo('desvincular lead (ação do usuário)', async () => {
      const chaves = [...new Set([...chavesDoVinculo(ref), ...chavesExtras.filter((k) => typeof k === 'string')])];
      const v = await this.ler<Record<string, number>>(CHAVES_CRM.vinculos, {});
      let alvo: number | null = null;
      for (const k of chaves) {
        if (typeof v[k] === 'number') {
          alvo = v[k];
          break;
        }
      }
      if (alvo == null) return null;
      await this.arm.gravarChave(CHAVES_CRM.vinculos, removerChavesDoVinculo(v, chaves, alvo).vinculos);
      const mapa = lerDesvinculos(await this.ler<unknown>(CHAVES_CRM.desvinculos, {}));
      await this.arm.gravarChave(CHAVES_CRM.desvinculos, recusarLead(mapa, chaves, alvo));
      await this.guardarBusca(ref, null); // o resultado da busca guardado ("achei o lead X") não vale mais
      return alvo;
    });
  }

  private async guardarNoCache(lead: LeadCrm): Promise<void> {
    const c = await this.ler<Record<string, CacheLead>>(CHAVES_CRM.leads, {});
    c[String(lead.id)] = { lead, em: this.relogio() };
    const ids = Object.keys(c);
    if (ids.length > MAX_CACHE_LEADS) {
      for (const id of ids.sort((a, b) => c[a].em - c[b].em).slice(0, ids.length - MAX_CACHE_LEADS)) delete c[id];
    }
    await this.arm.gravarChave(CHAVES_CRM.leads, c);
    await this.atualizarAcompanhando(lead);
  }

  // ── Acompanhar (etiqueta "Acompanhar") ─────────────────────────────────────

  private async lerAcompanhando(): Promise<GuardadoAcompanhando> {
    return this.ler<GuardadoAcompanhando>(CHAVES_CRM.acompanhando, { em: 0, tentouEm: 0, leads: [] });
  }

  /** Todo lead que passa pelo cache (conversa aberta, ação do usuário) entra ou sai da lista conforme a etiqueta. */
  private async atualizarAcompanhando(lead: LeadCrm): Promise<void> {
    const g = await this.lerAcompanhando();
    const guardado: LeadCrm = { ...lead, notas: lead.notas.slice(-500) }; // a lista só mostra o essencial: não duplica 5.000 caracteres de notas por lead
    const existe = g.leads.some((l) => l.id === lead.id);
    const leads = emAcompanhamento(lead) ? (existe ? g.leads.map((l) => (l.id === lead.id ? guardado : l)) : [...g.leads, guardado]) : g.leads.filter((l) => l.id !== lead.id);
    if (JSON.stringify(leads) === JSON.stringify(g.leads)) return;
    await this.arm.gravarChave(CHAVES_CRM.acompanhando, { ...g, leads });
  }

  /** Lista guardada + o que ainda está na fila offline (etiqueta/conversão/contato que não chegou ao CRM). */
  private async acompanhandoComFila(g: GuardadoAcompanhando, uid: number): Promise<LeadCrm[]> {
    const fila = (await this.ler<ItemFila[]>(CHAVES_CRM.fila, [])).filter((i) => i.usuarioId === uid);
    const porId = new Map(g.leads.map((l) => [l.id, l] as const));
    for (const i of fila) if (!porId.has(i.taskId)) {
      const doCache = await this.doCache(i.taskId);
      if (doCache) porId.set(i.taskId, doCache);
    }
    const saida: LeadCrm[] = [];
    for (const [id, lead] of porId) {
      const l = fila.filter((i) => i.taskId === id).reduce((acc, i) => aplicarLocal(acc, i), lead);
      if (emAcompanhamento(l)) saida.push(l);
    }
    return saida;
  }

  private async chavesDosLeads(leads: LeadCrm[]): Promise<string[]> {
    const ids = new Set(leads.map((l) => l.id));
    const chaves = new Set<string>();
    const v = await this.ler<Record<string, number>>(CHAVES_CRM.vinculos, {});
    for (const [k, id] of Object.entries(v)) if (ids.has(id)) chaves.add(k);
    for (const l of leads) for (const k of chavesDoVinculo({ nome: '', telefone: l.telefone })) chaves.add(k);
    return [...chaves];
  }

  acompanhando(motivo: MotivoAcompanhando = 'cache'): Promise<ResultadoAcompanhando> {
    return this.exclusivo(`lista Acompanhar (${motivo === 'botao' ? 'botão Atualizar' : motivo === 'aba' ? 'aba aberta' : 'só cache'})`, async () => {
      const c = await this.lerConta();
      if (!c.usuario) return { ok: false as const, erro: c.erro ?? { tipo: 'nao-autenticado', mensagem: 'Entre no CRM na aba Dados.' } };
      const uid = c.usuario.id;
      let g = await this.lerAcompanhando();
      let aviso: ErroCrm | undefined;
      const idade = this.relogio() - g.tentouEm;
      const consultar = motivo === 'botao' || (motivo === 'aba' && (g.tentouEm === 0 || idade < 0 || idade >= MINIMO_ACOMPANHANDO_MS));
      if (motivo === 'aba' && !consultar) this.semConsulta('lista Acompanhar consultada há menos de 15 min');
      if (consultar) {
        // Ações offline primeiro: a lista do servidor não pode apagar uma etiqueta que o usuário acabou de pôr.
        if ((await this.ler<ItemFila[]>(CHAVES_CRM.fila, [])).some((i) => i.usuarioId === uid)) await this.reenviarInterno();
        const r = await this.chamar(() => this.consultar<unknown[]>('tasks.acompanhando'));
        const agora = this.relogio();
        if (r.ok) {
          const leads = (Array.isArray(r.valor) ? r.valor : []).map(leadDeTask).filter((l): l is LeadCrm => l != null).filter(emAcompanhamento);
          g = { em: agora, tentouEm: agora, leads };
        } else {
          g = { ...g, tentouEm: agora };
          aviso = r.erro;
        }
        await this.arm.gravarChave(CHAVES_CRM.acompanhando, g);
      }
      const leads = await this.acompanhandoComFila(g, uid);
      const resposta: Acompanhamento = { leads, chaves: await this.chavesDosLeads(leads), atualizadoEm: g.em || null, desatualizado: aviso != null, ...(aviso ? { aviso } : {}) };
      return { ok: true as const, ...resposta };
    });
  }

  private async entradaDoCache(taskId: number): Promise<CacheLead | null> {
    return (await this.ler<Record<string, CacheLead>>(CHAVES_CRM.leads, {}))[String(taskId)] ?? null;
  }

  private async doCache(taskId: number): Promise<LeadCrm | null> {
    return (await this.entradaDoCache(taskId))?.lead ?? null;
  }

  private async buscaRecente(ref: RefContato): Promise<BuscaGuardada | null> {
    const m = await this.ler<Record<string, BuscaGuardada>>(CHAVES_CRM.buscas, {});
    const agora = this.relogio();
    for (const k of chavesDoVinculo(ref)) {
      const b = m[k];
      if (b && agora >= b.em && agora - b.em < VALIDADE_LEAD_MS) return b;
    }
    return null;
  }

  private async guardarBusca(ref: RefContato, estado: BuscaGuardada['estado'] | null): Promise<void> {
    const m = await this.ler<Record<string, BuscaGuardada>>(CHAVES_CRM.buscas, {});
    const chaves = chavesDoVinculo(ref);
    if (estado === null && !chaves.some((k) => k in m)) return;
    for (const k of chaves) {
      if (estado) m[k] = { em: this.relogio(), estado };
      else delete m[k];
    }
    const ks = Object.keys(m);
    if (ks.length > MAX_BUSCAS) for (const k of ks.sort((a, b) => m[a].em - m[b].em).slice(0, ks.length - MAX_BUSCAS)) delete m[k];
    await this.arm.gravarChave(CHAVES_CRM.buscas, m);
  }

  private async filaDe(taskId: number, usuarioId: number): Promise<ItemFila[]> {
    return (await this.ler<ItemFila[]>(CHAVES_CRM.fila, [])).filter((i) => i.taskId === taskId && i.usuarioId === usuarioId);
  }

  // ── Lead da conversa ───────────────────────────────────────────────────────

  leadDoContato(ref: RefContato, opcoes: { forcar?: boolean; semVincular?: boolean } = {}): Promise<EstadoLead> {
    return this.exclusivo(opcoes.forcar ? 'ler lead (forçado)' : 'abrir conversa', async () => {
      const c = await this.lerConta();
      if (!c.usuario) return { tipo: 'sem-login', ...(c.erro ? { erro: c.erro } : {}) } as EstadoLead;
      const uid = c.usuario.id;
      const mostrar = async (lead: LeadCrm, desatualizado: boolean, aviso?: ErroCrm): Promise<EstadoLead> => {
        const pend = await this.filaDe(lead.id, uid);
        const comFila = pend.reduce((l, i) => aplicarLocal(l, i), lead);
        return { tipo: 'lead', lead: comFila, desatualizado, pendentes: pend.length, ...(aviso ? { aviso } : {}) };
      };

      const taskId = await this.taskDoVinculo(ref);
      if (taskId != null) {
        await this.completarVinculo(ref, taskId);
        // Teto de consumo: lead visto há menos de 30 min vem do cache local, sem ir ao CRM.
        const guardado = opcoes.forcar ? null : await this.entradaDoCache(taskId);
        if (guardado && this.relogio() >= guardado.em && this.relogio() - guardado.em < VALIDADE_LEAD_MS) {
          this.semConsulta('lead em cache com menos de 30 min');
          return mostrar(guardado.lead, false);
        }
        const r = await this.chamar(() => this.consultar<unknown>('tasks.getById', { id: taskId }));
        if (r.ok) {
          const lead = leadDeTask(r.valor);
          if (lead) {
            await this.guardarNoCache(lead);
            return mostrar(lead, false);
          }
        } else if (r.erro.tipo === 'nao-encontrado' || r.erro.tipo === 'proibido') {
          await this.removerVinculo(taskId); // a task sumiu ou não é mais sua: procura de novo pelo telefone
        } else {
          const guardado = await this.doCache(taskId);
          return guardado ? mostrar(guardado, true, r.erro) : { tipo: 'erro', erro: r.erro };
        }
      }

      const tel = normalizarTelefone(ref.telefone);
      if (!tel) return { tipo: 'nao-encontrado', semTelefone: true };
      const recente = opcoes.forcar ? null : await this.buscaRecente(ref);
      if (recente) {
        this.semConsulta('resultado da busca com menos de 30 min');
        return recente.estado;
      }
      const r = await this.chamar(() => this.consultar<unknown[]>('tasks.findForWhatsapp', { phone: tel }));
      if (!r.ok) return { tipo: 'erro', erro: r.erro };
      const recusas = lerDesvinculos(await this.ler<unknown>(CHAVES_CRM.desvinculos, {}));
      const chavesRef = chavesDoVinculo(ref);
      // 0.7.96: lead que o usuário desvinculou deste contato não volta sozinho (outros leads com o mesmo telefone continuam valendo).
      const leads = (Array.isArray(r.valor) ? r.valor : []).map(leadDeTask).filter((l): l is LeadCrm => l != null && !leadRecusado(recusas, chavesRef, l.id));
      if (leads.length === 0) {
        await this.guardarBusca(ref, { tipo: 'nao-encontrado', semTelefone: false });
        return { tipo: 'nao-encontrado', semTelefone: false };
      }
      if (leads.length > 1) {
        await this.guardarBusca(ref, { tipo: 'varios', candidatos: leads });
        return { tipo: 'varios', candidatos: leads };
      }
      // 0.7.80: telefone lido sozinho do WhatsApp: mostra o lead achado, mas NÃO vincula (o usuário confirma).
      if (opcoes.semVincular) return { tipo: 'sugerido', lead: leads[0] };
      await this.gravarVinculo(ref, leads[0].id);
      await this.guardarNoCache(leads[0]);
      return mostrar(leads[0], false);
    });
  }

  private async removerVinculo(taskId: number): Promise<void> {
    const v = await this.ler<Record<string, number>>(CHAVES_CRM.vinculos, {});
    for (const k of Object.keys(v)) if (v[k] === taskId) delete v[k];
    await this.arm.gravarChave(CHAVES_CRM.vinculos, v);
  }

  procurarLeads(q: string): Promise<ResultadoBusca> {
    return this.exclusivo('busca digitada pelo usuário', async () => {
      const texto = q.trim();
      if (texto.length < 2) return { ok: false, erro: erroValidacao('Digite pelo menos 2 letras.') } as ResultadoBusca;
      const r = await this.chamar(() => this.consultar<unknown[]>('tasks.findForWhatsapp', { q: texto.slice(0, 100) }));
      if (!r.ok) return { ok: false, erro: r.erro };
      return { ok: true, leads: (Array.isArray(r.valor) ? r.valor : []).map(leadDeTask).filter((l): l is LeadCrm => l != null) };
    });
  }

  vincularLead(ref: RefContato, taskId: number): Promise<ResultadoLead> {
    return this.exclusivo('vincular lead (ação do usuário)', async () => {
      const r = await this.chamar(() => this.consultar<unknown>('tasks.getById', { id: taskId }));
      if (!r.ok) return { ok: false, erro: r.erro };
      const lead = leadDeTask(r.valor);
      if (!lead) return { ok: false, erro: { tipo: 'servidor', mensagem: 'Resposta inesperada do CRM.' } };
      await this.gravarVinculo(ref, lead.id);
      await this.guardarNoCache(lead);
      return { ok: true, lead };
    });
  }

  criarLead(ref: RefContato, nome: string, telefone: string): Promise<ResultadoLead> {
    return this.exclusivo('criar lead (ação do usuário)', async () => {
      const titulo = nome.replace(/\s+/g, ' ').trim().slice(0, 500);
      const tel = normalizarTelefone(telefone);
      if (!titulo) return { ok: false, erro: erroValidacao('Informe o nome do lead.') } as ResultadoLead;
      if (!tel) return { ok: false, erro: erroValidacao('Informe o telefone com DDD (ex.: 84 99999-0000).') } as ResultadoLead;
      // Já existe um lead com esse telefone? Usa o existente em vez de duplicar.
      const antes = await this.chamar(() => this.consultar<unknown[]>('tasks.findForWhatsapp', { phone: tel }));
      if (!antes.ok) return { ok: false, erro: antes.erro };
      const achado = (Array.isArray(antes.valor) ? antes.valor : []).map(leadDeTask).find((l): l is LeadCrm => l != null);
      let lead = achado ?? null;
      if (!lead) {
        // O CRM exige data de lembrete: amanhã às 9h (Fortaleza), para o lead novo não ficar esquecido.
        const amanha9h = instanteNoFuso(somarDias(hojeNoFuso(new Date(this.relogio())), 1), 9, 0);
        const r = await this.chamar(() => this.alterar<unknown>('tasks.create', { title: titulo, phone: tel, reminderDate: new Date(amanha9h), reminderEnabled: true }));
        if (!r.ok) return { ok: false, erro: r.erro };
        lead = leadDeTask(r.valor);
        if (!lead) return { ok: false, erro: { tipo: 'servidor', mensagem: 'Resposta inesperada do CRM.' } };
      }
      await this.gravarVinculo(ref, lead.id);
      await this.guardarNoCache(lead);
      await this.sincronizarInterno();
      return { ok: true, lead };
    });
  }

  // ── Ações no lead (com fila offline) ───────────────────────────────────────

  /** Aplica a ação no CRM. Sempre parte do estado ATUAL da task (notas e etiquetas lidas de novo). */
  private async aplicarRemoto(taskId: number, op: OpFila): Promise<LeadCrm> {
    const ler = async (): Promise<Record<string, unknown>> => ((await this.consultar<unknown>('tasks.getById', { id: taskId })) ?? {}) as Record<string, unknown>;
    const comoLead = (bruto: unknown): LeadCrm => {
      const l = leadDeTask(bruto);
      if (!l) throw new ErroDoCrm({ tipo: 'servidor', mensagem: 'Resposta inesperada do CRM.' });
      return l;
    };
    if (op.tipo === 'contato') {
      const atual = await ler();
      const notas = typeof atual.notes === 'string' ? atual.notes : '';
      if (notas.includes(op.linha)) return comoLead(atual); // reenvio de algo que já chegou: não duplica a linha
      // ⚠️ ler → anexar → gravar as notas inteiras: edição de outra pessoa entre a leitura acima e o update
      // abaixo é sobrescrita (o CRM não tem "anexar"). A leitura é refeita a cada tentativa para encurtar a janela.
      // Se passar de 5000, saem do início linhas INTEIRAS (ver anexarNota).
      return comoLead(await this.alterar<unknown>('tasks.update', { id: taskId, notes: anexarNota(notas, op.linha) }));
    }
    if (op.tipo === 'reagendar') {
      return comoLead(await this.alterar<unknown>('tasks.update', { id: taskId, reminderDate: new Date(op.em), reminderEnabled: true }));
    }
    if (op.tipo === 'etiquetas') {
      const atual = await ler();
      const tags = Array.isArray(atual.tags) ? atual.tags.filter((t): t is string => typeof t === 'string') : [];
      return comoLead(await this.alterar<unknown>('tasks.update', { id: taskId, tags: calcularEtiquetas(tags, op.adicionar, op.remover) }));
    }
    const convertido = comoLead(await this.alterar<unknown>('tasks.toggleConverted', { id: taskId, converted: true, ...(op.valor !== undefined ? { orderValue: op.valor } : {}) }));
    // O servidor atual já tira "Acompanhar" na própria conversão (uma chamada só). Só se ele for de uma versão
    // anterior e a etiqueta sobrar é que fazemos a segunda chamada.
    if (convertido.etiquetas.includes(ETIQUETA_ACOMPANHAR)) {
      return comoLead(await this.alterar<unknown>('tasks.update', { id: taskId, tags: calcularEtiquetas(convertido.etiquetas, [], [ETIQUETA_ACOMPANHAR]) }));
    }
    return convertido;
  }

  private async enfileirar(usuarioId: number, taskId: number, op: OpFila): Promise<boolean> {
    const fila = await this.ler<ItemFila[]>(CHAVES_CRM.fila, []);
    if (fila.length >= MAX_FILA) return false;
    fila.push({ id: novoId(), usuarioId, taskId, criadoEm: this.relogio(), tentativas: 0, op });
    await this.arm.gravarChave(CHAVES_CRM.fila, fila);
    return true;
  }

  /** Tenta agora; sem rede (ou sessão caída) guarda na fila e mostra o resultado esperado. */
  private async executar(taskId: number, op: OpFila): Promise<ResultadoAcao> {
    const c = await this.lerConta();
    if (!c.usuario) return { ok: false, erro: c.erro ?? { tipo: 'nao-autenticado', mensagem: 'Entre no CRM na aba Dados.' }, guardado: false };
    const uid = c.usuario.id;
    const cache = (await this.doCache(taskId)) ?? (await this.lerAcompanhando()).leads.find((l) => l.id === taskId) ?? { id: taskId, titulo: '', telefone: null, etiquetas: [], lembreteEm: null, lembreteAtivo: true, status: 'pending', ultimoContatoEm: null, contatos: 0, convertidoEm: null, notas: '' };
    const otimista = (): LeadCrm => aplicarLocal(cache, { op, criadoEm: this.relogio() });

    // Mantém a ordem: se já há coisa pendente desta task, tenta esvaziar a fila antes de passar na frente.
    if ((await this.filaDe(taskId, uid)).length > 0) await this.reenviarInterno();
    if ((await this.filaDe(taskId, uid)).length > 0) {
      const cabe = await this.enfileirar(uid, taskId, op);
      return cabe ? { ok: true, lead: otimista(), pendente: true } : { ok: false, erro: erroValidacao('Há ações demais esperando a conexão voltar. Tente de novo mais tarde.'), guardado: false };
    }

    const r = await this.chamar(() => this.aplicarRemoto(taskId, op));
    if (r.ok) {
      await this.guardarNoCache(r.valor);
      return { ok: true, lead: r.valor, pendente: false };
    }
    if (r.erro.tipo === 'rede') {
      const cabe = await this.enfileirar(uid, taskId, op);
      const lead = otimista(); // só para mostrar: o cache fica como estava (a fila é aplicada por cima ao ler)
      return cabe ? { ok: true, lead, pendente: true } : { ok: false, erro: r.erro, guardado: false };
    }
    if (r.erro.tipo === 'nao-autenticado' || r.erro.tipo === 'ip') {
      // Sessão caída: guarda o que o usuário digitou; sai sozinho quando ele entrar de novo.
      return { ok: false, erro: r.erro, guardado: await this.enfileirar(uid, taskId, op) };
    }
    return { ok: false, erro: r.erro, guardado: false };
  }

  private async daTask(ref: RefContato): Promise<number | ResultadoAcao> {
    const taskId = await this.taskDoVinculo(ref);
    return taskId ?? { ok: false, erro: erroValidacao('Este contato ainda não está ligado a um lead do CRM.'), guardado: false };
  }

  registrarContatoNoLead(ref: RefContato, texto: string): Promise<ResultadoAcao> {
    return this.exclusivo('registrar contato (ação do usuário)', async () => {
      const t = texto.replace(/\s+/g, ' ').trim();
      if (!t) return { ok: false, erro: erroValidacao('Escreva o que foi combinado com o cliente.'), guardado: false } as ResultadoAcao;
      if (t.length > LIMITE_TEXTO_CONTATO) return { ok: false, erro: erroValidacao(`Texto longo demais (máximo ${LIMITE_TEXTO_CONTATO} caracteres).`), guardado: false } as ResultadoAcao;
      const taskId = await this.daTask(ref);
      if (typeof taskId !== 'number') return taskId;
      return this.executar(taskId, { tipo: 'contato', linha: linhaDeContato(t, new Date(this.relogio())) });
    });
  }

  registrarContatoNaTask(taskId: number, texto: string): Promise<ResultadoAcao> {
    return this.exclusivo('registrar contato pela lista Acompanhar (ação do usuário)', async () => {
      const t = texto.replace(/\s+/g, ' ').trim();
      if (!t) return { ok: false, erro: erroValidacao('Escreva o que foi combinado com o cliente.'), guardado: false } as ResultadoAcao;
      if (t.length > LIMITE_TEXTO_CONTATO) return { ok: false, erro: erroValidacao(`Texto longo demais (máximo ${LIMITE_TEXTO_CONTATO} caracteres).`), guardado: false } as ResultadoAcao;
      return this.executar(taskId, { tipo: 'contato', linha: linhaDeContato(t, new Date(this.relogio())) });
    });
  }

  reagendar(ref: RefContato, em: number): Promise<ResultadoAcao> {
    return this.exclusivo('reagendar (ação do usuário)', async () => {
      if (!Number.isFinite(em) || em <= this.relogio()) return { ok: false, erro: erroValidacao('Escolha uma data futura.'), guardado: false } as ResultadoAcao;
      const taskId = await this.daTask(ref);
      if (typeof taskId !== 'number') return taskId;
      return this.executar(taskId, { tipo: 'reagendar', em });
    });
  }

  /**
   * Catálogo de etiquetas do CRM (tags.list). 0.7.76: vale 1 hora em cache (`forcar` ignora); sem login devolve o último catálogo guardado, sem rede.
   * Só é chamado quando o usuário abre um painel de etiquetas (painel do cliente, etiquetas do lead, prévia): nunca por timer.
   */
  async catalogoTags(opcoes: { forcar?: boolean } = {}): Promise<{ ok: true; tags: Array<{ id: number; name: string; color: string }> } | { ok: false; erro: ErroCrm }> {
    const c = await this.lerConta();
    const cache = (await this.arm.lerChave<Array<{ id: number; name: string; color: string }>>('vz.crm.catalogoTags')) ?? [];
    if (!c.usuario) return { ok: true, tags: cache };
    const consultadoEm = (await this.arm.lerChave<number>(CHAVE_CATALOGO_TAGS_EM)) ?? 0;
    if (!opcoes.forcar && cache.length > 0 && this.relogio() >= consultadoEm && this.relogio() - consultadoEm < VALIDADE_CATALOGO_TAGS_MS) {
      this.semConsulta('catálogo de etiquetas com menos de 1 h');
      return { ok: true, tags: cache };
    }
    const r = await this.chamar(() => this.consultar<Array<{ id: number; name: string; color: string }>>('tags.list'));
    if (!r.ok) {
      if (cache.length > 0) return { ok: true, tags: cache };
      return { ok: false, erro: r.erro };
    }
    const tags = Array.isArray(r.valor) ? [...r.valor] : [];
    for (const ct of cache) {
      if (!tags.some((t) => t.name.toLowerCase() === ct.name.toLowerCase())) {
        tags.push(ct);
      }
    }
    if (tags.length > 0) {
      await this.arm.gravarChave('vz.crm.catalogoTags', tags);
      await this.arm.gravarChave(CHAVE_CATALOGO_TAGS_EM, this.relogio());
    }
    return { ok: true, tags };
  }

  alterarEtiquetas(ref: RefContato, mudanca: { adicionar?: string[]; remover?: string[] }): Promise<ResultadoAcao> {
    return this.exclusivo('etiquetas (ação do usuário)', async () => {
      const limpa = (l?: string[]) => [...new Set((l ?? []).map((t) => t.trim().slice(0, 40)).filter(Boolean))];
      const adicionar = limpa(mudanca.adicionar);
      const remover = limpa(mudanca.remover);
      if (adicionar.length + remover.length === 0) return { ok: false, erro: erroValidacao('Nenhuma etiqueta para mudar.'), guardado: false } as ResultadoAcao;
      if ([...adicionar, ...remover].some((t) => ETIQUETAS_RESERVADAS.some((r) => r.toLowerCase() === t.toLowerCase()))) {
        return { ok: false, erro: erroValidacao('As etiquetas "ativo" e "Email Confirmado" são controladas pelo CRM.'), guardado: false } as ResultadoAcao;
      }
      const taskId = await this.daTask(ref);
      if (typeof taskId !== 'number') return taskId;
      const res = await this.executar(taskId, { tipo: 'etiquetas', adicionar, remover });
      if (res.ok && adicionar.length > 0) {
        const cache = (await this.arm.lerChave<Array<{ id: number; name: string; color: string }>>('vz.crm.catalogoTags')) ?? [];
        let alterou = false;
        let proximoId = cache.reduce((max, t) => Math.max(max, typeof t.id === 'number' ? t.id : 0), 1000) + 1;
        for (const tagNome of adicionar) {
          if (!cache.some((t) => t.name.toLowerCase() === tagNome.toLowerCase())) {
            cache.push({ id: proximoId++, name: tagNome, color: '#6366f1' });
            alterou = true;
          }
        }
        if (alterou) await this.arm.gravarChave('vz.crm.catalogoTags', cache);
      }
      return res;
    });
  }

  marcarConvertido(ref: RefContato, valor?: number): Promise<ResultadoAcao> {
    return this.exclusivo('marcar convertido (ação do usuário)', async () => {
      if (valor !== undefined && (!Number.isFinite(valor) || valor < 0 || valor > 999999.99)) {
        return { ok: false, erro: erroValidacao('Valor inválido (de 0 a 999.999,99).'), guardado: false } as ResultadoAcao;
      }
      const taskId = await this.daTask(ref);
      if (typeof taskId !== 'number') return taskId;
      return this.executar(taskId, { tipo: 'converter', ...(valor !== undefined ? { valor: Math.round(valor * 100) / 100 } : {}) });
    });
  }

  reagendarTask(taskId: number, em: number): Promise<{ ok: true } | { ok: false; erro: ErroCrm }> {
    return this.exclusivo('adiar lembrete (ação do usuário)', async () => {
      const r = await this.executar(taskId, { tipo: 'reagendar', em });
      if (!r.ok) return { ok: false as const, erro: r.erro };
      await this.sincronizarInterno();
      return { ok: true as const };
    });
  }

  // ── E-mail do lead (lógica em servico-email.ts) ────────────────────────────

  private apoioEmail(): email.ApoioEmail {
    return {
      consultar: (c, e) => this.consultar(c, e),
      alterar: (c, e) => this.alterar(c, e),
      chamar: (fn) => this.chamar(fn),
      guardarNoCache: (l) => this.guardarNoCache(l),
    };
  }

  emailDoLead(taskId: number) {
    return this.exclusivo('e-mail do lead: abrir popover (ação do usuário)', () => email.emailDoLead(this.apoioEmail(), taskId));
  }

  salvarEmailDoLead(taskId: number, endereco: string) {
    return this.exclusivo('e-mail do lead: salvar (ação do usuário)', () => email.salvarEmailDoLead(this.apoioEmail(), taskId, endereco));
  }

  modelosEmail() {
    return this.exclusivo('e-mail do lead: listar modelos (ação do usuário)', () => email.modelosEmail(this.apoioEmail()));
  }

  sequenciasEmail() {
    return this.exclusivo('e-mail do lead: listar sequências (ação do usuário)', () => email.sequenciasEmail(this.apoioEmail()));
  }

  inscricoesDoLead(taskId: number) {
    return this.exclusivo('e-mail do lead: sequências do lead (ação do usuário)', () => email.inscricoesDoLead(this.apoioEmail(), taskId));
  }

  mandarApresentacao(pedido: email.PedidoApresentacao) {
    return this.exclusivo('e-mail do lead: enviar apresentação (ação do usuário)', () => email.enviarApresentacao(this.apoioEmail(), pedido));
  }

  inscreverNaSequencia(sequenceId: number, taskId: number) {
    return this.exclusivo('e-mail do lead: inscrever em sequência (ação do usuário)', () => email.inscreverNaSequencia(this.apoioEmail(), sequenceId, taskId));
  }

  // ── IA do follow-up (lógica em servico-ia.ts) ──────────────────────────────

  /** Apoio das chamadas de IA: as orientações do dono (v0.7.57) são lidas AQUI, a cada chamada, e vão em todas. */
  private async apoioIa(): Promise<ia.ApoioIa> {
    const orientacoes = normalizarOrientacoes(await this.ler<string>(CHAVE_ORIENTACOES, ''));
    return { orientacoes, alterar: (c, e) => this.alterar(c, e), chamar: (fn) => this.chamar(fn) };
  }

  classificarRespostas(conversas: ia.ConversaParaIa[]): Promise<ia.ResultadoIa<ClassificacaoIa[]>> {
    return this.exclusivo('follow-up: classificar respostas com a IA (ação do usuário)', async () => ia.classificarRespostas(await this.apoioIa(), conversas));
  }

  escreverCobranca(primeiroNome: string, mensagemCampanha: string, tentativa: 1 | 2 | 3, estilo?: ia.EstiloDoDono, contexto?: 'reativacao'): Promise<ia.ResultadoIa<string>> {
    return this.exclusivo('follow-up: escrever cobrança com a IA (ação do usuário)', async () => ia.escreverCobranca(await this.apoioIa(), primeiroNome, mensagemCampanha, tentativa, estilo, contexto));
  }

  // ── Sugestão de resposta com IA (v0.7.74): só texto, nada é enviado ─────────────────────────────────────

  private async apoioSugestao(): Promise<sugestaoIa.ApoioSugestao> {
    const base = await this.apoioIa();
    return {
      orientacoes: base.orientacoes,
      estilo: () => this.lerEstilo(),
      logado: (await this.lerConta()).usuario != null,
      agora: this.relogio,
      consultar: (c, e) => this.consultar(c, e),
      alterar: (c, e) => this.alterar(c, e),
      chamar: (fn) => this.chamar(fn),
      ler: (chave, padrao) => this.ler(chave, padrao),
      gravar: (chave, valor) => this.arm.gravarChave(chave, valor),
    };
  }

  sugestaoRespostaEstado(opcoes: { forcar?: boolean } = {}): Promise<sugestaoIa.ResultadoEstadoSugestao> {
    return this.exclusivo(opcoes.forcar ? 'sugestão de resposta: o admin ligou? (clique do usuário)' : 'sugestão de resposta: o admin ligou? (cache de 1 h)', async () =>
      sugestaoIa.estadoSugestaoResposta(await this.apoioSugestao(), opcoes.forcar === true),
    );
  }

  sugerirResposta(pedido: PedidoSugestao): Promise<sugestaoIa.ResultadoSugestao> {
    return this.exclusivo('sugestão de resposta: pedir à IA (clique do usuário)', async () => sugestaoIa.sugerirResposta(await this.apoioSugestao(), pedido));
  }

  // ── Triagem depois da varredura (v0.7.75): 1 consulta por varredura; a IA só sob pedido ──────────────────

  private async apoioTriagem(): Promise<triagemCrm.ApoioTriagem> {
    const base = await this.apoioIa();
    return {
      orientacoes: base.orientacoes,
      temLogin: async () => (await this.lerConta()).usuario != null,
      agora: this.relogio,
      consultar: (c, e) => this.consultar(c, e),
      alterar: (c, e) => this.alterar(c, e),
      chamar: (fn) => this.chamar(fn),
    };
  }

  situacaoLembretes(): Promise<triagemCrm.ResultadoSituacaoLembretes> {
    return this.exclusivo('triagem: situação dos lembretes (fim da varredura ou clique em Atualizar)', async () => triagemCrm.situacaoLembretes(await this.apoioTriagem()));
  }

  // ── Última compra por telefone (v0.7.78): uma consulta, só quando o atendente gera a prévia com o filtro ligado ou clica em Atualizar compras ──

  ultimasCompras(): Promise<comprasCrm.ResultadoCompras> {
    return this.exclusivo('compras: última compra por telefone (prévia com o filtro ligado ou Atualizar compras)', async () =>
      comprasCrm.ultimasCompras({
        temLogin: async () => (await this.lerConta()).usuario != null,
        agora: this.relogio,
        consultar: (c, e) => this.consultar(c, e),
        chamar: (fn) => this.chamar(fn),
      }),
    );
  }

  // ── Tabela de frete (v0.7.95): só leitura; abrir o painel, abrir o bloco Frete ou o botão Atualizar tabela; cache de 30 min, sem timer ──

  /** `opcoes` pode chegar `null`: o argumento `undefined` do proxy vira `null` na mensagem do Chrome (JSON). */
  freteObter(opcoes?: { forcar?: boolean } | null): Promise<freteCrm.ResultadoFrete> {
    return this.exclusivo('frete: tabela do CRM (abrir o painel, abrir o bloco Frete ou Atualizar tabela)', async () =>
      freteCrm.obterFrete(
        {
          temLogin: async () => (await this.lerConta()).usuario != null,
          agora: this.relogio,
          lerCache: () => this.arm.lerChave<freteCrm.CacheFrete>(CHAVES_CRM.frete),
          gravarCache: (c) => this.arm.gravarChave(CHAVES_CRM.frete, c),
          consultar: (c, e) => this.consultar(c, e),
          chamar: (fn) => this.chamar(fn),
        },
        opcoes?.forcar === true,
      ),
    );
  }

  triarConversa(pedido: triagemCrm.PedidoTriagemIa): Promise<triagemCrm.ResultadoTriagemIa> {
    return this.exclusivo('triagem: a IA analisa uma conversa (clique do usuário)', async () => triagemCrm.triarConversaComIa(await this.apoioTriagem(), pedido));
  }

  // ── Backup da extensão no CRM (v0.7.77): só nos horários do alarme, ao recuperar, ao restaurar ou por clique; nada por timer do painel ──

  private apoioBackup(): backupCrm.ApoioBackup {
    return {
      temLogin: async () => (await this.lerConta()).usuario != null,
      consultar: (c, e) => this.consultar(c, e),
      alterar: (c, e) => this.alterar(c, e),
      chamar: (fn) => this.chamar(fn),
    };
  }

  backupCrmEnviarParte(entrada: EntradaEnvio): Promise<backupCrm.ResultadoBackupCrmServico<backupCrm.RespostaEnviarParte>> {
    return this.exclusivo(`backup no CRM: enviar parte ${entrada.parte} de ${entrada.totalPartes}`, async () => backupCrm.enviarParteBackup(this.apoioBackup(), entrada));
  }

  backupCrmListar(): Promise<backupCrm.ResultadoBackupCrmServico<backupCrm.BackupNoCrm[]>> {
    return this.exclusivo('backup no CRM: listar os meus backups (ação do usuário)', async () => backupCrm.listarBackupsDoCrm(this.apoioBackup()));
  }

  backupCrmBaixarParte(pedido: { id: number; parte: number }): Promise<backupCrm.ResultadoBackupCrmServico<backupCrm.ParteBaixada>> {
    return this.exclusivo(`backup no CRM: baixar parte ${pedido.parte} (restauração pedida pelo usuário)`, async () => backupCrm.baixarParteBackup(this.apoioBackup(), pedido));
  }

  // ── Pedir à IA e orientações do dono (v0.7.57) ──────────────────────────────

  interpretarPedido(texto: string): Promise<ia.ResultadoIa<PedidoInterpretado>> {
    return this.exclusivo('pedir à IA: entender o pedido (ação do usuário)', async () => ia.interpretarPedido(await this.apoioIa(), texto));
  }

  conferirPedido(plano: PlanoPedido, conversas: ConversaParaPedido[]): Promise<ia.ResultadoIa<ConferenciaIa[]>> {
    return this.exclusivo('pedir à IA: conferir as conversas lidas (ação do usuário)', async () => ia.conferirPedido(await this.apoioIa(), plano, conversas));
  }

  async orientacoesIa(): Promise<string> {
    return normalizarOrientacoes(await this.ler<string>(CHAVE_ORIENTACOES, ''));
  }

  async salvarOrientacoesIa(texto: string): Promise<string> {
    const t = normalizarOrientacoes(texto);
    await this.arm.gravarChave(CHAVE_ORIENTACOES, t);
    return t;
  }

  // ── Reativação por inatividade e trava de agendamento (v0.7.56) ────────────

  avaliarReativacao(conversas: ConversaReativacaoParaIa[]): Promise<ia.ResultadoIa<AvaliacaoReativacao[]>> {
    return this.exclusivo('reativação: a IA lê a última conversa (ação do usuário)', async () => ia.avaliarReativacao(await this.apoioIa(), conversas));
  }

  private apoioAgendamentos(): agendamentos.ApoioAgendamentos {
    return {
      consultar: (c, e) => this.consultar(c, e),
      alterar: (c, e) => this.alterar(c, e),
      chamar: (fn) => this.chamar(fn),
      ler: (chave, padrao) => this.ler(chave, padrao),
      gravar: (chave, valor) => this.arm.gravarChave(chave, valor),
      relogio: () => this.relogio(),
      temLogin: async () => (await this.lerConta()).usuario != null,
      taskDoVinculo: (ref) => this.taskDoVinculo(ref),
      gravarVinculo: (ref, taskId) => this.gravarVinculo(ref, taskId),
    };
  }

  verificarAgendamentos(refs: RefTrava[], opcoes: { forcar?: boolean } = {}): Promise<ResultadoTrava[]> {
    return this.exclusivo(opcoes.forcar ? 'trava de agendamento (consulta forçada)' : 'trava de agendamento', () => agendamentos.verificarAgendamentos(this.apoioAgendamentos(), refs, opcoes));
  }

  registrarReativacao(pedido: agendamentos.PedidoRegistroReativacao): Promise<agendamentos.ResultadoRegistroReativacao> {
    return this.exclusivo('reativação: salvar o resumo no CRM (ação do usuário)', () => agendamentos.registrarReativacao(this.apoioAgendamentos(), pedido));
  }

  desfazerAgendamento(pedido: { taskId: number; agendadoEm: number }): Promise<agendamentos.ResultadoDesfazerAgendamento> {
    return this.exclusivo('desfazer o agendamento criado pela IA (ação do usuário)', () => agendamentos.desfazerAgendamento(this.apoioAgendamentos(), pedido));
  }

  // ── "Não enviar mais" e contato registrado da EQUIPE (v0.7.60) ──────────────

  optOutsDaEquipe(opcoes: { forcar?: boolean } = {}): Promise<equipe.ResultadoOptOutsEquipe> {
    return this.exclusivo(opcoes.forcar ? 'equipe: "não enviar mais" (consulta forçada)' : 'equipe: "não enviar mais"', () => equipe.listarOptOuts(this.apoioAgendamentos(), opcoes.forcar === true));
  }

  marcarOptOutsDaEquipe(itens: equipe.ItemOptOutEquipe[]): Promise<equipe.ResultadoSimplesEquipe> {
    return this.exclusivo('equipe: marcar "não enviar mais" (ação do usuário)', () => equipe.marcarOptOuts(this.apoioAgendamentos(), itens));
  }

  desmarcarOptOutsDaEquipe(refs: RefEquipe[]): Promise<equipe.ResultadoSimplesEquipe> {
    return this.exclusivo('equipe: desfazer "não enviar mais" (ação do usuário)', () => equipe.desmarcarOptOuts(this.apoioAgendamentos(), refs));
  }

  registrarEnviosDaEquipe(itens: equipe.ItemEnvioEquipe[]): Promise<equipe.ResultadoSimplesEquipe> {
    return this.exclusivo('equipe: registrar contato enviado', () => equipe.registrarEnvios(this.apoioAgendamentos(), itens));
  }

  contatadosDaEquipe(refs: RefEquipe[], dias: number, opcoes: { incluirOptOut?: boolean } = {}): Promise<equipe.ResultadoContatadosEquipe> {
    return this.exclusivo('equipe: contatado nos últimos dias', () => equipe.contatadosNosUltimosDias(this.apoioAgendamentos(), refs, dias, opcoes.incluirOptOut === true));
  }

  // ── Funil da equipe (zapFunil.*, v0.7.72): uma chamada por ação do usuário, nada por timer ──────────────

  private apoioFunil(): funil.ApoioFunil {
    return {
      consultar: (c, e) => this.consultar(c, e),
      alterar: (c, e) => this.alterar(c, e),
      chamar: (fn) => this.chamar(fn),
      relogio: () => this.relogio(),
      usuario: async () => (await this.lerConta()).usuario,
    };
  }

  // ── Carteira do Vita Zap (zapCarteira.*, v0.7.80): uma chamada por ação do usuário, nada por timer ──────────────

  /** Disponibilidade da Carteira neste CRM, só do que está guardado (nenhuma chamada): true = já funcionou; false = não tem (vale 24 h); null = ainda não se sabe. */
  async carteiraDisponivel(): Promise<boolean | null> {
    const g = await this.ler<{ disponivel: boolean; em: number } | null>(CHAVES_CRM.carteira, null);
    if (!g) return null;
    if (g.disponivel) return true;
    return this.relogio() - g.em < REVALIDAR_INDISPONIVEL_MS ? false : null;
  }

  private async marcarCarteira(disponivel: boolean): Promise<void> {
    await this.gravarSeDiferente(CHAVES_CRM.carteira, { disponivel, em: disponivel ? 0 : this.relogio() });
  }

  /** Marca "tem"/"não tem" conforme o resultado de uma chamada à Carteira. */
  private async anotarCarteira<T extends { ok: boolean; motivo?: string; tipo?: string }>(r: T): Promise<T> {
    if (r.ok) await this.marcarCarteira(true);
    else if (r.tipo === 'nao-encontrado' && /Carteira do Vita Zap/.test(r.motivo ?? '')) await this.marcarCarteira(false);
    return r;
  }

  // ── Atividade do atendente e base de transportadoras (zapAtividade.* / zapTransporte.*, v0.7.86): uma chamada por gatilho que já existia ──────────────

  private async disponivelEm(chave: string): Promise<boolean | null> {
    const g = await this.ler<{ disponivel: boolean; em: number } | null>(chave, null);
    if (!g) return null;
    if (g.disponivel) return true;
    return this.relogio() - g.em < REVALIDAR_TRANSPORTE_INDISPONIVEL_MS ? false : null;
  }

  /** Marca "tem"/"não tem" o router, conforme o resultado de uma chamada (só "não tem" quando o servidor diz que a procedure não existe). */
  private async anotarRouter<T extends { ok: boolean; motivo?: string; tipo?: string }>(chave: string, motivoSem: string, r: T): Promise<T> {
    if (r.ok) await this.gravarSeDiferente(chave, { disponivel: true, em: 0 });
    else if (r.tipo === 'nao-encontrado' && r.motivo === motivoSem) await this.gravarSeDiferente(chave, { disponivel: false, em: this.relogio() });
    return r;
  }

  atividadeDisponivel(): Promise<boolean | null> {
    return this.disponivelEm(CHAVES_CRM.atividadeDisp);
  }

  atividadeRegistrar(dias: DiaNoFio[], versaoExtensao: string, motivo: string): Promise<funil.ResultadoFunil<{ gravados: number }>> {
    return this.exclusivo(`atividade: enviar os totais dos últimos dias (${motivo})`, async () => this.anotarRouter(CHAVES_CRM.atividadeDisp, atividade.MOTIVO_SEM_ATIVIDADE, await atividade.registrar(this.apoioFunil(), dias, versaoExtensao)));
  }

  transporteDisponivel(): Promise<boolean | null> {
    return this.disponivelEm(CHAVES_CRM.transporteDisp);
  }

  transporteSincronizar(itens: ItemTransporteNoFio[], motivo: string): Promise<funil.ResultadoFunil<{ criados: number; atualizados: number }>> {
    return this.exclusivo(`transporte: enviar transportadoras e motoristas (${motivo})`, async () => this.anotarRouter(CHAVES_CRM.transporteDisp, transporte.MOTIVO_SEM_TRANSPORTE, await transporte.sincronizar(this.apoioFunil(), itens)));
  }

  transporteListar(p: transporte.PedidoListarTransporte, motivo: string): Promise<funil.ResultadoFunil<{ pagina: transporte.PaginaTransporte }>> {
    return this.exclusivo(`transporte: ler a base da empresa (${motivo})`, async () => this.anotarRouter(CHAVES_CRM.transporteDisp, transporte.MOTIVO_SEM_TRANSPORTE, await transporte.listar(this.apoioFunil(), p)));
  }

  transporteRemover(id: number, motivo: string): Promise<funil.ResultadoFunil<{ removido: true }>> {
    return this.exclusivo(`transporte: retirar da base da empresa (${motivo})`, async () => this.anotarRouter(CHAVES_CRM.transporteDisp, transporte.MOTIVO_SEM_TRANSPORTE, await transporte.remover(this.apoioFunil(), id)));
  }

  carteiraCriarEtiqueta(p: { nome: string; cor?: string }): Promise<funil.ResultadoFunil<{ etiqueta: carteira.EtiquetaCriada }>> {
    return this.exclusivo('carteira: criar etiqueta de cliente (ação do usuário)', async () => this.anotarCarteira(await carteira.criarEtiqueta(this.apoioFunil(), p)));
  }

  carteiraSincronizar(itens: ItemCarteira[], motivo: string): Promise<funil.ResultadoFunil<{ resultados: ResultadoItemCarteira[] }>> {
    return this.exclusivo(`carteira: enviar contatos (${motivo})`, async () => this.anotarCarteira(await carteira.sincronizar(this.apoioFunil(), itens)));
  }

  carteiraListar(p: carteira.PedidoListar, motivo: string): Promise<funil.ResultadoFunil<{ pagina: PaginaListada }>> {
    return this.exclusivo(`carteira: ler o que mudou no CRM (${motivo})`, async () => this.anotarCarteira(await carteira.listar(this.apoioFunil(), p)));
  }

  carteiraRemover(ref: { telefone?: string; nomeHash: string }, motivo: string): Promise<funil.ResultadoFunil<{ removido: boolean }>> {
    return this.exclusivo(`carteira: tirar o registro antigo (${motivo})`, async () => this.anotarCarteira(await carteira.remover(this.apoioFunil(), ref)));
  }

  /** Leads do CRM com este telefone, SEM vincular nada (a pergunta "Vincular?" é do usuário). */
  leadsPorTelefone(telefone: string): Promise<ResultadoBusca> {
    return this.exclusivo('lead pelo telefone lido da conversa (sem vincular)', async () => {
      const c = await this.lerConta();
      if (!c.usuario) return { ok: false, erro: { tipo: 'nao-autenticado', mensagem: 'Sem login no CRM.' } } as ResultadoBusca;
      const tel = normalizarTelefone(telefone);
      if (!tel) return { ok: true, leads: [] } as ResultadoBusca;
      const r = await this.chamar(() => this.consultar<unknown[]>('tasks.findForWhatsapp', { phone: tel }));
      if (!r.ok) return { ok: false, erro: r.erro } as ResultadoBusca;
      return { ok: true, leads: (Array.isArray(r.valor) ? r.valor : []).map(leadDeTask).filter((l): l is LeadCrm => l != null) } as ResultadoBusca;
    });
  }

  funilListar(): Promise<funil.ResultadoFunil<{ lista: ListaRemota }>> {
    return this.exclusivo('funil: listar (abrir a aba Funil ou "Atualizar do CRM")', async () => {
      // Fase com fonte única: a Carteira, quando o CRM a tem; senão o zapFunil (reserva).
      if ((await this.carteiraDisponivel()) === true) {
        const r = await carteira.listarFunilPelaCarteira(this.apoioFunil());
        if (r.ok || !/Carteira do Vita Zap/.test(r.motivo)) return r;
        await this.marcarCarteira(false);
      }
      return funil.listarFunil(this.apoioFunil());
    });
  }

  funilSalvar(itens: ItemParaSalvar[]): Promise<funil.ResultadoFunil<{ resultados: ResultadoItemSalvar[] }>> {
    return this.exclusivo('funil: salvar fases (ação do usuário)', async () => {
      if ((await this.carteiraDisponivel()) === true) {
        const r = await carteira.salvarFasesPelaCarteira(this.apoioFunil(), itens);
        if (r.ok || !/Carteira do Vita Zap/.test(r.motivo)) return r;
        await this.marcarCarteira(false);
      }
      return funil.salvarFunil(this.apoioFunil(), itens);
    });
  }

  funilTransferir(pedido: funil.PedidoTransferencia): Promise<funil.ResultadoFunil<{ responsavel: ResponsavelFunil }>> {
    return this.exclusivo('funil: transferir (ação do usuário)', () => funil.transferirFunil(this.apoioFunil(), pedido));
  }

  funilAtendentes(): Promise<funil.ResultadoFunil<{ itens: Atendente[] }>> {
    return this.exclusivo('funil: atendentes (abrir o seletor de transferência)', () => funil.atendentesFunil(this.apoioFunil()));
  }

  funilHistorico(pedido: { telefone?: string; nomeHash: string; limite?: number }): Promise<funil.ResultadoFunil<{ itens: EventoHistorico[] }>> {
    return this.exclusivo('funil: histórico (ação do usuário)', () => funil.historicoFunil(this.apoioFunil(), pedido));
  }

  // ── Fila ───────────────────────────────────────────────────────────────────

  private async reenviarInterno(): Promise<{ enviados: number; restantes: number }> {
    const c = await this.lerConta();
    let enviados = 0;
    if (!c.usuario) return { enviados, restantes: (await this.ler<ItemFila[]>(CHAVES_CRM.fila, [])).length };
    const uid = c.usuario.id;
    for (;;) {
      const fila = await this.ler<ItemFila[]>(CHAVES_CRM.fila, []);
      const item = fila.find((i) => i.usuarioId === uid);
      if (!item) break;
      const r = await this.chamar(() => this.aplicarRemoto(item.taskId, item.op));
      if (!r.ok && (r.erro.tipo === 'rede' || r.erro.tipo === 'nao-autenticado' || r.erro.tipo === 'ip')) {
        const tentativas = (item.tentativas ?? 0) + 1;
        if (tentativas >= 5) {
          const atual = await this.ler<ItemFila[]>(CHAVES_CRM.fila, []);
          await this.arm.gravarChave(CHAVES_CRM.fila, atual.filter((i) => i.id !== item.id));
          const falhas = await this.ler<FalhaFila[]>(CHAVES_CRM.falhas, []);
          falhas.unshift({ em: this.relogio(), taskId: item.taskId, resumo: resumoDaOp(item.op), motivo: `Excedeu 5 tentativas: ${r.erro.mensagem}` });
          await this.arm.gravarChave(CHAVES_CRM.falhas, falhas.slice(0, MAX_FALHAS));
        } else {
          const atual = await this.ler<ItemFila[]>(CHAVES_CRM.fila, []);
          await this.arm.gravarChave(CHAVES_CRM.fila, atual.map((i) => (i.id === item.id ? { ...i, tentativas } : i)));
        }
        break;
      }
      // Tira só este item (outras partes podem ter acrescentado à fila enquanto isso).
      const atual = await this.ler<ItemFila[]>(CHAVES_CRM.fila, []);
      await this.arm.gravarChave(CHAVES_CRM.fila, atual.filter((i) => i.id !== item.id));
      if (r.ok) {
        enviados += 1;
        await this.guardarNoCache(r.valor);
      } else {
        const falhas = await this.ler<FalhaFila[]>(CHAVES_CRM.falhas, []);
        falhas.unshift({ em: this.relogio(), taskId: item.taskId, resumo: resumoDaOp(item.op), motivo: r.erro.mensagem });
        await this.arm.gravarChave(CHAVES_CRM.falhas, falhas.slice(0, MAX_FALHAS));
      }
    }
    const restantes = (await this.ler<ItemFila[]>(CHAVES_CRM.fila, [])).filter((i) => i.usuarioId === uid).length;
    return { enviados, restantes };
  }

  reenviarFila(): Promise<{ enviados: number; restantes: number }> {
    return this.exclusivo('reenviar fila (pedido do usuário)', () => this.reenviarInterno());
  }

  // ── Lembretes do CRM ───────────────────────────────────────────────────────

  private async sincronizarInterno(): Promise<{ ok: true; quantidade: number } | { ok: false; erro: ErroCrm }> {
    const c = await this.lerConta();
    if (!c.usuario) return { ok: true, quantidade: 0 };
    const r = await this.chamar(() => this.consultar<unknown[]>('tasks.reminders', { meus: true }));
    if (!r.ok) return { ok: false, erro: r.erro };
    const agora = this.relogio();
    const itens: LembreteCrm[] = (Array.isArray(r.valor) ? r.valor : []).map(lembreteDeTask).filter((l): l is LembreteCrm => l != null);
    const avisados = await this.ler<Record<string, number>>(CHAVES_CRM.avisados, {});
    const dispensados = await this.ler<Record<string, number>>(CHAVES_CRM.dispensados, {});
    for (const l of itens) {
      const id = idLembreteCrm(l.taskId, l.venceEm);
      // Já vencido há tempo, visto pela 1ª vez: aparece como vencido na central, mas sem notificação.
      if (!(id in avisados) && l.venceEm < agora - TOLERANCIA_AVISO_MS) avisados[id] = agora;
    }
    for (const mapa of [avisados, dispensados]) for (const id of Object.keys(mapa)) if (agora - mapa[id] > MANTER_AVISADOS_MS) delete mapa[id];
    await this.gravarSeDiferente(CHAVES_CRM.avisados, avisados);
    await this.gravarSeDiferente(CHAVES_CRM.dispensados, dispensados);
    // Sempre grava: `em` é o instante da última busca bem-sucedida (base do mínimo de 60 min e do "atualizado há X min").
    await this.arm.gravarChave(CHAVES_CRM.lembretes, { em: agora, itens });
    return { ok: true, quantidade: itens.length };
  }

  /**
   * Busca os lembretes do CRM. `login` e `botao` (Atualizar do CRM) sempre consultam; `painel` e `aba-whatsapp`
   * respeitam o mínimo de 60 min desde a última busca BEM-SUCEDIDA (guardada no storage: sobrevive ao service
   * worker dormir). Só nos dois primeiros a fila offline também é reenviada.
   */
  sincronizarLembretes(motivo: MotivoSync = 'botao'): Promise<{ ok: true; quantidade: number } | { ok: false; erro: ErroCrm }> {
    return this.exclusivo(`lembretes: ${ROTULO_SYNC[motivo] ?? 'pedido do usuário'}`, async () => {
      const c = await this.lerConta();
      if (!c.usuario) return { ok: true as const, quantidade: 0 };
      const forcar = motivo === 'login' || motivo === 'botao' || !(motivo in ROTULO_SYNC);
      if (!forcar) {
        const antes = await this.ler<{ em: number; itens: LembreteCrm[] } | null>(CHAVES_CRM.lembretes, null);
        const idade = antes ? this.relogio() - antes.em : -1;
        if (antes && idade >= 0 && idade < MINIMO_LEMBRETES_MS) {
          this.semConsulta('lembretes buscados há menos de 60 min');
          return { ok: true as const, quantidade: antes.itens.length };
        }
      }
      const r = await this.sincronizarInterno();
      if (r.ok && forcar) await this.reenviarInterno(); // pedido do usuário: aproveita para esvaziar a fila
      return r;
    });
  }
}
