// Alinhamento contato <-> lead (0.7.90). O caso real: a etiqueta de CLIENTE ("Cliente compra muito") foi marcada no contato ANTES de o lead ser vinculado; a
// propagação ao lead só acontecia no clique de marcar/desmarcar, então o popover "Etiquetas do lead" dizia "Nenhuma etiqueta".
//
// Regras (todas por ação do usuário ou nos gatilhos que já existem: vincular, abrir a faixa do lead, envio da Carteira; nenhum relógio novo):
//  - SÓ ADICIONA. Nada é removido de nenhum lado: remover continua sendo o clique do usuário.
//  - Contato -> lead: só etiqueta de CLIENTE (tem `crmId`). Etiqueta interna NUNCA vai para o lead. As reservadas do CRM ("ativo", "Email Confirmado") nunca se mexem.
//  - Lead -> contato: a tag do lead que existe no catálogo do CRM vira etiqueta de cliente no contato. Tag que não está no catálogo é ignorada. Etiqueta
//    interna do contato com o mesmo nome NÃO é convertida (o atendente decide em "Tornar de cliente").
//  - UMA vez por par contato+lead (registro persistente `etiquetasAlinhadas`): se o atendente remover depois uma etiqueta do lead no popover "Etiquetas do lead", ela não é recolocada.
//  - O que o atendente desmarcou no contato e ainda não chegou ao lead (`etiquetasPendentes.remover`) não volta; o que já está na fila para o lead não é enviado de novo.
// Funções puras + um orquestrador que só usa métodos que já existem (garantirEtiquetaDoCrm, alternarEtiqueta, alterarEtiquetas).

import { acharContato } from './crm-contatos';
import type { DadosCrm, RefContato } from './crm-tipos';
import type { LeadCrm } from './crm-remoto';
import { ehReservada, idDoCrm, type TagDoCrm } from './etiquetas-crm';
import type { ArmazemChaves, LeadsCRM } from './leads';
import { CHAVES_CRM } from './crm-remoto';
import { taskIdDoContato } from './carteira-remoto';
import { normalizarTexto } from './nomes';
import type { RepositorioContatos } from './repositorio';

export interface PlanoAlinhamento {
  /** Nomes das etiquetas de cliente do contato que o lead não tem. */
  paraOLead: string[];
  /** Tags do lead (no catálogo do CRM) que o contato ainda não tem como etiqueta de cliente. */
  paraOContato: TagDoCrm[];
}

const VAZIO: PlanoAlinhamento = { paraOLead: [], paraOContato: [] };

export function planejarAlinhamento(dados: DadosCrm, ref: RefContato, tagsDoLead: ReadonlyArray<string>, catalogo: ReadonlyArray<TagDoCrm>): PlanoAlinhamento {
  const contato = acharContato(dados, ref);
  const marcadas = (contato?.etiquetas ?? []).map((id) => dados.etiquetas.find((e) => e.id === id)).filter((e): e is NonNullable<typeof e> => e != null);
  const clientes = marcadas.filter((e) => idDoCrm(e.crmId) != null && !ehReservada(e.nome));
  const pend = contato?.etiquetasPendentes;
  const em = (lista: ReadonlyArray<string> | undefined, nome: string): boolean => (lista ?? []).some((n) => normalizarTexto(n) === normalizarTexto(nome));

  const doLead = tagsDoLead.filter((t) => !ehReservada(t));
  const paraOLead = clientes.map((e) => e.nome).filter((n) => !em(doLead, n) && !em(pend?.adicionar, n) && !em(pend?.remover, n));

  const paraOContato: TagDoCrm[] = [];
  for (const nome of doLead) {
    if (clientes.some((e) => normalizarTexto(e.nome) === normalizarTexto(nome))) continue;
    if (em(pend?.remover, nome)) continue;
    if (marcadas.some((e) => normalizarTexto(e.nome) === normalizarTexto(nome))) continue; // interna com o mesmo nome: não converte sozinha
    if (dados.etiquetas.some((e) => e.crmId == null && normalizarTexto(e.nome) === normalizarTexto(nome))) continue;
    const tag = catalogo.find((t) => idDoCrm(t.id) != null && normalizarTexto(t.name) === normalizarTexto(nome));
    if (tag && !paraOContato.some((t) => idDoCrm(t.id) === idDoCrm(tag.id))) paraOContato.push(tag);
  }
  return paraOLead.length + paraOContato.length === 0 ? VAZIO : { paraOLead, paraOContato };
}

const MAX_REGISTROS = 5000;

/** Registro (persistente, só local) de quais pares contato+lead já foram alinhados: chave do contato -> id do lead. */
export type RegistroAlinhados = Record<string, number>;

export async function lerRegistro(arm: Pick<ArmazemChaves, 'lerChave'>): Promise<RegistroAlinhados> {
  const bruto = (await arm.lerChave<unknown>(CHAVES_CRM.etiquetasAlinhadas).catch(() => null)) as unknown;
  const o = typeof bruto === 'object' && bruto !== null && !Array.isArray(bruto) ? (bruto as Record<string, unknown>) : {};
  return Object.fromEntries(Object.entries(o).filter(([, v]) => typeof v === 'number' && Number.isFinite(v))) as RegistroAlinhados;
}

export async function gravarRegistro(arm: Pick<ArmazemChaves, 'gravarChave'>, r: RegistroAlinhados): Promise<void> {
  const chaves = Object.keys(r);
  const manter = chaves.length > MAX_REGISTROS ? chaves.slice(chaves.length - MAX_REGISTROS) : chaves;
  await arm.gravarChave(CHAVES_CRM.etiquetasAlinhadas, Object.fromEntries(manter.map((k) => [k, r[k]])));
}

/** Chave do contato no registro: o id interno quando o contato existe, senão o nome normalizado. */
export function chaveDoAlinhamento(dados: DadosCrm, ref: RefContato): string {
  const c = acharContato(dados, ref);
  return c ? `c:${c.id}` : `n:${normalizarTexto(ref.nome ?? '')}`;
}

export interface DepsAlinhar {
  /** Estado local atual dos contatos e etiquetas. */
  dados: () => DadosCrm;
  repo: Pick<RepositorioContatos, 'garantirEtiquetaDoCrm' | 'alternarEtiqueta'>;
  leads: Pick<LeadsCRM, 'alterarEtiquetas'>;
  arm: Pick<ArmazemChaves, 'lerChave' | 'gravarChave'>;
}

export interface ResultadoAlinhar {
  /** Já estava alinhado antes (registro) ou não havia diferença: nenhuma chamada. */
  pulado: boolean;
  paraOLead: number;
  paraOContato: number;
  /** O CRM (e a fila do serviço) recusou o envio ao lead: nada fica registrado, tenta de novo na próxima abertura. */
  falhou: boolean;
  /** O lead como ficou depois de gravar (só quando houve gravação no CRM). */
  lead?: LeadCrm;
}

/**
 * Alinha UM contato com o lead dele, uma vez por par contato+lead. Sem diferença: nenhuma chamada (o par é registrado mesmo assim). `registro` pode ser
 * passado pronto (envio em lote) e é atualizado em memória; quem chama grava com `gravarRegistro`.
 */
export async function alinharContatoComLead(d: DepsAlinhar, ref: RefContato, lead: LeadCrm, catalogoDoCrm: () => Promise<ReadonlyArray<TagDoCrm> | null>, registro?: RegistroAlinhados): Promise<ResultadoAlinhar> {
  const reg = registro ?? (await lerRegistro(d.arm));
  const chave = chaveDoAlinhamento(d.dados(), ref);
  const r: ResultadoAlinhar = { pulado: true, paraOLead: 0, paraOContato: 0, falhou: false };
  if (reg[chave] === lead.id) return r;
  const catalogo = await catalogoDoCrm(); // só aqui: par já alinhado nunca consulta nada
  if (!catalogo) return { ...r, pulado: true }; // sem catálogo: não dá para saber o que é de cliente; tenta na próxima abertura
  const plano = planejarAlinhamento(d.dados(), ref, lead.etiquetas, catalogo);
  r.pulado = plano.paraOLead.length + plano.paraOContato.length === 0;
  for (const tag of plano.paraOContato) {
    const local = await d.repo.garantirEtiquetaDoCrm(tag);
    if (!acharContato(d.dados(), ref)?.etiquetas.includes(local.id)) {
      await d.repo.alternarEtiqueta(ref, local.id);
      r.paraOContato++;
    }
  }
  if (plano.paraOLead.length > 0) {
    const res = await d.leads.alterarEtiquetas(ref, { adicionar: plano.paraOLead });
    if (res.ok) {
      r.paraOLead = plano.paraOLead.length;
      r.lead = res.lead;
    } else if (res.guardado) r.paraOLead = plano.paraOLead.length; // ficou na fila do serviço, que reenvia sozinho
    else r.falhou = true;
  }
  if (!r.falhou) {
    delete reg[chave];
    reg[chave] = lead.id; // vai para o fim (os mais antigos saem primeiro)
    if (!registro) await gravarRegistro(d.arm, reg);
  }
  return r;
}

/** No máximo tantos contatos com diferença por envio da Carteira (cada um pode custar uma chamada ao CRM). */
export const MAX_ALINHAR_POR_ENVIO = 30;

/**
 * 0.7.90: no envio da Carteira, alinha os contatos que têm lead vinculado (lead do cache local: nenhuma consulta nova; no máximo 1 chamada por contato com
 * diferença, até 30 por envio). Quem já foi alinhado com aquele lead fica no registro e não é olhado de novo. Falha aqui nunca impede o envio.
 */
export async function alinharEmLote(
  d: Omit<DepsAlinhar, 'dados'> & { carregar: RepositorioContatos['carregar']; catalogoTags: LeadsCRM['catalogoTags'] },
  vinculos: Record<string, number> | undefined,
  max: number = MAX_ALINHAR_POR_ENVIO,
): Promise<number> {
  try {
    if (!vinculos) return 0;
    const [dados, cache, registro] = await Promise.all([
      d.carregar(['contatos', 'etiquetas']),
      d.arm.lerChave<Record<string, { lead?: LeadCrm }>>(CHAVES_CRM.leads),
      lerRegistro(d.arm),
    ]);
    let catalogo: Promise<ReadonlyArray<TagDoCrm> | null> | null = null;
    const catalogoDoCrm = (): Promise<ReadonlyArray<TagDoCrm> | null> => (catalogo ??= d.catalogoTags().then((c) => (c.ok ? c.tags : null), () => null));
    let feitos = 0;
    let mudou = false;
    const antes = JSON.stringify(registro);
    for (const c of Object.values(dados.contatos)) {
      if (feitos >= max) break;
      const taskId = taskIdDoContato(c, vinculos);
      const lead = taskId != null ? cache?.[String(taskId)]?.lead : undefined;
      if (!lead || registro[`c:${c.id}`] === lead.id) continue;
      const ref: RefContato = { contatoId: c.id, nome: c.nome, ...(c.telefone ? { telefone: c.telefone } : {}) };
      const r = await alinharContatoComLead({ ...d, dados: () => dados }, ref, lead, catalogoDoCrm, registro);
      if (!r.pulado) feitos++;
      else if (r.falhou) feitos++;
    }
    mudou = JSON.stringify(registro) !== antes;
    if (mudou) await gravarRegistro(d.arm, registro);
    return feitos;
  } catch {
    return 0;
  }
}
