// Perfis do importador da Receita (`scripts/radar/import-receita.ts --perfil`).
// Lógica pura — o script só cuida de I/O. Perfis:
//   cargas  (padrão) — comportamento original, CNAEs de RADAR_ALL_CNAES. Grava no banco do CRM.
//   premium — CNAEs de PREMIUM_ALL_CNAES + regra de nome (shared/radarPremium.ts). Grava SÓ no
//             banco da Loja (ORDERS_DATABASE_URL).
// Não existe mais `ambos` (28/11/2026): cada perfil vai para um banco diferente, e uma rodada
// que gravasse os dois misturaria os produtos.
import { RADAR_ALL_CNAES } from '../../../shared/radar';
import {
  PREMIUM_DEFAULT_SEGMENT_KEYS,
  PREMIUM_SEGMENTS,
  PREMIUM_SEGMENT_KEYS,
  premiumCnaesAlvo,
  premiumSegmentsFor,
  type PremiumSegmentKey,
} from '../../../shared/radarPremium';
import type { RadarEstablishmentRow } from './receitaParse';

export const RADAR_PERFIS = ['cargas', 'premium'] as const;
export type RadarPerfil = (typeof RADAR_PERFIS)[number];

export function parsePerfil(raw: string | undefined): RadarPerfil {
  if (raw === undefined) return 'cargas';
  if ((RADAR_PERFIS as readonly string[]).includes(raw)) return raw as RadarPerfil;
  if (raw === 'ambos') {
    throw new Error('--perfil ambos não existe mais: cargas grava no banco do CRM e premium no banco da Loja. Rode um de cada vez.');
  }
  throw new Error(`--perfil inválido: "${raw}". Use cargas ou premium.`);
}

/** `--segmentos-premium a,b,c`: restringe o perfil Premium a esses segmentos. Sem a flag vale
 * PREMIUM_DEFAULT_SEGMENT_KEYS (tudo, menos os de volume alto: minimercado, açougue, peixaria,
 * hortifruti — que são opt-in). Chave desconhecida ou lista vazia falha, para um erro de
 * digitação não virar importação silenciosamente menor (ou maior) do que se queria. */
export function parseSegmentosPremium(raw: string | undefined): PremiumSegmentKey[] {
  if (raw === undefined) return [...PREMIUM_DEFAULT_SEGMENT_KEYS];
  const pedidas = raw.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (pedidas.length === 0) {
    throw new Error(`--segmentos-premium vazio. Use chaves separadas por vírgula: ${PREMIUM_SEGMENT_KEYS.join(', ')}.`);
  }
  const invalidas = pedidas.filter((k) => !(PREMIUM_SEGMENT_KEYS as readonly string[]).includes(k));
  if (invalidas.length > 0) {
    throw new Error(`--segmentos-premium com segmento desconhecido: ${invalidas.join(', ')}. Válidos: ${PREMIUM_SEGMENT_KEYS.join(', ')}.`);
  }
  // Ordem do catálogo, sem repetir: a mesma seleção sempre gera o mesmo resultado.
  return PREMIUM_SEGMENT_KEYS.filter((k) => pedidas.includes(k));
}

/** CNAEs dos segmentos Premium dados, sem repetir. */
export function premiumCnaesDosSegmentos(segmentos: readonly PremiumSegmentKey[]): string[] {
  return [...new Set(PREMIUM_SEGMENTS.filter((s) => segmentos.includes(s.key)).flatMap((s) => [...s.cnaes] as string[]))];
}

/** CNAEs que a limpeza pode apagar: os dos segmentos escolhidos MENOS os que também sustentam
 * algum segmento não escolhido (ex.: 4712100 é de `mercado_natural` e de `minimercado`). Assim
 * rodar o padrão por cima de uma importação com opt-ins não apaga o que ele não regravou. */
export function premiumCnaesProprios(segmentos: readonly PremiumSegmentKey[]): string[] {
  const dosOutros = new Set(premiumCnaesDosSegmentos(PREMIUM_SEGMENT_KEYS.filter((k) => !segmentos.includes(k))));
  return premiumCnaesDosSegmentos(segmentos).filter((c) => !dosOutros.has(c));
}

/** Versão da regra do perfil Premium, no rótulo do arquivo filtrado. Suba quando a regra mudar: um
 * arquivo `--save-filtered` feito com a regra antiga passa a ser recusado (ele não é refiltrado).
 * v2 (28/11/2026): só a atividade principal por padrão; farmácias fora.
 * v3 (29/11/2026): cada linha leva a contagem do e-mail na base inteira da Receita das UFs. */
export const PREMIUM_REGRA_VERSAO = 3;

/** Rótulo do perfil + regra + seleção, gravado no cabeçalho do arquivo `--save-filtered`: regra,
 * seleção ou `--incluir-secundario` diferentes geram outro rótulo, e o arquivo não serve para os outros. */
export function perfilTag(
  perfil: RadarPerfil,
  segmentos: readonly PremiumSegmentKey[] = PREMIUM_DEFAULT_SEGMENT_KEYS,
  incluirSecundario = false,
): string {
  if (perfil === 'cargas') return perfil;
  const padrao = PREMIUM_DEFAULT_SEGMENT_KEYS.length === segmentos.length && PREMIUM_DEFAULT_SEGMENT_KEYS.every((k) => segmentos.includes(k));
  const base = `${perfil}@${PREMIUM_REGRA_VERSAO}${incluirSecundario ? '+secundario' : ''}`;
  return padrao ? base : `${base}[${segmentos.join(',')}]`;
}

/** CNAEs que o passo 1 deve procurar (pré-filtro generoso; a regra de nome vem depois). */
export function targetCnaesForPerfil(perfil: RadarPerfil, segmentos: readonly PremiumSegmentKey[] = PREMIUM_DEFAULT_SEGMENT_KEYS): string[] {
  if (perfil === 'cargas') return [...RADAR_ALL_CNAES];
  return premiumCnaesDosSegmentos(segmentos);
}

/** CNAEs-alvo da linha para o perfil, ou [] se ela não serve ao perfil. Premium exige a regra
 * de nome (nome fantasia / razão social, que só está completa depois do passo 2) e a regra de
 * atividade: só a PRINCIPAL por padrão; a secundária só com `incluirSecundario` e nunca em conservas
 * e temperos; farmácia nunca. */
export function cnaesAlvoDoPerfil(
  row: Pick<RadarEstablishmentRow, 'cnaesAlvo' | 'cnaePrincipal' | 'nomeFantasia' | 'razaoSocial'>,
  perfil: RadarPerfil,
  segmentos: readonly PremiumSegmentKey[] = PREMIUM_DEFAULT_SEGMENT_KEYS,
  incluirSecundario = false,
): string[] {
  if (perfil === 'cargas') return row.cnaesAlvo.filter((c) => RADAR_ALL_CNAES.includes(c));
  return premiumCnaesAlvo(row.cnaesAlvo, row.nomeFantasia, row.razaoSocial, segmentos, { cnaePrincipal: row.cnaePrincipal, incluirSecundario });
}

/** Aplica o perfil às linhas já mescladas (passos 1 + 2). `cargas` devolve as linhas intactas. */
export function aplicarPerfil(
  rows: readonly RadarEstablishmentRow[],
  perfil: RadarPerfil,
  segmentos: readonly PremiumSegmentKey[] = PREMIUM_DEFAULT_SEGMENT_KEYS,
  incluirSecundario = false,
): RadarEstablishmentRow[] {
  if (perfil === 'cargas') return [...rows];
  const out: RadarEstablishmentRow[] = [];
  for (const row of rows) {
    const cnaesAlvo = cnaesAlvoDoPerfil(row, perfil, segmentos, incluirSecundario);
    if (cnaesAlvo.length > 0) out.push({ ...row, cnaesAlvo });
  }
  return out;
}

/** Contagem por segmento Premium (para o resumo do dry-run). Recebe linhas JÁ filtradas por
 * `aplicarPerfil`: o `cnaes_alvo` delas só tem CNAEs que qualificaram, então recalcular sem filtro
 * dá os mesmos segmentos. */
export function contarPorSegmentoPremium(
  rows: readonly RadarEstablishmentRow[],
  segmentos: readonly PremiumSegmentKey[] = PREMIUM_DEFAULT_SEGMENT_KEYS,
): Partial<Record<PremiumSegmentKey, number>> {
  const out: Partial<Record<PremiumSegmentKey, number>> = {};
  for (const row of rows) {
    for (const key of premiumSegmentsFor(row.cnaesAlvo, row.nomeFantasia, row.razaoSocial, segmentos)) {
      out[key] = (out[key] ?? 0) + 1;
    }
  }
  return out;
}

/** Igual a `contarPorSegmentoPremium`, mas lista TODOS os segmentos escolhidos (0 inclusive),
 * na ordem do catálogo: no dry-run, segmento que não achou ninguém aparece com 0. */
export function resumoPorSegmentoPremium(
  rows: readonly RadarEstablishmentRow[],
  segmentos: readonly PremiumSegmentKey[] = PREMIUM_DEFAULT_SEGMENT_KEYS,
): Record<string, number> {
  const contagem = contarPorSegmentoPremium(rows, segmentos);
  return Object.fromEntries(PREMIUM_SEGMENT_KEYS.filter((k) => segmentos.includes(k)).map((k) => [k, contagem[k] ?? 0]));
}
