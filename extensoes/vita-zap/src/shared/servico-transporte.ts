// Base de transportadoras e motoristas no CRM (zapTransporte.*, 0.7.86). ÚNICO arquivo da extensão que escreve `zapTransporte.` (um teste de arquitetura
// confere). Quem chama é o ServicoCrm (service worker), dentro de `exclusivo`; cada função é UMA chamada ao CRM nascida de um gatilho que já existia
// (envio da Carteira, janela do backup, fim da varredura, abrir o painel, "Enviar agora") ou de um clique na aba Transportes. NADA aqui roda por timer.
// Trafegam nome, telefone, tipo, cidade, UF e regiões de interesse de transportadoras e motoristas (nunca texto de mensagem, nunca dado de cliente).

import type { ErroCrm } from './crm-rede';
import { motivoFunil, type ApoioFunil, type FalhaFunil, type ResultadoFunil } from './servico-funil';
import { LOTE_TRANSPORTE, sanearUfs, type ItemTransporteNoFio, type OrigemTransporte } from './transporte-base';
import { ehTipoTransporte, type TipoTransporte } from './transporte';
import { ehSiglaRegiao, type SiglaRegiao } from './regiao';

const SEM_LOGIN: FalhaFunil = { ok: false, motivo: 'sem login no CRM', tipo: 'sem-login' };
const RESPOSTA_ESTRANHA = (o: string): FalhaFunil => ({ ok: false, motivo: `resposta inesperada do CRM ao ${o}`, tipo: 'resposta' });

/** O servidor não tem o router (CRM mais antigo que a 0.7.86). */
export const semTransporteNoServidor = (e: ErroCrm): boolean => e.tipo === 'nao-encontrado' && /procedure/i.test(e.mensagem);

export const MOTIVO_SEM_TRANSPORTE = 'o servidor do CRM ainda não tem a base de transportadoras e motoristas (o CRM precisa estar atualizado)';

const falha = (e: ErroCrm): FalhaFunil => ({ ok: false, motivo: semTransporteNoServidor(e) ? MOTIVO_SEM_TRANSPORTE : motivoFunil(e), tipo: e.tipo });

/** UM lote (até 200) de transportadores. Upsert no servidor: nunca apaga. */
export async function sincronizar(ap: ApoioFunil, itens: readonly ItemTransporteNoFio[]): Promise<ResultadoFunil<{ criados: number; atualizados: number }>> {
  if (itens.length === 0) return { ok: true, criados: 0, atualizados: 0 };
  if (itens.length > LOTE_TRANSPORTE) return { ok: false, motivo: `lote grande demais (${itens.length}; o máximo é ${LOTE_TRANSPORTE})`, tipo: 'validacao' };
  if (!(await ap.usuario())) return SEM_LOGIN;
  const r = await ap.chamar(() => ap.alterar<unknown>('zapTransporte.sincronizar', { itens: itens.map((i) => ({ ...i })) }));
  if (!r.ok) return falha(r.erro);
  const o = (typeof r.valor === 'object' && r.valor !== null ? r.valor : {}) as Record<string, unknown>;
  if (o.ok !== true) return RESPOSTA_ESTRANHA('enviar a base de transportadoras');
  return { ok: true, criados: typeof o.criados === 'number' ? o.criados : 0, atualizados: typeof o.atualizados === 'number' ? o.atualizados : 0 };
}

export interface PedidoListarTransporte {
  tipo?: TipoTransporte;
  uf?: string;
  regiao?: SiglaRegiao;
  /** UF em que a pessoa atende. */
  interesse?: string;
  busca?: string;
  cursor?: number;
  limite?: number;
}

export interface TransportadorDoCrm {
  id: number;
  nome: string;
  nomeLimpo: string | null;
  telefone: string | null;
  telefoneWhatsapp: string | null;
  tipo: TipoTransporte;
  cidade: string | null;
  uf: string | null;
  regioes: string[];
  notas: string | null;
  origem: OrigemTransporte;
  criadoPorNome: string | null;
  atualizadoEm: string | null;
}

export interface PaginaTransporte {
  itens: TransportadorDoCrm[];
  proximo: number | null;
  total: number;
  contagemPorUf: Record<string, number>;
}

const txt = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

/** Lê a resposta de `listar` com tolerância (campo faltando vira null; item sem id, nome ou tipo é descartado). */
export function paginaDoServidor(bruto: unknown): PaginaTransporte | null {
  const o = (typeof bruto === 'object' && bruto !== null ? bruto : null) as Record<string, unknown> | null;
  if (!o || !Array.isArray(o.itens)) return null;
  const itens: TransportadorDoCrm[] = [];
  for (const b of o.itens) {
    const i = (typeof b === 'object' && b !== null ? b : {}) as Record<string, unknown>;
    if (typeof i.id !== 'number' || typeof i.nome !== 'string' || !ehTipoTransporte(i.tipo)) continue;
    const atualizado = i.atualizadoEm instanceof Date ? i.atualizadoEm.toISOString() : txt(i.atualizadoEm);
    itens.push({
      id: i.id,
      nome: i.nome,
      nomeLimpo: txt(i.nomeLimpo),
      telefone: txt(i.telefone),
      telefoneWhatsapp: txt(i.telefoneWhatsapp),
      tipo: i.tipo,
      cidade: txt(i.cidade),
      uf: txt(i.uf),
      regioes: sanearUfs(i.regioes),
      notas: txt(i.notas),
      origem: i.origem === 'manual' ? 'manual' : 'nome',
      criadoPorNome: txt(i.criadoPorNome),
      atualizadoEm: atualizado,
    });
  }
  const contagem: Record<string, number> = {};
  if (typeof o.contagemPorUf === 'object' && o.contagemPorUf !== null) for (const [uf, n] of Object.entries(o.contagemPorUf as Record<string, unknown>)) if (typeof n === 'number' && Number.isFinite(n)) contagem[uf] = n;
  return { itens, proximo: typeof o.proximo === 'number' ? o.proximo : null, total: typeof o.total === 'number' ? o.total : itens.length, contagemPorUf: contagem };
}

/** UMA página da base da empresa (todo usuário logado vê tudo). Só por clique na aba Transportes. */
export async function listar(ap: ApoioFunil, p: PedidoListarTransporte): Promise<ResultadoFunil<{ pagina: PaginaTransporte }>> {
  if (!(await ap.usuario())) return SEM_LOGIN;
  const entrada = {
    ...(p.tipo ? { tipo: p.tipo } : {}),
    ...(p.uf ? { uf: p.uf } : {}),
    ...(p.regiao && ehSiglaRegiao(p.regiao) ? { regiao: p.regiao } : {}),
    ...(p.interesse ? { interesse: p.interesse } : {}),
    ...(p.busca ? { busca: p.busca.slice(0, 80) } : {}),
    ...(p.cursor != null ? { cursor: p.cursor } : {}),
    limite: Math.min(100, Math.max(1, p.limite ?? 50)),
  };
  const r = await ap.chamar(() => ap.consultar<unknown>('zapTransporte.listar', entrada));
  if (!r.ok) return falha(r.erro);
  const pagina = paginaDoServidor(r.valor);
  return pagina ? { ok: true, pagina } : RESPOSTA_ESTRANHA('listar a base de transportadoras');
}

/** 0.7.91: tira UM registro da base da empresa (zapTransporte.remover, só staff: o servidor recusa os demais com FORBIDDEN). Só por clique. */
export async function remover(ap: ApoioFunil, id: number): Promise<ResultadoFunil<{ removido: true }>> {
  if (!(await ap.usuario())) return SEM_LOGIN;
  const r = await ap.chamar(() => ap.alterar<unknown>('zapTransporte.remover', { id }));
  if (!r.ok) return falha(r.erro);
  const o = (typeof r.valor === 'object' && r.valor !== null ? r.valor : {}) as Record<string, unknown>;
  return o.ok === true ? { ok: true, removido: true } : RESPOSTA_ESTRANHA('retirar da base de transportadoras');
}
