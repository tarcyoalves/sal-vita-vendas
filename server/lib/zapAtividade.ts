// Atividade diária do atendente no Vita Zap (contrato 0786, 08/12/2026). Lógica pura: validação, datas e agregação do painel.
// A extensão manda o TOTAL do dia; o servidor guarda o MAIOR valor por campo (GREATEST), então reenvio não duplica e dois
// computadores do mesmo atendente não se apagam. Dia = 'AAAA-MM-DD' no fuso de Fortaleza (UTC-3, sem horário de verão).
import { z } from 'zod';
import { TRPCError } from '@trpc/server';

export const CAMPOS_ATIVIDADE = ['contatosFeitos', 'contatosClientes', 'agendamentos', 'leadsCriados', 'fasesMovidas', 'mensagensEnviadas'] as const;
export type CampoAtividade = (typeof CAMPOS_ATIVIDADE)[number];
export type Totais = Record<CampoAtividade, number>;

export const MAX_DIAS_POR_ENVIO = 31;
export const MAX_DIAS_PASSADO = 31;
export const TOLERANCIA_FUTURO_DIAS = 1;
export const MAX_DIAS_PAINEL = 92;
export const MAX_CONTADOR = 5000;
export const MAX_MENSAGENS = 50_000;

const DIA_MS = 86_400_000;
const FORTALEZA_MS = -3 * 3_600_000;

/** 'AAAA-MM-DD' válido no calendário (rejeita 2026-02-30). */
export function dataValida(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}
const diaMs = (s: string): number => Date.parse(`${s}T00:00:00Z`);
export const diaDeFortaleza = (agora: Date): string => new Date(agora.getTime() + FORTALEZA_MS).toISOString().slice(0, 10);
export const somarDias = (s: string, n: number): string => new Date(diaMs(s) + n * DIA_MS).toISOString().slice(0, 10);
export const diferencaDias = (de: string, ate: string): number => Math.round((diaMs(ate) - diaMs(de)) / DIA_MS);

const dataIso = z.string().refine(dataValida, 'data inválida (use AAAA-MM-DD)');
const contador = z.number().int().min(0).max(MAX_CONTADOR);

export const diaAtividadeInput = z
  .object({
    data: dataIso,
    contatosFeitos: contador,
    contatosClientes: contador,
    agendamentos: contador,
    leadsCriados: contador,
    fasesMovidas: contador,
    mensagensEnviadas: z.number().int().min(0).max(MAX_MENSAGENS),
  })
  .strict();

export const registrarAtividadeInput = z
  .object({
    dias: z.array(diaAtividadeInput).min(1).max(MAX_DIAS_POR_ENVIO),
    versaoExtensao: z.string().max(20).optional(),
  })
  .strict();
export type DiaAtividade = z.infer<typeof diaAtividadeInput>;

export const painelAtividadeInput = z.object({ de: dataIso, ate: dataIso }).strict();

/** Regras que dependem do relógio e do conjunto: datas distintas, nem no futuro (+1 dia) nem mais de 31 dias atrás. */
export function validarDias(dias: ReadonlyArray<{ data: string }>, agora: Date): void {
  const hoje = diaDeFortaleza(agora);
  const max = somarDias(hoje, TOLERANCIA_FUTURO_DIAS);
  const min = somarDias(hoje, -MAX_DIAS_PASSADO);
  const vistos = new Set<string>();
  for (const { data } of dias) {
    if (vistos.has(data)) throw new TRPCError({ code: 'BAD_REQUEST', message: `Data repetida no envio: ${data}.` });
    vistos.add(data);
    if (data > max) throw new TRPCError({ code: 'BAD_REQUEST', message: `Data no futuro: ${data}.` });
    if (data < min) throw new TRPCError({ code: 'BAD_REQUEST', message: `Data com mais de ${MAX_DIAS_PASSADO} dias: ${data}.` });
  }
}

export function validarPeriodo(de: string, ate: string): void {
  const n = diferencaDias(de, ate);
  if (n < 0) throw new TRPCError({ code: 'BAD_REQUEST', message: 'A data inicial é depois da final.' });
  if (n + 1 > MAX_DIAS_PAINEL) throw new TRPCError({ code: 'BAD_REQUEST', message: `O período pode ter no máximo ${MAX_DIAS_PAINEL} dias.` });
}

export const totaisZerados = (): Totais => ({ contatosFeitos: 0, contatosClientes: 0, agendamentos: 0, leadsCriados: 0, fasesMovidas: 0, mensagensEnviadas: 0 });

/** Mesma regra do `GREATEST` do banco, para testar sem banco: maior valor por campo. */
export function maiorPorCampo(atual: Totais | null, recebido: Totais): Totais {
  const r = totaisZerados();
  for (const c of CAMPOS_ATIVIDADE) r[c] = Math.max(atual?.[c] ?? 0, recebido[c]);
  return r;
}

export interface LinhaAtividade extends Totais {
  userId: number;
  data: string;
  atualizadoEm: Date;
}
export interface PessoaPainel {
  userId: number;
  nome: string;
}
export interface AtendentePainel {
  userId: number;
  nome: string;
  totais: Totais;
  diasAtivos: number;
  ultimoEnvio: Date | null;
  porDia: Array<{ data: string } & Totais>;
}

export const diaTeveAtividade = (t: Totais): boolean => CAMPOS_ATIVIDADE.some((c) => t[c] > 0);

/** Um item por pessoa (inclui quem não tem nenhum registro, com zeros). Ordem: mais contatos feitos primeiro; zerados no fim, por nome. */
export function montarPainel(pessoas: ReadonlyArray<PessoaPainel>, linhas: ReadonlyArray<LinhaAtividade>): AtendentePainel[] {
  const porUsuario = new Map<number, LinhaAtividade[]>();
  for (const l of linhas) {
    const lista = porUsuario.get(l.userId);
    if (lista) lista.push(l);
    else porUsuario.set(l.userId, [l]);
  }
  const itens = pessoas.map((p): AtendentePainel => {
    const proprias = (porUsuario.get(p.userId) ?? []).slice().sort((a, b) => a.data.localeCompare(b.data));
    const totais = totaisZerados();
    let ultimo: Date | null = null;
    for (const l of proprias) {
      for (const c of CAMPOS_ATIVIDADE) totais[c] += l[c];
      if (!ultimo || l.atualizadoEm.getTime() > ultimo.getTime()) ultimo = l.atualizadoEm;
    }
    return {
      userId: p.userId,
      nome: p.nome,
      totais,
      diasAtivos: proprias.filter(diaTeveAtividade).length,
      ultimoEnvio: ultimo,
      porDia: proprias.map((l) => ({
        data: l.data, contatosFeitos: l.contatosFeitos, contatosClientes: l.contatosClientes, agendamentos: l.agendamentos,
        leadsCriados: l.leadsCriados, fasesMovidas: l.fasesMovidas, mensagensEnviadas: l.mensagensEnviadas,
      })),
    };
  });
  return itens.sort((a, b) => b.totais.contatosFeitos - a.totais.contatosFeitos || a.nome.localeCompare(b.nome, 'pt-BR'));
}
