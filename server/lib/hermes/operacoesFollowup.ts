// Follow-up (F3) e inteligência de vendas (F4) da ponte Hermes: acesso ao banco do CRM. Regras puras em ./followup e ./vendas.
// O CRM NÃO envia mensagem nem e-mail: só informa o Hermes e cria tarefas para os atendentes.
import { sql } from 'drizzle-orm';
import { db } from '../../db';
import { linhasDoResultado } from '../recoveryTrack';
import { arrayTexto, atendentesAtivos, atualizarNotas, emOptOut, trava, userIdDe, type RespostaHermes } from './operacoes';
import { TAG_HERMES, TAG_TAREFA, escolherAtendente, mesclarTags, modoAtendente, toneladasDosItens, type Atendente } from './puro';
import {
  DIAS_TENTATIVA, MAX_ITENS_FOLLOWUP, NOTA_SIMULACAO, PREFIXO_TAG_PERDA, decidirResultado, dentroDaJanela, resumoCurto,
  simulacaoFollowup, tentativaDevida, type ItemFollowup, type ResultadoBody,
} from './followup';
import {
  LIMITE_GERAR_PADRAO, TAG_RECOMPRA, TAG_REATIVACAO, TOP_RELATORIO, analisarClientes, candidatosTarefa, itemRelatorio, parados,
  recompraAtrasada, simulacaoRecompra, type PedidoFaturado,
} from './vendas';

const DIA_MS = 86_400_000;
const TIPOS_FU_RX = ':(orcamento|follow_up)$';
const EPOCH_MS = (col: string) => sql.raw(`(extract(epoch from ${col}) * 1000)::bigint`);

// Reserva do follow-up (linha em `hermes_idempotencia`, task_id 0 para não entrar em nenhum JOIN com tasks): quem
// consulta leva o item e ele não volta até a reserva vencer. 20 h: maior que a janela de 10 h (não repete no mesmo
// dia se o resultado não chegar) e menor que 24 h (a rotina diária no mesmo horário reoferece no dia seguinte).
export const RESERVA_FOLLOWUP_MS = 20 * 3_600_000;
export const chaveReservaFollowup = (taskId: number, tentativa: 1 | 2): string => `fu-reserva:${taskId}:${tentativa}`;

/** Atômico (um comando): true só para quem pegou; reserva vencida pode ser retomada. */
async function reservarFollowup(taskId: number, tentativa: 1 | 2, agora: Date): Promise<boolean> {
  const vencidaAte = new Date(agora.getTime() - RESERVA_FOLLOWUP_MS).toISOString();
  const r = await db.execute(sql`
    INSERT INTO hermes_idempotencia (chave, task_id, criado_em)
    VALUES (${chaveReservaFollowup(taskId, tentativa)}, 0, ${agora.toISOString()}::timestamp)
    ON CONFLICT (chave) DO UPDATE SET criado_em = EXCLUDED.criado_em
      WHERE hermes_idempotencia.criado_em <= ${vencidaAte}::timestamp
    RETURNING id`);
  return linhasDoResultado(r).length > 0;
}

const tagsDe = (v: unknown): string[] => (Array.isArray(v) ? (v as unknown[]).map(String) : []);

interface VencidaRow { task_id: number; titulo: string; vencida_ha_horas: number; atendente: string | null }

async function tarefasGrandesVencidas(agora: Date): Promise<VencidaRow[]> {
  const r = await db.execute(sql`
    SELECT id, title, assigned_to, ${EPOCH_MS('reminder_date')} AS venc_ms FROM tasks
    WHERE status = 'pending' AND 'hermes-tarefa' = ANY(tags) AND hot_lead = TRUE
      AND reminder_date IS NOT NULL AND reminder_date <= ${agora.toISOString()}::timestamp
    ORDER BY reminder_date LIMIT 50`);
  return linhasDoResultado(r).map((x) => ({
    task_id: Number(x.id), titulo: resumoCurto(String(x.title ?? '')),
    vencida_ha_horas: Math.max(0, Math.floor((agora.getTime() - Number(x.venc_ms)) / 3_600_000)),
    atendente: (x.assigned_to as string | null) ?? null,
  }));
}

export async function getFollowups(agora: Date = new Date()): Promise<RespostaHermes> {
  const simulacao = simulacaoFollowup();
  if (!dentroDaJanela(agora)) return { http: 200, corpo: { ok: true, simulacao, fora_da_janela: true, itens: [], tarefas_vencidas: [] } };
  const corte = new Date(agora.getTime() - DIAS_TENTATIVA[1] * DIA_MS);
  const r = await db.execute(sql`
    SELECT t.id, t.title, t.tags, t.hot_lead, t.phone, ${EPOCH_MS('t.created_at')} AS criado_ms,
      regexp_replace(i.chave, ${TIPOS_FU_RX}, '') AS chat_id
    FROM tasks t JOIN hermes_idempotencia i ON i.task_id = t.id
    WHERE t.status = 'pending' AND 'hermes-tarefa' = ANY(t.tags) AND t.hot_lead = FALSE
      AND i.chave ~ ${TIPOS_FU_RX} AND t.created_at <= ${corte.toISOString()}::timestamp AND t.phone IS NOT NULL
    ORDER BY t.created_at LIMIT 200`);
  // Antes de reservar: se esta consulta falhar, nenhum item fica preso.
  const vencidas = await tarefasGrandesVencidas(agora);
  const itens: ItemFollowup[] = [];
  for (const x of linhasDoResultado(r)) {
    if (itens.length >= MAX_ITENS_FOLLOWUP) break;
    const tentativa = tentativaDevida({
      id: Number(x.id), titulo: String(x.title ?? ''), tags: tagsDe(x.tags), hotLead: x.hot_lead === true,
      criadoEm: new Date(Number(x.criado_ms)),
    }, agora);
    if (tentativa === null) continue;
    const fone = String(x.phone);
    if (await emOptOut(fone)) continue;
    // Em simulação nada é enviado, então nada é reservado.
    if (!simulacao && !(await reservarFollowup(Number(x.id), tentativa, agora))) continue;
    itens.push({ task_id: Number(x.id), chat_id: String(x.chat_id), telefone: fone, tentativa, resumo_curto: resumoCurto(String(x.title ?? '')) });
  }
  return { http: 200, corpo: { ok: true, simulacao, itens, tarefas_vencidas: vencidas } };
}

export async function postResultadoFollowup(id: number, b: ResultadoBody, agora: Date = new Date()): Promise<RespostaHermes> {
  const r = await db.execute(sql`
    SELECT t.id, t.tags, t.status FROM tasks t JOIN hermes_idempotencia i ON i.task_id = t.id
    WHERE t.id = ${id} AND 'hermes-tarefa' = ANY(t.tags) AND i.chave ~ ${TIPOS_FU_RX} LIMIT 1`);
  const t = linhasDoResultado(r)[0];
  if (!t) return { http: 404, corpo: { error: 'tarefa de follow-up não encontrada' } };
  if (simulacaoFollowup()) {
    await atualizarNotas(id, NOTA_SIMULACAO(agora, b), null);
    return { http: 200, corpo: { ok: true, simulacao: true } };
  }
  if (t.status !== 'pending') return { http: 409, corpo: { error: 'tarefa não está pendente' } };
  const tags = tagsDe(t.tags);
  const d = decidirResultado(tags, b, agora);
  if (d.tipo === 'ordem_invalida') return { http: 409, corpo: { error: 'tentativa fora de ordem', tentativa_esperada: d.esperada } };
  const merged = mesclarTags(tags, d.tags);
  const extra = d.fechar ? sql`tags = ${arrayTexto(merged)}, status = 'completed'` : sql`tags = ${arrayTexto(merged)}`;
  await atualizarNotas(id, d.nota, extra);
  // Envio que comprovadamente não saiu volta na próxima consulta (contrato). Sem resultado, a reserva segura o item.
  if (!b.enviado) await db.execute(sql`DELETE FROM hermes_idempotencia WHERE chave = ${chaveReservaFollowup(id, b.tentativa)}`);
  return { http: 200, corpo: { ok: true, simulacao: false, fechada: d.fechar !== null, ...(d.fechar ? { motivo_perda: d.fechar } : {}) } };
}

// ── F4 ───────────────────────────────────────────────────────────────────────

async function pedidosFaturados(): Promise<PedidoFaturado[]> {
  const r = await db.execute(sql`
    SELECT regexp_replace(cnpj, '[^0-9]', '', 'g') AS doc, COALESCE(faturado_em, criado_em) AS data, itens,
      COALESCE(NULLIF(razao_social, ''), NULLIF(cliente_nome, ''), '') AS nome, cidade, uf
    FROM fat_orders
    WHERE status = 'faturado' AND COALESCE(faturado_em, criado_em) ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}'
      AND length(regexp_replace(cnpj, '[^0-9]', '', 'g')) IN (11, 14)
    ORDER BY COALESCE(faturado_em, criado_em) DESC LIMIT 20000`);
  return linhasDoResultado(r).map((o) => ({
    doc: String(o.doc), data: String(o.data), toneladas: toneladasDosItens(o.itens),
    nome: String(o.nome ?? ''), cidade: String(o.cidade ?? ''), uf: String(o.uf ?? ''),
  }));
}

export async function getRelatorioVendas(agora: Date = new Date()): Promise<RespostaHermes> {
  const perfis = analisarClientes(await pedidosFaturados(), agora);
  const desde = new Date(agora.getTime() - DIA_MS).toISOString();
  const criadas = await db.execute(sql`
    SELECT CASE WHEN 'hermes-tarefa' = ANY(t.tags) THEN (CASE WHEN i.chave LIKE 'vendas:%' THEN split_part(i.chave, ':', 3) ELSE COALESCE(substring(i.chave from ':([a-z_]+)$'), 'outra') END) ELSE 'lead' END AS tipo,
      count(*)::int AS n
    FROM tasks t LEFT JOIN hermes_idempotencia i ON i.task_id = t.id
    WHERE 'hermes' = ANY(t.tags) AND t.created_at >= ${desde}::timestamp GROUP BY 1`);
  const perdas = await db.execute(sql`
    SELECT substring(p.tag from ${PREFIXO_TAG_PERDA.length + 1}) AS motivo, count(*)::int AS n
    FROM tasks t, unnest(t.tags) AS p(tag)
    WHERE p.tag LIKE ${PREFIXO_TAG_PERDA + '%'} AND t.updated_at >= ${new Date(agora.getTime() - 30 * DIA_MS).toISOString()}::timestamp GROUP BY 1`);
  const mapa = (rs: Record<string, unknown>[], k: string) => Object.fromEntries(rs.map((x) => [String(x[k]), Number(x.n)]));
  return {
    http: 200,
    corpo: {
      ok: true, gerado_em: agora.toISOString(), clientes_analisados: perfis.length,
      recompra_atrasada: recompraAtrasada(perfis).map(itemRelatorio),
      parados_mais_de_90_dias: parados(perfis).map(itemRelatorio),
      criadas_ultimas_24h: mapa(linhasDoResultado(criadas), 'tipo'),
      tarefas_30t_vencidas: await tarefasGrandesVencidas(agora),
      perdas_por_motivo_30d: mapa(linhasDoResultado(perdas), 'motivo'),
    },
  };
}

export async function postGerarTarefas(limite: number | undefined, agora: Date = new Date()): Promise<RespostaHermes> {
  const simulacao = simulacaoRecompra();
  const cands = candidatosTarefa(analisarClientes(await pedidosFaturados(), agora), agora, limite ?? LIMITE_GERAR_PADRAO);
  const vista = (c: (typeof cands)[number]) => ({ tipo: c.tipo, titulo: c.titulo, grande: c.grande });
  if (simulacao) return { http: 200, corpo: { ok: true, simulacao: true, criaria: cands.map(vista) } };
  const criadas: ReturnType<typeof vista>[] = [];
  let jaExistiam = 0;
  let ativos: Atendente[] | undefined;
  for (const c of cands) {
    const tags = [...new Set([TAG_HERMES, TAG_TAREFA, c.tipo === 'recompra' ? TAG_RECOMPRA : TAG_REATIVACAO, ...(c.tipo === 'reativacao' ? [TAG_RECOMPRA] : [])])];
    const prazo = new Date(agora.getTime() + (c.grande ? 3_600_000 : DIA_MS));
    const dono = linhasDoResultado(await db.execute(sql`
      SELECT assigned_to FROM tasks WHERE cnpj = ${c.doc} AND NOT ('hermes-tarefa' = ANY(tags)) AND COALESCE(assigned_to, '') <> ''
      ORDER BY updated_at DESC LIMIT 1`))[0]?.assigned_to as string | undefined;
    const atendente = escolherAtendente(dono ?? null, ativos ??= await atendentesAtivos(), Math.random, modoAtendente());
    const nota = `[${agora.toISOString()}] hermes/${c.tipo}: ${c.titulo}${atendente ? ` (atendente: ${atendente.nome}${dono ? '' : ', fila aleatória'})` : ''}`;
    const [, ins] = await db.batch([
      db.execute(trava(`hermes-recompra:${c.chave}`)),
      db.execute(sql`
        WITH nova AS (
        INSERT INTO tasks (user_id, assigned_to, client_id, title, notes, tags, reminder_date, reminder_enabled, status, priority, hot_lead, cnpj, email_confirmed)
        SELECT ${userIdDe(atendente)}::integer, ${atendente?.nome ?? null}::text, 0, ${c.titulo}::text, ${nota}::text, ${arrayTexto(tags)}, ${prazo.toISOString()}::timestamp,
          TRUE, 'pending', ${c.grande ? 'high' : 'medium'}::text, ${c.grande}::boolean, ${c.doc}::text, FALSE
        WHERE NOT EXISTS (SELECT 1 FROM hermes_idempotencia WHERE chave = ${c.chave})
        RETURNING id
        ), gravada AS (
          INSERT INTO hermes_idempotencia (chave, task_id) SELECT ${c.chave}::text, id FROM nova ON CONFLICT (chave) DO NOTHING
        )
        SELECT id FROM nova`),
    ]);
    const novo = linhasDoResultado(ins)[0]?.id;
    if (novo === undefined || novo === null) { jaExistiam++; continue; }
    criadas.push(vista(c));
  }
  return { http: 200, corpo: { ok: true, simulacao: false, criadas: criadas.length, ja_existiam: jaExistiam, tarefas: criadas } };
}
