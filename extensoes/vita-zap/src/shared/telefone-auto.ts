// Telefone lido sozinho do WhatsApp (0.7.80). Regras PURAS (sem DOM, sem chrome): quando se pode abrir "Dados do contato" para ler o número (no máximo uma vez
// por contato a cada 7 dias), e quando um telefone lido sozinho NÃO vincula o lead sem perguntar. O mapa vive numa chave do CRM (`vz.crm.telefoneLido`).

import type { Contato } from './crm-tipos';

/** Leitura que DEU CERTO vale 7 dias. */
export const JANELA_DADOS_MS = 7 * 86_400_000;
/** 0.7.83: leitura que FALHOU (painel não abriu, número não encontrado, grupo) não bloqueia por 7 dias: tenta de novo depois de 1 dia. */
export const JANELA_FALHA_MS = 86_400_000;

/** Por que a leitura do painel "Dados do contato" deu certo ou não. */
export type MotivoLeitura = 'ok' | 'sem-conversa' | 'grupo' | 'painel-nao-abriu' | 'sem-numero';

export interface LeituraDados {
  telefone: string | null;
  motivo: MotivoLeitura;
}

export const TEXTO_MOTIVO_LEITURA: Record<MotivoLeitura, string> = {
  ok: 'O painel "Dados do contato" abriu e o número foi lido.',
  'sem-conversa': 'Não havia uma conversa individual aberta para ler.',
  grupo: 'É uma conversa de grupo: o painel lista participantes, então nenhum número foi lido.',
  'painel-nao-abriu': 'O painel "Dados do contato" não abriu (o WhatsApp pode ter mudado a tela).',
  'sem-numero': 'O painel abriu, mas não encontrei nenhum número nele.',
};

const MOTIVOS: ReadonlySet<string> = new Set(Object.keys(TEXTO_MOTIVO_LEITURA));
const MAX_REGISTROS = 3000;

export interface RegistroTelefone {
  /** Quando os Dados do contato foram abertos para ler o número (epoch ms). */
  em?: number;
  /** 0.7.83: a leitura DEU CERTO (vale 7 dias). Registro sem esta marca (inclusive os gravados pela 0.7.80 a 0.7.82, que anotavam antes de tentar) vale só 1 dia. */
  ok?: true;
  /** 0.7.83: a última leitura NÃO achou o número. */
  falhou?: true;
  /** 0.7.83: por que falhou (só o código, nunca dado de cliente). */
  motivo?: MotivoLeitura;
  /** O usuário respondeu "Não" à pergunta "Lead encontrado. Vincular?": não pergunta de novo. */
  naoVincular?: true;
}

export type MapaTelefoneLido = Record<string, RegistroTelefone>;

export function normalizarMapaTelefone(bruto: unknown): MapaTelefoneLido {
  const o = typeof bruto === 'object' && bruto !== null && !Array.isArray(bruto) ? (bruto as Record<string, unknown>) : {};
  const saida: MapaTelefoneLido = {};
  for (const [k, v] of Object.entries(o)) {
    const r = typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : null;
    if (!r || k.length > 300) continue;
    const em = typeof r.em === 'number' && Number.isFinite(r.em) ? r.em : undefined;
    const naoVincular = r.naoVincular === true;
    if (em == null && !naoVincular) continue;
    const falhou = r.falhou === true;
    const ok = r.ok === true && !falhou;
    const motivo = typeof r.motivo === 'string' && MOTIVOS.has(r.motivo) ? (r.motivo as MotivoLeitura) : undefined;
    saida[k] = { ...(em != null ? { em } : {}), ...(ok ? { ok: true as const } : {}), ...(falhou ? { falhou: true as const } : {}), ...(falhou && motivo ? { motivo } : {}), ...(naoVincular ? { naoVincular: true as const } : {}) };
  }
  return saida;
}

/** Pode abrir "Dados do contato" deste contato agora? Não, se já leu com sucesso há menos de 7 dias (ou tentou e falhou há menos de 1 dia) (relógio voltando também conta como "recente"). */
export function podeAbrirDados(mapa: MapaTelefoneLido, chave: string, agora: number): boolean {
  const r = mapa[chave];
  const em = r?.em;
  return em == null || agora - em >= (r?.ok ? JANELA_DADOS_MS : JANELA_FALHA_MS);
}

function aparar(m: MapaTelefoneLido, agora: number): MapaTelefoneLido {
  const entradas = Object.entries(m).filter(([, r]) => r.naoVincular || (r.em != null && agora - r.em < (r.ok ? JANELA_DADOS_MS : JANELA_FALHA_MS)));
  return Object.fromEntries(entradas.sort(([, a], [, b]) => (b.em ?? 0) - (a.em ?? 0)).slice(0, MAX_REGISTROS));
}

/** Antes de abrir os Dados: anota a tentativa como FALHA (se algo travar no meio, só espera 1 dia). `marcarSucesso` a corrige se o número for lido. */
export function marcarLeitura(m: MapaTelefoneLido, chave: string, agora: number): MapaTelefoneLido {
  return aparar({ ...m, [chave]: { em: agora, ...(m[chave]?.naoVincular ? { naoVincular: true as const } : {}) } }, agora);
}

/** O número foi lido: vale 7 dias. */
export function marcarSucesso(m: MapaTelefoneLido, chave: string, agora: number): MapaTelefoneLido {
  const { falhou: _f, motivo: _m, ok: _o, ...resto } = m[chave] ?? {};
  return aparar({ ...m, [chave]: { ...resto, em: agora, ok: true } }, agora);
}

/** O número NÃO foi lido: registra o motivo e libera nova tentativa em 1 dia. */
export function marcarFalha(m: MapaTelefoneLido, chave: string, agora: number, motivo: MotivoLeitura): MapaTelefoneLido {
  return aparar({ ...m, [chave]: { ...(m[chave]?.naoVincular ? { naoVincular: true as const } : {}), em: agora, falhou: true, motivo } }, agora);
}

export function marcarNaoVincular(m: MapaTelefoneLido, chave: string, agora: number): MapaTelefoneLido {
  return aparar({ ...m, [chave]: { ...m[chave], naoVincular: true } }, agora);
}

/**
 * Um telefone lido SOZINHO nunca vincula o lead sem perguntar. Continua vinculando sozinho só quem já tinha o telefone de antes da 0.7.80 (telefone sem origem
 * registrada) ou digitado pelo próprio usuário ("Vincular telefone"). Contato que ainda não existe, ou com telefone de origem 'automatico': só sugere.
 */
export function vinculaSemPerguntar(contato: Pick<Contato, 'telefone' | 'telefoneOrigem'> | undefined): boolean {
  if (!contato?.telefone) return false;
  return contato.telefoneOrigem !== 'automatico' && contato.telefoneOrigem !== 'lead';
}

// ── 0.7.90: quando a leitura automática pode acontecer, e por que não aconteceu ─────────────────────────────────────────────────────────────

/** Trava do painel sem renovação há mais que isto não segura mais a leitura do número (painel fechado no meio). O painel renova a cada minuto enquanto segura o WhatsApp. */
export const VALIDADE_TRAVA_PAINEL_MS = 10 * 60_000;
/** Depois que uma operação longa do content script termina, a leitura espera mais isto (as campanhas têm pausas entre uma conversa e outra). */
export const DEPOIS_DA_OPERACAO_MS = 3 * 60_000;
/** No intervalo entre contatos da campanha, a leitura só começa se ainda faltarem pelo menos isto para o `livreAte` (a leitura leva alguns segundos). */
export const FOLGA_NO_INTERVALO_MS = 12_000;
/** Margem que o Executor deixa antes do próximo contato ao publicar o `livreAte`. */
export const MARGEM_DO_PROXIMO_MS = 15_000;

/** O que o painel grava em `travaPainel`: quem segura o WhatsApp, quando renovou e (só no intervalo da campanha) até quando o WhatsApp está livre. */
export interface TravaPainelLida {
  dono: string;
  em: number;
  livreAte?: number;
}

export function lerTravaPainel(bruto: unknown): TravaPainelLida | null {
  const t = typeof bruto === 'object' && bruto !== null ? (bruto as Record<string, unknown>) : null;
  if (!t || typeof t.dono !== 'string' || typeof t.em !== 'number' || !Number.isFinite(t.em)) return null;
  return { dono: t.dono, em: t.em, ...(typeof t.livreAte === 'number' && Number.isFinite(t.livreAte) ? { livreAte: t.livreAte } : {}) };
}

export type MotivoEspera = 'ja-tentei' | 'ja-li' | 'digitando' | 'operacao' | 'operacao-recente' | 'campanha' | 'painel';

export const TEXTO_MOTIVO_ESPERA: Record<MotivoEspera, string> = {
  'ja-tentei': 'Leitura automática do número: já tentei hoje, tento de novo amanhã. Use o botão ao lado para ler agora.',
  'ja-li': 'Leitura automática do número: já li o número deste contato nos últimos 7 dias.',
  digitando: 'Leitura automática do número: você está digitando, leio quando parar.',
  operacao: 'Leitura automática do número: varredura ou leitura de conversas em andamento.',
  'operacao-recente': 'Leitura automática do número: uma operação do Vita Zap acabou de terminar, espero alguns minutos.',
  campanha: 'Leitura automática do número: esperando o intervalo da campanha.',
  painel: 'Leitura automática do número: o painel do Vita Zap está usando o WhatsApp, espero ele terminar.',
};

const DONOS_DE_CAMPANHA: ReadonlySet<string> = new Set(['campanha', 'followup', 'reativacao']);

export interface EntradaDecisaoLeitura {
  agora: number;
  /** O atendente está digitando (texto na caixa ou tecla recente). */
  digitando: boolean;
  /** `podeAbrirDados(mapa, chave, agora)`. */
  podeAbrir: boolean;
  /** A última leitura deste contato deu certo (vale 7 dias); senão a janela é de 1 dia. */
  ultimaFoiSucesso: boolean;
  /** O content script está atendendo uma operação longa AGORA. */
  emAndamento: boolean;
  /** Quando a última operação longa terminou (0 = nunca). */
  terminouEm: number;
  /** Trava do painel (já lida do armazenamento) ou null. */
  trava: TravaPainelLida | null;
}

export type DecisaoLeitura = { ler: true } | { ler: false; motivo: MotivoEspera };

/**
 * Pode abrir "Dados do contato" agora? Função pura. Ordem: já leu/tentou, digitando, operação em andamento, trava do painel (só vale se renovada há menos de 10 min;
 * no intervalo da campanha, com `livreAte` e 12 s de folga, libera mesmo assim) e, por fim, a janela de 3 min depois da última operação, que NÃO vale quando o
 * painel diz que a campanha está no intervalo.
 */
export function decidirLeituraAutomatica(e: EntradaDecisaoLeitura): DecisaoLeitura {
  if (!e.podeAbrir) return { ler: false, motivo: e.ultimaFoiSucesso ? 'ja-li' : 'ja-tentei' };
  if (e.digitando) return { ler: false, motivo: 'digitando' };
  if (e.emAndamento) return { ler: false, motivo: 'operacao' };
  const t = e.trava && e.agora - e.trava.em < VALIDADE_TRAVA_PAINEL_MS ? e.trava : null;
  const intervaloLivre = t?.livreAte != null && t.livreAte - e.agora >= FOLGA_NO_INTERVALO_MS;
  if (t && !intervaloLivre) return { ler: false, motivo: DONOS_DE_CAMPANHA.has(t.dono) ? 'campanha' : 'painel' };
  if (!intervaloLivre && e.terminouEm > 0 && e.agora >= e.terminouEm && e.agora - e.terminouEm < DEPOIS_DA_OPERACAO_MS) return { ler: false, motivo: 'operacao-recente' };
  return { ler: true };
}
