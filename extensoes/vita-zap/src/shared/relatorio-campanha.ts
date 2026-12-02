// Relatório da campanha por contato (v0.7.73). Funções PURAS: sem rede, sem chrome, sem DOM.
//
// Só junta o que a extensão JÁ guardava: a campanha (itens), o registro de envios, o acompanhamento (follow-up) e o "resultado por
// texto". Nada é lido no WhatsApp para montar o relatório e nada é enviado a lugar nenhum.
//
// Honestidade da tela: a extensão NUNCA sabe se a mensagem foi "lida" nem "entregue". "Respondeu" quer dizer "a leitura da conversa
// que o follow-up já faz viu uma resposta do cliente"; "Sem resposta observada" quer dizer "olhei e não vi resposta" (não garante nada).

import type { Campanha, ItemCampanha, StatusItem } from './campanha';
import { partesNoFuso } from './datas';
import { gerarCsv, type Envio } from './exportar';
import type { Followup } from './followup';
import { normalizarTexto } from './nomes';
import type { EnvioDoTexto } from './resultado-texto';

export type SituacaoRelatorio = 'preparado' | 'enviado' | 'respondeu' | 'sem_resposta' | 'pulado' | 'revisar';

export const SITUACOES: ReadonlyArray<SituacaoRelatorio> = ['preparado', 'enviado', 'respondeu', 'sem_resposta', 'pulado', 'revisar'];

export const ROTULO_SITUACAO: Record<SituacaoRelatorio, string> = {
  preparado: 'Preparado (não enviado)',
  enviado: 'Enviado',
  respondeu: 'Respondeu',
  sem_resposta: 'Sem resposta observada',
  pulado: 'Pulado/Fora',
  revisar: 'Revisar',
};

/** Legenda fixa, sempre visível junto do relatório. */
export const LEGENDA_RELATORIO =
  "A extensão só mostra o que conseguiu observar no WhatsApp Web. 'Sem resposta observada' não garante que o cliente não respondeu.";

export interface LinhaRelatorio {
  chave: string;
  nome: string;
  situacao: SituacaoRelatorio;
  /** Quando a mensagem saiu (ISO), se saiu. */
  enviadoEm: string | null;
  /** Como saiu. null = não registrado (campanhas anteriores à 0.7.73) ou não enviado. */
  forma: 'manual' | 'automatico' | null;
  /** Quando a extensão OBSERVOU a resposta (ISO). Não é a hora em que o cliente escreveu. */
  respondeuEm: string | null;
  /** Quando a extensão olhou e não viu resposta (ISO), na situação "Sem resposta observada". */
  observadoEm: string | null;
  motivo: string | null;
  /** "Anexo enviado N de M": só em campanha com anexos. */
  anexos: { enviados: number; total: number } | null;
  telefone: string | null;
}

export interface FontesRelatorio {
  envios: ReadonlyArray<Envio>;
  followups: ReadonlyArray<Followup>;
  resultadosTexto: ReadonlyArray<EnvioDoTexto>;
  /** Telefone por chave do contato, quando a extensão o conhece (CRM local). */
  telefones?: ReadonlyMap<string, string>;
}

const iso = (v: string | null | undefined): string | null => (v && !Number.isNaN(new Date(v).getTime()) ? v : null);

/** Datas do tipo "02/12/2026 14:30", no fuso de Fortaleza (sempre o mesmo formato, em qualquer navegador). */
export function formatarDataHoraBr(valor: string | null | undefined): string {
  const v = iso(valor);
  if (!v) return '';
  const p = partesNoFuso(new Date(v));
  const d2 = (n: number) => String(n).padStart(2, '0');
  return `${d2(p.dia)}/${d2(p.mes)}/${p.ano} ${d2(p.hora)}:${d2(p.minuto)}`;
}

const MOTIVO_JA_RESPONDI = 'você já respondeu depois do cliente';

/**
 * O que a leitura do follow-up diz sobre ESTE disparo. `respondeu`: a IA/regra classificou uma resposta do cliente (qualquer classe que não
 * seja "sem resposta"), ou a leitura viu que o cliente escreveu e você já respondeu. `semResposta`: a leitura viu a conversa e o cliente
 * não escreveu depois do disparo (estado de cobrança, cobrança já feita, ou "sem resposta" no motivo). Dúvida (estado "revisar" sem
 * resposta classificada, leitura nunca feita) NÃO conta como nada: fica "Enviado".
 */
export function leituraDoFollowup(f: Followup | undefined): { respondeuEm: string | null; semRespostaEm: string | null } {
  const nada = { respondeuEm: null, semRespostaEm: null };
  if (!f || f.origem === 'reativacao') return nada;
  const quando = iso(f.verificadoEm);
  const classe = f.classe;
  if (classe && classe !== 'sem_resposta') return { respondeuEm: quando ?? iso(f.atualizadoEm), semRespostaEm: null };
  if (f.estado === 'resolvido' && f.motivo === MOTIVO_JA_RESPONDI) return { respondeuEm: quando ?? iso(f.atualizadoEm), semRespostaEm: null };
  if (f.estado === 'revisar') return nada;
  if (!quando) return nada;
  if (new Date(quando).getTime() < new Date(f.enviadoEm).getTime()) return nada;
  const motivo = f.motivo ?? '';
  const viuSemResposta = f.estado === 'cobranca' || f.cobrancas.length > 0 || /^sem resposta/i.test(motivo) || /^contatado há menos de/i.test(motivo);
  return viuSemResposta ? { respondeuEm: null, semRespostaEm: quando } : nada;
}

const MOTIVO_PADRAO: Partial<Record<StatusItem, string>> = {
  pulado: 'pulado nesta campanha',
  nao_cliente: 'marcado como "não é cliente"',
  nao_enviar: 'está em "não enviar mais"',
  problema: 'a extensão não conseguiu preparar a mensagem',
  revisar: 'confira no WhatsApp se a mensagem saiu',
  aguardando_crm: 'o CRM não respondeu; nada foi aberto nem enviado',
};

function linhaDoItem(c: Campanha, item: ItemCampanha, fontes: FontesRelatorio, envios: Map<string, Envio>, followups: Map<string, Followup>, textos: Map<string, EnvioDoTexto>): LinhaRelatorio {
  const id = `${c.id}:${item.chave}`;
  const envio = envios.get(id);
  const total = c.anexos?.length ?? 0;
  const anexos = total > 0 && item.progresso ? { enviados: Math.min(total, Math.max(0, item.progresso.anexosEnviados)), total } : null;
  const base: LinhaRelatorio = {
    chave: item.chave,
    nome: item.nome,
    situacao: 'preparado',
    enviadoEm: null,
    forma: null,
    respondeuEm: null,
    observadoEm: null,
    motivo: null,
    anexos,
    telefone: fontes.telefones?.get(item.chave) ?? null,
  };
  const textoSaiu = item.status === 'enviado' || (item.status === 'pendente' && item.progresso?.textoEnviado === true);
  if (textoSaiu) {
    const enviadoEm = iso(envio?.enviadoEm) ?? iso(item.atualizadoEm);
    const forma = envio?.modo ?? null;
    const leitura = leituraDoFollowup(followups.get(id));
    const respondeuTexto = iso(textos.get(id)?.respondeuEm);
    const respondeuEm = respondeuTexto ?? leitura.respondeuEm;
    const situacao: SituacaoRelatorio = respondeuEm ? 'respondeu' : leitura.semRespostaEm ? 'sem_resposta' : 'enviado';
    const motivo = item.status === 'enviado' ? item.motivo : 'o texto saiu; faltam anexos';
    return { ...base, situacao, enviadoEm, forma, respondeuEm: respondeuEm ?? null, observadoEm: situacao === 'sem_resposta' ? leitura.semRespostaEm : null, motivo };
  }
  switch (item.status) {
    case 'pendente':
      return base;
    case 'aguardando_crm':
      return { ...base, situacao: 'preparado', motivo: item.motivo ?? MOTIVO_PADRAO.aguardando_crm ?? null };
    case 'pulado':
    case 'nao_cliente':
    case 'nao_enviar':
      return { ...base, situacao: 'pulado', motivo: item.motivo ?? MOTIVO_PADRAO[item.status] ?? null };
    case 'problema':
      return { ...base, situacao: 'revisar', motivo: `problema: ${item.motivo ?? MOTIVO_PADRAO.problema}` };
    case 'revisar':
      return { ...base, situacao: 'revisar', motivo: item.motivo ?? MOTIVO_PADRAO.revisar ?? null };
    default:
      return base;
  }
}

/** Uma linha por contato da campanha, na ordem da campanha. */
export function montarRelatorio(c: Campanha, fontes: FontesRelatorio): LinhaRelatorio[] {
  const envios = new Map(fontes.envios.filter((e) => e.campanhaId === c.id).map((e) => [e.id, e]));
  const followups = new Map(fontes.followups.filter((f) => f.campanhaId === c.id).map((f) => [f.id, f]));
  const textos = new Map(fontes.resultadosTexto.map((t) => [t.id, t]));
  return c.itens.map((i) => linhaDoItem(c, i, fontes, envios, followups, textos));
}

export interface ResumoRelatorio {
  total: number;
  porSituacao: Record<SituacaoRelatorio, number>;
  /** Contatos cuja mensagem saiu (Enviado + Respondeu + Sem resposta observada). */
  enviados: number;
  respondeu: number;
  /** Respondeu / enviados, em %, arredondado. null enquanto nada saiu. É a resposta OBSERVADA, nunca "lido" nem "entregue". */
  taxaRespostaObservada: number | null;
}

export function resumirRelatorio(linhas: ReadonlyArray<LinhaRelatorio>): ResumoRelatorio {
  const porSituacao = Object.fromEntries(SITUACOES.map((s) => [s, 0])) as Record<SituacaoRelatorio, number>;
  for (const l of linhas) porSituacao[l.situacao] += 1;
  const enviados = porSituacao.enviado + porSituacao.respondeu + porSituacao.sem_resposta;
  const respondeu = porSituacao.respondeu;
  return { total: linhas.length, porSituacao, enviados, respondeu, taxaRespostaObservada: enviados > 0 ? Math.round((respondeu / enviados) * 100) : null };
}

/** Filtro por situação (null/'todas' = todas) e busca por nome (sem diferenciar acento nem maiúscula). */
export function filtrarRelatorio(linhas: ReadonlyArray<LinhaRelatorio>, situacao: SituacaoRelatorio | 'todas' | null, busca: string): LinhaRelatorio[] {
  const q = normalizarTexto(busca).trim();
  return linhas.filter((l) => (situacao == null || situacao === 'todas' || l.situacao === situacao) && (q === '' || normalizarTexto(l.nome).includes(q)));
}

export function rotuloDaForma(forma: LinhaRelatorio['forma']): string {
  return forma === 'manual' ? 'manual' : forma === 'automatico' ? 'automático' : 'forma não registrada';
}

/** A frase curta da situação, como aparece na tabela e no CSV. */
export function descricaoDaLinha(l: LinhaRelatorio): string {
  const partes: string[] = [ROTULO_SITUACAO[l.situacao]];
  if (l.situacao === 'sem_resposta' && l.observadoEm) partes.push(`olhado em ${formatarDataHoraBr(l.observadoEm)}`);
  if (l.anexos) partes.push(`Anexo enviado ${l.anexos.enviados} de ${l.anexos.total}`);
  return partes.join(' · ');
}

/** Colunas: nome, situação, enviado em, respondeu em, motivo (e telefone, só se a extensão o conhece para alguém). Separador ";", UTF-8 com BOM. */
export function csvDoRelatorio(linhas: ReadonlyArray<LinhaRelatorio>): string {
  const comTelefone = linhas.some((l) => l.telefone);
  const cab = ['nome', 'situação', 'enviado em', 'respondeu em', 'motivo', ...(comTelefone ? ['telefone'] : [])];
  const dados = linhas.map((l) => [
    l.nome,
    descricaoDaLinha(l),
    l.enviadoEm ? `${formatarDataHoraBr(l.enviadoEm)} (${rotuloDaForma(l.forma)})` : '',
    l.respondeuEm ? formatarDataHoraBr(l.respondeuEm) : '',
    l.motivo ?? '',
    ...(comTelefone ? [l.telefone ?? ''] : []),
  ]);
  return gerarCsv(cab, dados);
}
