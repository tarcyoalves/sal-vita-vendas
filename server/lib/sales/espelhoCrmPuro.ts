// Regras puras da cópia diária do CRM no banco da Loja (sem banco; testadas em
// tests/sales-espelho-crm.test.ts). O I/O fica em espelhoCrm.ts.
//
// Por que existe: o Sales AI precisa respeitar quem pediu para sair do CRM e não mandar e-mail a quem
// acabou de receber campanha do CRM (mesma empresa, LGPD). Consultar o banco do CRM a cada envio o
// mantinha acordado a janela inteira (plano gratuito do Neon, conta de outra pessoa). Agora o ciclo do
// começo da janela copia isso uma vez por dia para o banco da Loja, e o envio só lê a cópia.

/** Chave em sales_settings com a geração vigente. */
export const ESPELHO_CHAVE = 'crm_espelho';

/** Cópia mais velha que isso = consulta "indisponível" = envio bloqueado (fail closed). */
export const ESPELHO_VALIDADE_MS = 24 * 3_600_000;

/** O ciclo só renova a cópia (acordando o banco do CRM) se ela tiver mais que isso. Menor que a
 * validade, para a primeira rodada de cada dia já renovar antes de a cópia vencer. */
export const ESPELHO_RENOVAR_APOS_MS = 20 * 3_600_000;

/** Tolerância para relógio adiantado entre instâncias. Data no futuro além disso = cópia inválida. */
const FOLGA_RELOGIO_MS = 5 * 60_000;

/**
 * Janela de histórico de campanhas copiada. O maior `intervaloMinHoras` aceito é 30 dias
 * (shared/sales.ts) e a cópia pode ter até 24 h: 31 dias cobre qualquer envio que ainda bloqueie.
 */
export const ESPELHO_HISTORICO_DIAS = 31;

export interface MetaEspelho {
  geracao: number;
  em: Date;
  suprimidos: number;
  envios: number;
}

/** Lê o JSON gravado em sales_settings. Qualquer coisa fora do formato = null (sem cópia válida). */
export function lerMetaEspelho(raw: unknown): MetaEspelho | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const v = raw as Record<string, unknown>;
  const geracao = v.geracao;
  if (typeof geracao !== 'number' || !Number.isSafeInteger(geracao) || geracao <= 0) return null;
  if (typeof v.em !== 'string') return null;
  const em = new Date(v.em);
  if (Number.isNaN(em.getTime())) return null;
  const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : 0);
  return { geracao, em, suprimidos: n(v.suprimidos), envios: n(v.envios) };
}

/** A cópia pode ser usada para decidir um envio agora? */
export function espelhoValido(meta: MetaEspelho | null, agora: Date): boolean {
  if (!meta) return false;
  const idade = agora.getTime() - meta.em.getTime();
  return idade <= ESPELHO_VALIDADE_MS && idade >= -FOLGA_RELOGIO_MS;
}

/** O ciclo deve renovar a cópia agora? (sem cópia, cópia velha ou data estranha = sim) */
export function precisaRenovarEspelho(meta: MetaEspelho | null, agora: Date): boolean {
  if (!meta) return true;
  const idade = agora.getTime() - meta.em.getTime();
  return idade >= ESPELHO_RENOVAR_APOS_MS || idade < -FOLGA_RELOGIO_MS;
}

/** Idade legível da cópia, para avisos (ex.: "3 h", "26 h", "sem cópia"). */
export function idadeEspelho(meta: MetaEspelho | null, agora: Date): string {
  if (!meta) return 'sem cópia';
  const h = Math.floor((agora.getTime() - meta.em.getTime()) / 3_600_000);
  return `${Math.max(0, h)} h`;
}

export interface LinhaEspelho {
  email: string;
  suprimido: boolean;
  /** Epoch ms do último e-mail de campanha do CRM, ou null. */
  ultimoEnvioMs: number | null;
}

const normal = (e: string) => e.trim().toLowerCase();

/** Junta descadastros e últimos envios num registro por e-mail (minúsculo, sem repetição). */
export function mesclarEspelho(
  suprimidos: readonly string[],
  envios: readonly { email: string; ms: number | null }[],
): LinhaEspelho[] {
  const porEmail = new Map<string, LinhaEspelho>();
  const pegar = (email: string) => {
    let l = porEmail.get(email);
    if (!l) { l = { email, suprimido: false, ultimoEnvioMs: null }; porEmail.set(email, l); }
    return l;
  };
  for (const e of suprimidos) {
    const k = normal(e);
    if (k) pegar(k).suprimido = true;
  }
  for (const { email, ms } of envios) {
    const k = normal(email);
    if (!k || ms === null || !Number.isFinite(ms) || ms <= 0) continue;
    const l = pegar(k);
    l.ultimoEnvioMs = Math.max(l.ultimoEnvioMs ?? 0, ms);
  }
  return [...porEmail.values()].sort((a, b) => (a.email < b.email ? -1 : a.email > b.email ? 1 : 0));
}

/** Geração nova, sempre crescente no tempo (ms × 1000 + sufixo aleatório; cabe em BIGINT e em Number). */
export function novaGeracao(agora: Date, aleatorio: number = Math.random()): number {
  return agora.getTime() * 1000 + Math.floor(aleatorio * 1000);
}
