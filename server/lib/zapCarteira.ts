// Carteira do Vita Zap (03/12/2026): o que o atendente marca na extensão (fase, etiquetas comerciais, notas, vínculo com lead) fica
// gravado no CRM, e o admin vê e administra tudo numa tela. Lógica pura (sem banco), testável.
//
// DECISÃO DE MODELO: o contato continua sendo UMA linha de `zap_funil` (mesma chave, mesma identidade do opt-out, mesmo responsável),
// ampliada com colunas aditivas (etiquetas int[], notas jsonb, ultima_conversa_em, task_id, cidade, uf). Não há tabela 1:1: o
// contato já tem dono, histórico e isolamento atendente×staff em zap_funil, e uma segunda tabela só duplicaria a chave.
//
// REGRA DO DONO: o contato entra na carteira se (a) está vinculado a um lead/tarefa do CRM, OU (b) tem fase no funil, OU (c) tem pelo
// menos uma etiqueta COMERCIAL (id do catálogo `tags`). Etiqueta interna da extensão (ex.: "CORRETORES DE SAL") nunca sobe: a
// extensão só manda ids do catálogo, e quem não passa na regra é ignorado (nada é gravado).

import { z } from 'zod';
import { phoneOfTask } from '../../shared/phone';
import { chaveDoContato, chaveTelefone, ENVIO_TOLERANCIA_FUTURO_MS, normalizarRef } from './zapContatos';
import { consolidarUltimasCompras, type PedidoParaCompra, type TarefaParaCompra } from './zapUltimasCompras';
import {
  acharLinha,
  dataFaseDesde,
  ehStaffFunil,
  FASES_FUNIL,
  LIMITE_LOTE_FUNIL,
  motivoJaAcompanhado,
  podeAlterarLinha,
  type Ator,
  type EntradaHistorico,
  type FaseFunil,
  type LinhaFunil,
} from './zapFunil';

export const LIMITE_CARTEIRA = 20_000;
export const LIMITE_NOTA = 2000;
export const LIMITE_NOTAS_POR_CONTATO = 50;
export const LIMITE_ETIQUETAS_POR_CONTATO = 30;
export const LIMITE_LOTE_CARTEIRA = LIMITE_LOTE_FUNIL; // 200
export const POR_PAGINA_CARTEIRA = 50;
export const LIMITE_LISTAR_EXTENSAO = 500;
export const LISTAR_EXTENSAO_PADRAO = 300;
export const LIMITE_CATALOGO_ETIQUETAS = 500;
export const LIMITE_EXPORTACAO = LIMITE_CARTEIRA;
export const MSG_CARTEIRA_CHEIA = `A carteira do Vita Zap chegou ao limite de ${LIMITE_CARTEIRA.toLocaleString('pt-BR')} contatos. Remova contatos antigos antes de incluir novos.`;
export const MSG_SEM_CRITERIO = 'Sem fase, etiqueta comercial nem lead vinculado: o contato não entra na carteira.';

/** Etiquetas amarradas a regras do CRM (flag de e-mail confirmado, conversão em cliente ativo): nunca criadas pela extensão nem espelhadas no lead. */
export const ETIQUETAS_RESERVADAS = ['email confirmado', 'ativo'] as const;

// ─── Entradas (zod) ──────────────────────────────────────────────────────────────────────────────────────────────

const nomeHash = z.string().trim().toLowerCase().regex(/^[0-9a-f]{16,64}$/, 'hash do nome inválido');
const telefone = z.string().trim().max(40).optional();
const idNota = z.string().trim().regex(/^[A-Za-z0-9_.:-]{6,64}$/, 'id de nota inválido');
const idEtiqueta = z.number().int().positive();

export const notaEntrada = z
  .object({
    id: idNota,
    // Acima de 2000 a nota é recusada com aviso (não derruba o lote inteiro).
    texto: z.string().max(10_000),
    criadoEm: z.date().optional(),
  })
  .strict();

export const sincronizarInput = z
  .object({
    itens: z
      .array(
        z
          .object({
            telefone,
            nomeHash,
            nome: z.string().trim().max(200).optional(),
            etiquetas: z.array(idEtiqueta).max(LIMITE_ETIQUETAS_POR_CONTATO).optional(),
            notas: z.array(notaEntrada).max(LIMITE_NOTAS_POR_CONTATO).optional(),
            notasRemovidas: z.array(idNota).max(LIMITE_NOTAS_POR_CONTATO).optional(),
            ultimaConversaEm: z.date().optional(),
            taskId: z.number().int().positive().nullable().optional(),
            fase: z.enum(FASES_FUNIL).nullable().optional(),
            faseDesde: z.date().optional(),
            cidade: z.string().trim().max(80).optional(),
            uf: z.string().trim().max(2).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(LIMITE_LOTE_CARTEIRA),
  })
  .strict();
export type ItemSincronia = z.infer<typeof sincronizarInput>['itens'][number];

export const listarCarteiraInput = z
  .object({
    desde: z.date().optional(),
    /** Paginação: devolve só contatos com id MAIOR que este (use `proximo` da página anterior). */
    depois: z.number().int().min(0).optional(),
    limite: z.number().int().min(1).max(LIMITE_LISTAR_EXTENSAO).optional(),
    /** Staff: só os contatos DELE (o que a extensão do admin deve pedir). Atendente: ignorado (sempre só os dele). */
    somenteMeus: z.boolean().optional(),
  })
  .strict()
  .optional();

export const removerCarteiraInput = z.object({ telefone, nomeHash }).strict();

export const criarEtiquetaInput = z
  .object({
    nome: z.string().trim().min(1).max(40),
    cor: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, 'cor deve ser #RRGGBB').optional(),
  })
  .strict();

export const ORDENACOES = ['ultimaConversa', 'ultimaCompra', 'nome'] as const;
export const filtrosCarteiraShape = {
  responsavelUserId: z.number().int().positive().optional(),
  /** Uma fase, ou 'sem_fase' (contatos da carteira sem fase no funil). */
  fase: z.enum([...FASES_FUNIL, 'sem_fase']).optional(),
  etiquetaIds: z.array(idEtiqueta).max(LIMITE_ETIQUETAS_POR_CONTATO).optional(),
  etiquetaModo: z.enum(['qualquer', 'todas']).optional(),
  /** Sem compra faturada há N dias (inclui quem nunca comprou). */
  semCompraHaDias: z.number().int().min(1).max(3650).optional(),
  comLead: z.boolean().optional(),
  busca: z.string().trim().max(80).optional(),
  ordenar: z.enum(ORDENACOES).optional(),
  direcao: z.enum(['asc', 'desc']).optional(),
};
export const listarTudoInput = z.object({ ...filtrosCarteiraShape, pagina: z.number().int().min(1).max(2000).optional() }).strict().optional();
export const exportarCsvInput = z.object(filtrosCarteiraShape).strict().optional();
export type FiltrosCarteira = z.infer<z.ZodObject<typeof filtrosCarteiraShape>>;

export const detalheInput = z.object({ id: z.number().int().positive() }).strict();
export const buscarLeadsInput = z.object({ q: z.string().trim().min(2).max(80) }).strict();
export const editarInput = z
  .object({
    id: z.number().int().positive(),
    fase: z.enum(FASES_FUNIL).nullable().optional(),
    /** Lista COMPLETA de ids do catálogo (substitui). */
    etiquetas: z.array(idEtiqueta).max(LIMITE_ETIQUETAS_POR_CONTATO).optional(),
    responsavelUserId: z.number().int().positive().optional(),
    notaAdicionar: z.string().trim().min(1).max(LIMITE_NOTA).optional(),
    notaRemover: idNota.optional(),
    /** Vincula a um lead/tarefa existente; null desfaz o vínculo (o lead não é apagado). */
    vincularTaskId: z.number().int().positive().nullable().optional(),
    cidade: z.string().trim().max(80).optional(),
    uf: z.string().trim().max(2).optional(),
  })
  .strict();

// ─── Tipos ───────────────────────────────────────────────────────────────────────────────────────────────────────

export interface Nota {
  id: string;
  texto: string;
  autorNome: string;
  /** ISO-8601. */
  criadoEm: string;
}

export interface LinhaCarteira extends LinhaFunil {
  etiquetas: number[];
  notas: Nota[];
  ultimaConversaEm: Date | null;
  taskId: number | null;
  cidade: string | null;
  uf: string | null;
}

export const naCarteira = (l: { fase: string | null; etiquetas: ReadonlyArray<number>; taskId: number | null }): boolean =>
  l.fase !== null || l.etiquetas.length > 0 || l.taskId !== null;

/** Nome de etiqueta comparável: sem acento, minúsculo, espaços colapsados. */
export function normalizarNomeEtiqueta(nome: string): string {
  return nome.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}
export const etiquetaReservada = (nome: string): boolean => (ETIQUETAS_RESERVADAS as readonly string[]).includes(normalizarNomeEtiqueta(nome));

const dedupOrdenado = (ids: ReadonlyArray<number>): number[] => [...new Set(ids)].sort((a, b) => a - b);
const mesmaLista = (a: ReadonlyArray<number>, b: ReadonlyArray<number>) => a.length === b.length && a.every((x, i) => x === b[i]);

const dataOk = (d: Date | undefined | null): d is Date => !!d && Number.isFinite(d.getTime());

/** Data de conversa a gravar: inválida → ignora; no futuro (relógio errado) → agora. */
export function dataConversa(informada: Date | undefined, agora: Date): Date | null {
  if (!dataOk(informada)) return null;
  return informada.getTime() > agora.getTime() + ENVIO_TOLERANCIA_FUTURO_MS ? agora : informada;
}

const ufValida = (uf: string | undefined): string | null => {
  const u = (uf ?? '').trim().toUpperCase();
  return /^[A-Z]{2}$/.test(u) ? u : null;
};

/** Lê o jsonb de notas do banco com defesa (valor estranho vira lista vazia / nota descartada). */
export function lerNotas(bruto: unknown): Nota[] {
  if (!Array.isArray(bruto)) return [];
  const out: Nota[] = [];
  for (const n of bruto) {
    if (!n || typeof n !== 'object') continue;
    const o = n as Record<string, unknown>;
    if (typeof o.id !== 'string' || typeof o.texto !== 'string') continue;
    out.push({ id: o.id, texto: o.texto, autorNome: typeof o.autorNome === 'string' ? o.autorNome : '', criadoEm: typeof o.criadoEm === 'string' ? o.criadoEm : new Date(0).toISOString() });
  }
  return out;
}

// ─── Notas ───────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Junta as notas enviadas às que já existem. O id vem da extensão e é ESTÁVEL: reenviar a mesma nota não duplica; mudar o texto
 * atualiza (autor e data originais ficam). Nota nova com o contato já em 50 → não grava, com aviso. Texto vazio ou > 2000 → recusa
 * a nota com aviso. `removidas` apaga por id.
 */
export function mesclarNotas(
  atuais: ReadonlyArray<Nota>,
  enviadas: ReadonlyArray<{ id: string; texto: string; criadoEm?: Date }>,
  removidas: ReadonlyArray<string>,
  autorNome: string,
  agora: Date,
): { notas: Nota[]; avisos: string[]; mudou: boolean } {
  const avisos: string[] = [];
  let notas = atuais.map((n) => ({ ...n }));
  let mudou = false;
  if (removidas.length > 0) {
    const rem = new Set(removidas);
    const antes = notas.length;
    notas = notas.filter((n) => !rem.has(n.id));
    if (notas.length !== antes) mudou = true;
  }
  for (const e of enviadas) {
    const texto = e.texto.trim();
    if (!texto) { avisos.push(`nota ${e.id} ignorada: texto vazio`); continue; }
    if (texto.length > LIMITE_NOTA) { avisos.push(`nota ${e.id} ignorada: passa de ${LIMITE_NOTA} caracteres`); continue; }
    const existente = notas.find((n) => n.id === e.id);
    if (existente) {
      if (existente.texto !== texto) { existente.texto = texto; mudou = true; }
      continue;
    }
    if (notas.length >= LIMITE_NOTAS_POR_CONTATO) { avisos.push(`nota ${e.id} não gravada: limite de ${LIMITE_NOTAS_POR_CONTATO} notas por contato`); continue; }
    const criada = dataOk(e.criadoEm) && e.criadoEm.getTime() <= agora.getTime() + ENVIO_TOLERANCIA_FUTURO_MS ? e.criadoEm : agora;
    notas.push({ id: e.id, texto, autorNome: autorNome || 'Atendente', criadoEm: criada.toISOString() });
    mudou = true;
  }
  return { notas, avisos, mudou };
}

// ─── Espelho das etiquetas no lead ───────────────────────────────────────────────────────────────────────────────

export interface EspelhoLead {
  taskId: number;
  adicionar: string[];
  remover: string[];
}

/** Novas tags do lead (mantém as que ele já tem); null = nada muda. Nunca mexe nas etiquetas reservadas. */
export function aplicarEspelhoNasTags(tagsLead: ReadonlyArray<string>, adicionar: ReadonlyArray<string>, remover: ReadonlyArray<string>): string[] | null {
  const rem = new Set(remover.filter((n) => !etiquetaReservada(n)));
  const base = tagsLead.filter((t) => !rem.has(t));
  const tem = new Set(base);
  for (const n of adicionar) if (!etiquetaReservada(n) && !tem.has(n)) { base.push(n); tem.add(n); }
  const igual = base.length === tagsLead.length && base.every((t, i) => t === tagsLead[i]);
  return igual ? null : base;
}

/** Junta espelhos do mesmo lead (vários contatos do lote apontando para a mesma tarefa). */
export function juntarEspelhos(espelhos: ReadonlyArray<EspelhoLead>): EspelhoLead[] {
  const mapa = new Map<number, EspelhoLead>();
  for (const e of espelhos) {
    const atual = mapa.get(e.taskId) ?? { taskId: e.taskId, adicionar: [], remover: [] };
    atual.adicionar.push(...e.adicionar);
    atual.remover.push(...e.remover);
    mapa.set(e.taskId, atual);
  }
  return [...mapa.values()].map((e) => ({ taskId: e.taskId, adicionar: [...new Set(e.adicionar)], remover: [...new Set(e.remover)].filter((r) => !e.adicionar.includes(r)) }));
}

// ─── sincronizar ─────────────────────────────────────────────────────────────────────────────────────────────────

export type CodigoRecusa = 'ja_acompanhado' | 'etiqueta_inexistente' | 'carteira_cheia';

export interface ContatoResumo {
  telefone: string | null;
  nomeHash: string;
  nome: string | null;
  fase: FaseFunil | null;
  faseDesde: Date | null;
  etiquetas: number[];
  notasTotal: number;
  taskId: number | null;
  responsavelUserId: number | null;
  responsavelNome: string | null;
  naCarteira: boolean;
}

export interface ResultadoSincronia {
  /** Posição do item na lista enviada. */
  i: number;
  /** ok = gravado (ou já estava igual); recusado = não gravado (veja `codigo`/`motivo`); ignorado = não passa na regra da carteira. */
  status: 'ok' | 'recusado' | 'ignorado';
  codigo?: CodigoRecusa | 'sem_criterio';
  motivo?: string;
  avisos: string[];
  contato: ContatoResumo | null;
}

export interface ContextoSincronia {
  ator: Ator;
  atorNome: string;
  /** Catálogo `tags` inteiro: id → nome. */
  catalogo: ReadonlyMap<number, string>;
  /** Leads que o ator pode vincular: id → {tags, minha} (minha = lead do próprio atendente; só nela se espelham as etiquetas). */
  tarefas: ReadonlyMap<number, { tags: string[]; minha: boolean }>;
  nomeDoUsuario: (id: number) => string | null;
  /** Quantos contatos novos ainda cabem na carteira (LIMITE_CARTEIRA − total atual). */
  folga: number;
  agora: Date;
}

export interface PlanoSincronia {
  resultados: ResultadoSincronia[];
  inserir: LinhaCarteira[];
  atualizar: LinhaCarteira[];
  historico: EntradaHistorico[];
  espelhos: EspelhoLead[];
}

export function resumir(l: LinhaCarteira, nomeDoUsuario: (id: number) => string | null): ContatoResumo {
  return {
    telefone: l.telefone,
    nomeHash: l.nomeHash,
    nome: l.nome,
    fase: l.fase,
    faseDesde: l.fase ? l.faseDesde : null,
    etiquetas: l.etiquetas,
    notasTotal: l.notas.length,
    taskId: l.taskId,
    responsavelUserId: l.responsavelUserId,
    responsavelNome: l.responsavelUserId != null ? nomeDoUsuario(l.responsavelUserId) : null,
    naCarteira: naCarteira(l),
  };
}

const igualDatas = (a: Date | null, b: Date | null) => (a?.getTime() ?? null) === (b?.getTime() ?? null);
const mudouLinha = (a: LinhaCarteira, b: LinhaCarteira): boolean =>
  a.nome !== b.nome || a.telefone !== b.telefone || a.fase !== b.fase || !igualDatas(a.faseDesde, b.faseDesde) ||
  a.responsavelUserId !== b.responsavelUserId || !mesmaLista(a.etiquetas, b.etiquetas) || a.taskId !== b.taskId ||
  a.cidade !== b.cidade || a.uf !== b.uf || !igualDatas(a.ultimaConversaEm, b.ultimaConversaEm) ||
  JSON.stringify(a.notas) !== JSON.stringify(b.notas);

/**
 * Decide o que fazer com cada contato do lote, sem tocar no banco. Mesmas regras de posse do funil:
 * - contato LIVRE (sem linha, ou fora da carteira, ou sem responsável): o ator vira o responsável ao entrar na carteira;
 * - contato do próprio ator: atualiza;
 * - contato de OUTRO: atendente é recusado ("já é acompanhado por FULANO"), staff altera e o responsável continua o mesmo.
 * Etiqueta fora do catálogo recusa o contato inteiro. `etiquetas` é a lista completa (substitui); ausente = não mexe.
 * Itens do mesmo contato no lote valem em ordem. Nada é gravado para quem não passa na regra da carteira.
 */
export function planejarSincronia(itens: ReadonlyArray<ItemSincronia>, existentes: ReadonlyArray<LinhaCarteira>, ctx: ContextoSincronia): PlanoSincronia {
  const { ator, agora } = ctx;
  const estado: LinhaCarteira[] = existentes.map((l) => ({ ...l, etiquetas: [...l.etiquetas], notas: l.notas.map((n) => ({ ...n })) }));
  const novas = new Set<LinhaCarteira>();
  const tocadas = new Set<LinhaCarteira>();
  const historico: EntradaHistorico[] = [];
  const resultados: ResultadoSincronia[] = [];
  const espelhos: EspelhoLead[] = [];
  let folga = ctx.folga;

  itens.forEach((item, i) => {
    const ref = normalizarRef(item);
    const linha = acharLinha(ref, estado);
    const avisos: string[] = [];
    const recusar = (codigo: CodigoRecusa, motivo: string) =>
      resultados.push({ i, status: 'recusado', codigo, motivo, avisos, contato: linha ? resumir(linha, ctx.nomeDoUsuario) : null });

    if (linha && !podeAlterarLinha(ator, { fase: linha.fase, responsavelUserId: linha.responsavelUserId, noCarteira: naCarteira(linha) })) {
      return recusar('ja_acompanhado', motivoJaAcompanhado(ctx.nomeDoUsuario(linha.responsavelUserId as number)));
    }

    let etiquetas: number[] | undefined;
    if (item.etiquetas !== undefined) {
      etiquetas = dedupOrdenado(item.etiquetas);
      const faltam = etiquetas.filter((id) => !ctx.catalogo.has(id));
      if (faltam.length > 0) return recusar('etiqueta_inexistente', `etiqueta inexistente no catálogo do CRM: ${faltam.join(', ')}`);
    }

    const antes: LinhaCarteira = linha ?? {
      id: null,
      chave: chaveDoContato(ref.telefone, ref.nomeHash),
      telefone: ref.telefone,
      nomeHash: ref.nomeHash,
      nome: null,
      fase: null,
      faseDesde: agora,
      responsavelUserId: null,
      etiquetas: [],
      notas: [],
      ultimaConversaEm: null,
      taskId: null,
      cidade: null,
      uf: null,
    };
    const dentroAntes = linha ? naCarteira(linha) : false;
    const prop: LinhaCarteira = { ...antes, etiquetas: [...antes.etiquetas], notas: antes.notas.map((n) => ({ ...n })) };

    const nome = item.nome?.trim();
    if (nome) prop.nome = nome;
    if (!prop.telefone && ref.telefone) prop.telefone = ref.telefone;
    if (etiquetas) prop.etiquetas = etiquetas;
    const conversa = dataConversa(item.ultimaConversaEm, agora);
    if (conversa && (!prop.ultimaConversaEm || conversa.getTime() > prop.ultimaConversaEm.getTime())) prop.ultimaConversaEm = conversa;
    const cidade = item.cidade?.trim();
    if (cidade) prop.cidade = cidade;
    const uf = ufValida(item.uf);
    if (uf) prop.uf = uf;

    if (item.taskId === null) prop.taskId = null;
    else if (item.taskId !== undefined) {
      if (ctx.tarefas.has(item.taskId)) prop.taskId = item.taskId;
      else avisos.push(`vínculo com o lead ${item.taskId} ignorado: o lead não existe ou não é seu`);
    }

    const faseAntes = antes.fase;
    const respAntes = antes.responsavelUserId;
    if (item.fase !== undefined) {
      prop.fase = item.fase;
      prop.faseDesde = item.fase === faseAntes && linha ? antes.faseDesde : dataFaseDesde(item.faseDesde, agora);
    }

    const notasOut = mesclarNotas(prop.notas, item.notas ?? [], item.notasRemovidas ?? [], ctx.atorNome, agora);
    prop.notas = notasOut.notas;
    avisos.push(...notasOut.avisos);

    const dentroDepois = naCarteira(prop);
    if (!dentroDepois && !dentroAntes) {
      return void resultados.push({ i, status: 'ignorado', codigo: 'sem_criterio', motivo: MSG_SEM_CRITERIO, avisos, contato: linha ? resumir(linha, ctx.nomeDoUsuario) : null });
    }
    const entrando = dentroDepois && !dentroAntes;
    if (entrando && folga <= 0) return recusar('carteira_cheia', MSG_CARTEIRA_CHEIA);

    // Responsável: quem coloca o contato LIVRE na carteira passa a ser o dono (staff atualizando contato alheio não toma o dono).
    const livre = !linha || linha.responsavelUserId === null || !dentroAntes;
    if (entrando || (livre && dentroDepois)) prop.responsavelUserId = ator.id;

    if (!mudouLinha(antes, prop)) {
      return void resultados.push({ i, status: 'ok', avisos, contato: resumir(linha ?? prop, ctx.nomeDoUsuario) });
    }

    // Espelho no lead: só leads do próprio atendente e contato dele.
    const alvo = prop.taskId != null ? ctx.tarefas.get(prop.taskId) : undefined;
    if (alvo?.minha && prop.responsavelUserId === ator.id && (etiquetas !== undefined || prop.taskId !== antes.taskId)) {
      const nomes = (ids: ReadonlyArray<number>) => ids.map((id) => ctx.catalogo.get(id)).filter((n): n is string => !!n);
      espelhos.push({
        taskId: prop.taskId as number,
        adicionar: nomes(prop.etiquetas),
        remover: nomes(antes.etiquetas.filter((id) => !prop.etiquetas.includes(id))),
      });
    }

    let final: LinhaCarteira;
    if (linha) {
      Object.assign(linha, prop);
      tocadas.add(linha);
      final = linha;
    } else {
      estado.push(prop);
      novas.add(prop);
      final = prop;
    }
    if (entrando) folga -= 1;
    if (item.fase !== undefined && prop.fase !== faseAntes) {
      historico.push({ linha: final, tipo: 'fase', faseDe: faseAntes, fasePara: final.fase, deUserId: respAntes, paraUserId: final.responsavelUserId, obs: null });
    }
    resultados.push({ i, status: 'ok', avisos, contato: resumir(final, ctx.nomeDoUsuario) });
  });

  // Linha nova que só serviu de passagem (sem nada a gravar) não existe: `novas` só tem quem entrou na carteira.
  return { resultados, inserir: [...novas], atualizar: [...tocadas].filter((l) => !novas.has(l)), historico, espelhos: juntarEspelhos(espelhos) };
}

// ─── editar (admin/gerente ou o próprio responsável) ─────────────────────────────────────────────────────────────

export type EditarInput = z.infer<typeof editarInput>;
export type ErroEdicao =
  | { codigo: 'nao_encontrado' | 'sem_permissao' | 'etiqueta_inexistente' | 'tarefa_invalida' | 'nota_nao_encontrada'; mensagem: string }
  | { codigo: 'limite_notas'; mensagem: string };

export interface PlanoEdicao {
  linha: LinhaCarteira;
  historico: Array<Omit<EntradaHistorico, 'linha'>>;
  espelho: EspelhoLead | null;
  mudou: boolean;
}

export const MSG_EDITAR_SEM_PERMISSAO = 'Só o responsável pelo contato ou um gestor pode alterá-lo.';

/**
 * Aplica a edição do painel da Carteira. O destino da transferência já vem validado (ativo) pelo router. Ator = quem edita.
 * `tarefaExiste`: o lead vinculado existe (e o ator pode vê-lo); `leadDoResponsavel`: espelho só se o lead é do responsável.
 */
export function planejarEdicao(
  atual: LinhaCarteira,
  input: EditarInput,
  ator: Ator,
  atorNome: string,
  ctx: { catalogo: ReadonlyMap<number, string>; tarefa: { tags: string[]; doResponsavel: boolean } | null | undefined; novoIdNota: () => string; agora: Date },
): { erro: ErroEdicao } | { plano: PlanoEdicao } {
  if (!ehStaffFunil(ator.papel) && atual.responsavelUserId !== ator.id) return { erro: { codigo: 'sem_permissao', mensagem: MSG_EDITAR_SEM_PERMISSAO } };
  const linha: LinhaCarteira = { ...atual, etiquetas: [...atual.etiquetas], notas: atual.notas.map((n) => ({ ...n })) };
  const historico: PlanoEdicao['historico'] = [];

  if (input.etiquetas !== undefined) {
    const ids = dedupOrdenado(input.etiquetas);
    const faltam = ids.filter((id) => !ctx.catalogo.has(id));
    if (faltam.length > 0) return { erro: { codigo: 'etiqueta_inexistente', mensagem: `Etiqueta inexistente no catálogo do CRM: ${faltam.join(', ')}` } };
    linha.etiquetas = ids;
  }
  if (input.vincularTaskId !== undefined) {
    if (input.vincularTaskId !== null && !ctx.tarefa) return { erro: { codigo: 'tarefa_invalida', mensagem: 'Lead não encontrado (ou sem permissão para vinculá-lo).' } };
    linha.taskId = input.vincularTaskId;
  }
  if (input.fase !== undefined && input.fase !== atual.fase) {
    linha.fase = input.fase;
    linha.faseDesde = ctx.agora;
    historico.push({ tipo: 'fase', faseDe: atual.fase, fasePara: input.fase, deUserId: atual.responsavelUserId, paraUserId: atual.responsavelUserId, obs: null });
  }
  if (input.responsavelUserId !== undefined && input.responsavelUserId !== atual.responsavelUserId) {
    linha.responsavelUserId = input.responsavelUserId;
    historico.push({ tipo: 'transferencia', faseDe: linha.fase, fasePara: linha.fase, deUserId: atual.responsavelUserId, paraUserId: input.responsavelUserId, obs: null });
  }
  if (input.notaRemover !== undefined) {
    if (!linha.notas.some((n) => n.id === input.notaRemover)) return { erro: { codigo: 'nota_nao_encontrada', mensagem: 'Nota não encontrada.' } };
    linha.notas = linha.notas.filter((n) => n.id !== input.notaRemover);
  }
  if (input.notaAdicionar !== undefined) {
    if (linha.notas.length >= LIMITE_NOTAS_POR_CONTATO) return { erro: { codigo: 'limite_notas', mensagem: `Limite de ${LIMITE_NOTAS_POR_CONTATO} notas por contato.` } };
    linha.notas.push({ id: ctx.novoIdNota(), texto: input.notaAdicionar.trim(), autorNome: atorNome || 'Atendente', criadoEm: ctx.agora.toISOString() });
  }
  if (input.cidade !== undefined) linha.cidade = input.cidade.trim() || null;
  if (input.uf !== undefined) linha.uf = ufValida(input.uf);

  const mudou = mudouLinha(atual, linha);
  let espelho: EspelhoLead | null = null;
  if (mudou && linha.taskId != null && ctx.tarefa?.doResponsavel && (input.etiquetas !== undefined || linha.taskId !== atual.taskId)) {
    const nomes = (ids: ReadonlyArray<number>) => ids.map((id) => ctx.catalogo.get(id)).filter((n): n is string => !!n);
    espelho = { taskId: linha.taskId, adicionar: nomes(linha.etiquetas), remover: nomes(atual.etiquetas.filter((id) => !linha.etiquetas.includes(id))) };
  }
  return { plano: { linha, historico, espelho, mudou } };
}

// ─── Utilidades de exibição/exportação ───────────────────────────────────────────────────────────────────────────

/** Telefone canônico do funil (55 + DDD + 8 dígitos, sem o 9) → número para o wa.me (celular recebe o 9 de volta). */
export function telefoneParaWhatsapp(tel: string | null | undefined): string | null {
  const d = (tel ?? '').replace(/\D/g, '');
  if (!d) return null;
  const m = /^55(\d{2})([6-9]\d{7})$/.exec(d);
  return m ? `55${m[1]}9${m[2]}` : d;
}

/** Escapa `%`, `_` e `\` para ILIKE. */
export const escaparLike = (s: string): string => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Planilha: célula que começa com = + - @ vira texto (impede fórmula em Excel/Sheets). */
export function celulaCsv(valor: unknown): string {
  let s = valor == null ? '' : String(valor);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const CABECALHO_CSV = ['Nome', 'Telefone', 'Cidade', 'UF', 'Responsável', 'Fase', 'Na fase desde', 'Etiquetas', 'Última conversa', 'Última compra', 'Pedidos faturados', 'Lead (id)', 'Lead (título)', 'Notas', 'Atualizado em'] as const;

/** CSV em UTF-8 com BOM, separador ponto e vírgula, quebra CRLF (abre direto no Excel em português). */
export function montarCsv(linhas: ReadonlyArray<ReadonlyArray<unknown>>): string {
  return `﻿${[CABECALHO_CSV, ...linhas].map((l) => l.map(celulaCsv).join(';')).join('\r\n')}\r\n`;
}

export function formatarDataHoraBR(d: Date | null | undefined): string {
  if (!d || !Number.isFinite(d.getTime())) return '';
  const p = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? '';
  return `${g('day')}/${g('month')}/${g('year')} ${g('hour')}:${g('minute')}`;
}
export function formatarDataBR(d: Date | null | undefined): string {
  return formatarDataHoraBR(d).slice(0, 10);
}

// ─── Compras por contato ─────────────────────────────────────────────────────────────────────────────────────────

export interface ComprasContato {
  ultimaCompraEm: Date | null;
  totalPedidos: number;
  pedidosEmAberto: number;
}

/**
 * Última compra e nº de pedidos por contato, reaproveitando `consolidarUltimasCompras` (a regra de pedidos do Radar/Vita Zap):
 * compra = pedido FATURADO; pedido → lead por vínculo direto ou CNPJ; lead → contato pelo vínculo (taskId) ou pelo telefone.
 * Um contato soma todos os telefones dos leads dele.
 */
export function agregarComprasPorContato(
  contatos: ReadonlyArray<{ id: number; telefone: string | null; taskId: number | null }>,
  leads: ReadonlyArray<{ id: number; title: string; phone: string | null; cnpj: string | null }>,
  pedidos: ReadonlyArray<PedidoParaCompra>,
): Map<number, ComprasContato> {
  const tarefas: TarefaParaCompra[] = leads.map((l) => ({ id: l.id, title: l.title, phone: l.phone, cnpj: l.cnpj, notes: null }));
  const { itens } = consolidarUltimasCompras(tarefas, [...pedidos], Number.MAX_SAFE_INTEGER);
  const porTel = new Map(itens.map((i) => [i.telefone, i]));
  const telDoLead = new Map<number, string>();
  const telsPorChave = new Map<string, Set<string>>();
  for (const l of leads) {
    const tel = phoneOfTask({ phone: l.phone, title: l.title, notes: null });
    if (!tel) continue;
    telDoLead.set(l.id, tel);
    const chave = chaveTelefone(tel);
    if (chave) telsPorChave.set(chave, (telsPorChave.get(chave) ?? new Set()).add(tel));
  }
  const saida = new Map<number, ComprasContato>();
  for (const c of contatos) {
    const tels = new Set<string>(c.telefone ? (telsPorChave.get(c.telefone) ?? []) : []);
    const doVinculo = c.taskId != null ? telDoLead.get(c.taskId) : undefined;
    if (doVinculo) tels.add(doVinculo);
    const r: ComprasContato = { ultimaCompraEm: null, totalPedidos: 0, pedidosEmAberto: 0 };
    for (const t of tels) {
      const x = porTel.get(t);
      if (!x) continue;
      r.totalPedidos += x.totalPedidos;
      r.pedidosEmAberto += x.pedidosEmAberto;
      if (x.ultimaCompraEm && (!r.ultimaCompraEm || x.ultimaCompraEm > r.ultimaCompraEm)) r.ultimaCompraEm = x.ultimaCompraEm;
    }
    saida.set(c.id, r);
  }
  return saida;
}
