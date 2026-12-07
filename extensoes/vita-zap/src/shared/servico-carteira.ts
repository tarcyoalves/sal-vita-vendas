// Carteira do Vita Zap no CRM (zapCarteira.*, 0.7.80). ÚNICO arquivo da extensão que escreve `zapCarteira.` (um teste de arquitetura confere). Quem chama é o
// ServicoCrm (service worker), dentro de `exclusivo`, e cada função é UMA chamada ao CRM nascida de uma ação do usuário (marcar algo e esperar 3 s, abrir o
// painel, "Atualizar do CRM", janela do backup). NADA aqui roda por timer nem por consulta periódica. Só telefone, hash do nome, nome, fase, etiquetas
// (ids), notas, vínculo com lead, cidade/UF e datas trafegam: nunca texto de mensagem.
//
// Fonte única da FASE: com a Carteira disponível, o funil (0.7.72) grava e lista pela mesma porta (`salvarFasesPelaCarteira` / `listarFunilPelaCarteira`);
// o `zapFunil` segue valendo como reserva para o CRM que ainda não tem a Carteira, e para transferir e histórico.

import type { ResponsavelFunil } from './crm-tipos';
import { LOTE_CARTEIRA, paginaDoServidor, resultadoSincronizarDoServidor, type ItemCarteira, type PaginaListada, type ResultadoItemCarteira } from './carteira-remoto';
import { LOTE_FUNIL, type ItemParaSalvar, type ItemRemoto, type ListaRemota, type ResultadoItemSalvar } from './funil-remoto';
import type { ErroCrm } from './crm-rede';
import { motivoFunil, type ApoioFunil, type FalhaFunil, type ResultadoFunil } from './servico-funil';

export type ApoioCarteira = ApoioFunil;
export type ResultadoCarteira<T> = ResultadoFunil<T>;

const SEM_LOGIN: FalhaFunil = { ok: false, motivo: 'sem login no CRM', tipo: 'sem-login' };
const RESPOSTA_ESTRANHA = (o: string): FalhaFunil => ({ ok: false, motivo: `resposta inesperada do CRM ao ${o}`, tipo: 'resposta' });

/** O servidor não tem o router (CRM mais antigo que a Carteira). */
export const semCarteiraNoServidor = (e: ErroCrm): boolean => e.tipo === 'nao-encontrado' && /procedure/i.test(e.mensagem);

const falha = (e: ErroCrm): FalhaFunil => ({ ok: false, motivo: semCarteiraNoServidor(e) ? 'o servidor do CRM ainda não tem a Carteira do Vita Zap (o CRM precisa estar atualizado)' : motivoFunil(e), tipo: e.tipo });

export interface EtiquetaCriada {
  id: number;
  nome: string;
  cor: string;
  origem: 'crm' | 'vitazap';
  criada: boolean;
}

/** Cria (ou acha, pelo nome) a etiqueta de cliente no catálogo do CRM. Idempotente no servidor. */
export async function criarEtiqueta(ap: ApoioCarteira, p: { nome: string; cor?: string }): Promise<ResultadoCarteira<{ etiqueta: EtiquetaCriada }>> {
  if (!(await ap.usuario())) return SEM_LOGIN;
  const nome = p.nome.trim().slice(0, 40);
  const entrada = { nome, ...(p.cor && /^#[0-9a-f]{6}$/i.test(p.cor) ? { cor: p.cor } : {}) };
  const r = await ap.chamar(() => ap.alterar<unknown>('zapCarteira.criarEtiqueta', entrada));
  if (!r.ok) return falha(r.erro);
  const o = (typeof r.valor === 'object' && r.valor !== null ? r.valor : {}) as Record<string, unknown>;
  if (typeof o.id !== 'number' || typeof o.nome !== 'string') return RESPOSTA_ESTRANHA('criar a etiqueta');
  return { ok: true, etiqueta: { id: o.id, nome: o.nome, cor: typeof o.cor === 'string' ? o.cor : '#6366f1', origem: o.origem === 'vitazap' ? 'vitazap' : 'crm', criada: o.criada === true } };
}

const comDatas = (i: ItemCarteira): Record<string, unknown> => ({
  ...i,
  ...(i.ultimaConversaEm ? { ultimaConversaEm: new Date(i.ultimaConversaEm) } : {}),
  ...(i.notas ? { notas: i.notas.map((n) => ({ ...n, ...(n.criadoEm ? { criadoEm: new Date(n.criadoEm) } : {}) })) } : {}),
});

/** UM lote (até 200) de contatos. Um resultado por item, na ordem enviada. */
export async function sincronizar(ap: ApoioCarteira, itens: ItemCarteira[]): Promise<ResultadoCarteira<{ resultados: ResultadoItemCarteira[] }>> {
  if (itens.length === 0) return { ok: true, resultados: [] };
  if (itens.length > LOTE_CARTEIRA) return { ok: false, motivo: `lote grande demais (${itens.length}; o máximo é ${LOTE_CARTEIRA})`, tipo: 'validacao' };
  if (!(await ap.usuario())) return SEM_LOGIN;
  const r = await ap.chamar(() => ap.alterar<unknown>('zapCarteira.sincronizar', { itens: itens.map(comDatas) }));
  if (!r.ok) return falha(r.erro);
  const resultados = resultadoSincronizarDoServidor(r.valor);
  return resultados ? { ok: true, resultados } : RESPOSTA_ESTRANHA('enviar à Carteira');
}

export interface PedidoListar {
  /** ISO. */
  desde?: string;
  depois?: number;
  limite?: number;
  somenteMeus?: boolean;
}

/** UMA página do que mudou no CRM (paginação por id). */
export async function listar(ap: ApoioCarteira, p: PedidoListar): Promise<ResultadoCarteira<{ pagina: PaginaListada }>> {
  if (!(await ap.usuario())) return SEM_LOGIN;
  const entrada = { ...(p.desde ? { desde: new Date(p.desde) } : {}), ...(p.depois != null ? { depois: p.depois } : {}), ...(p.limite != null ? { limite: p.limite } : {}), ...(p.somenteMeus ? { somenteMeus: true } : {}) };
  const r = await ap.chamar(() => ap.consultar<unknown>('zapCarteira.listar', entrada));
  if (!r.ok) return falha(r.erro);
  const pagina = paginaDoServidor(r.valor);
  return pagina ? { ok: true, pagina } : RESPOSTA_ESTRANHA('listar a Carteira');
}

/** Tira UM contato da Carteira (zera fase, etiquetas e vínculo; não apaga lead nem notas). `removido: false` = ele já não estava lá. Só depois de juntar contatos repetidos. */
export async function remover(ap: ApoioCarteira, ref: { telefone?: string; nomeHash: string }): Promise<ResultadoCarteira<{ removido: boolean }>> {
  if (!(await ap.usuario())) return SEM_LOGIN;
  const entrada = { ...(ref.telefone ? { telefone: ref.telefone } : {}), nomeHash: ref.nomeHash };
  const r = await ap.chamar(() => ap.alterar<unknown>('zapCarteira.remover', entrada));
  if (!r.ok) return falha(r.erro);
  const o = (typeof r.valor === 'object' && r.valor !== null ? r.valor : {}) as Record<string, unknown>;
  return typeof o.removido === 'boolean' ? { ok: true, removido: o.removido } : RESPOSTA_ESTRANHA('tirar da Carteira');
}

// ── A fase do funil pela Carteira (fonte única) ──────────────────────────────

const PAGINAS_MAX = 10;

/** Mesma resposta de `zapFunil.salvar`, gravada pela Carteira (só fase e data de entrada; não toca em etiquetas, notas nem lead). */
export async function salvarFasesPelaCarteira(ap: ApoioCarteira, itens: ItemParaSalvar[]): Promise<ResultadoFunil<{ resultados: ResultadoItemSalvar[] }>> {
  if (itens.length === 0) return { ok: true, resultados: [] };
  if (itens.length > LOTE_FUNIL) return { ok: false, motivo: `lote grande demais (${itens.length}; o máximo é ${LOTE_FUNIL})`, tipo: 'validacao' };
  const u = await ap.usuario();
  if (!u) return SEM_LOGIN;
  const entrada = { itens: itens.map((i) => ({ ...i, ...(i.faseDesde ? { faseDesde: new Date(i.faseDesde) } : {}) })) };
  const r = await ap.chamar(() => ap.alterar<unknown>('zapCarteira.sincronizar', entrada));
  if (!r.ok) return falha(r.erro);
  const resultados = resultadoSincronizarDoServidor(r.valor);
  if (!resultados) return RESPOSTA_ESTRANHA('salvar a fase');
  return {
    ok: true,
    resultados: resultados.map((x): ResultadoItemSalvar => {
      const responsavel: ResponsavelFunil | null = x.responsavelUserId == null && x.responsavelNome == null ? null : { userId: x.responsavelUserId, nome: x.responsavelNome, meu: x.responsavelUserId != null && x.responsavelUserId === u.id };
      // "ignorado" (sem fase, etiqueta nem lead) = o contato não está na Carteira: para o funil, "tirar" deu certo.
      return { i: x.i, status: x.status === 'recusado' ? 'recusado' : 'ok', motivo: x.motivo, fase: x.fase, faseDesde: x.faseDesde, responsavel };
    }),
  };
}

/** Mesma resposta de `zapFunil.listar` (quem tem fase), lida da Carteira. Várias páginas; cortada em 5000 contatos. */
export async function listarFunilPelaCarteira(ap: ApoioCarteira): Promise<ResultadoFunil<{ lista: ListaRemota }>> {
  const u = await ap.usuario();
  if (!u) return SEM_LOGIN;
  const itens: ItemRemoto[] = [];
  let depois: number | undefined;
  let truncado = false;
  for (let n = 0; n < PAGINAS_MAX; n += 1) {
    const r = await listar(ap, { limite: 500, ...(depois != null ? { depois } : {}) });
    if (!r.ok) return r;
    for (const x of r.pagina.itens) {
      if (!x.fase || !x.naCarteira) continue;
      itens.push({ telefone: x.telefone, nomeHash: x.nomeHash, nome: x.nome, fase: x.fase, faseDesde: x.faseDesde, responsavelUserId: x.responsavelUserId, responsavelNome: x.responsavelNome, meu: x.meu });
    }
    if (r.pagina.proximo == null) return { ok: true, lista: { itens, truncado, em: ap.relogio() } };
    depois = r.pagina.proximo;
  }
  truncado = true;
  return { ok: true, lista: { itens, truncado, em: ap.relogio() } };
}
