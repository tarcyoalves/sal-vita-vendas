// Telefone lido sozinho do WhatsApp (0.7.80). Regras PURAS (sem DOM, sem chrome): quando se pode abrir "Dados do contato" para ler o número (no máximo uma vez
// por contato a cada 7 dias), e quando um telefone lido sozinho NÃO vincula o lead sem perguntar. O mapa vive numa chave do CRM (`vz.crm.telefoneLido`).

import type { Contato } from './crm-tipos';

export const JANELA_DADOS_MS = 7 * 86_400_000;
const MAX_REGISTROS = 3000;

export interface RegistroTelefone {
  /** Quando os Dados do contato foram abertos para ler o número (epoch ms). */
  em?: number;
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
    saida[k] = { ...(em != null ? { em } : {}), ...(naoVincular ? { naoVincular: true as const } : {}) };
  }
  return saida;
}

/** Pode abrir "Dados do contato" deste contato agora? Não, se já abriu há menos de 7 dias (relógio voltando também conta como "recente"). */
export function podeAbrirDados(mapa: MapaTelefoneLido, chave: string, agora: number): boolean {
  const em = mapa[chave]?.em;
  return em == null || agora - em >= JANELA_DADOS_MS || agora < em - 60_000 ? true : false;
}

function aparar(m: MapaTelefoneLido, agora: number): MapaTelefoneLido {
  const entradas = Object.entries(m).filter(([, r]) => r.naoVincular || (r.em != null && agora - r.em < JANELA_DADOS_MS));
  return Object.fromEntries(entradas.sort(([, a], [, b]) => (b.em ?? 0) - (a.em ?? 0)).slice(0, MAX_REGISTROS));
}

export function marcarLeitura(m: MapaTelefoneLido, chave: string, agora: number): MapaTelefoneLido {
  return aparar({ ...m, [chave]: { ...m[chave], em: agora } }, agora);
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
  return contato.telefoneOrigem !== 'automatico';
}
