// Calculadora de frete (0.7.95). Regras PURAS: sem chrome, sem DOM, sem rede, sem relógio. Os números (fatores de prazo, adicionais, embalagens) NÃO moram
// aqui: o admin os digita no CRM (zapFrete.salvar) e a extensão só os lê (zapFrete.obter, ver servico-frete.ts). Este arquivo só sabe a CONTA, igual à do CRM:
//
//   fretePorTonelada = (freteMotorista + adicional do cenário) / fator do prazo
//   fretePorEmbalagem = fretePorTonelada * pesoKg / 1000
//
// Os cenários (carga batida, paletizada, descarga pela salina...) são SEPARADOS: cada linha usa só o adicional dele, nunca a soma de dois. Só frete: aqui não
// existe preço de produto. Arredonda-se só na EXIBIÇÃO (formatarBRL), para 2 casas, meio para cima.

export interface PrazoFrete {
  id: string;
  rotulo: string;
  /** Maior que 0 e no máximo 1: o frete é DIVIDIDO por ele. */
  fator: number;
}

export interface AdicionalFrete {
  id: string;
  rotulo: string;
  valorPorTonelada: number;
}

export interface EmbalagemFrete {
  id: string;
  rotulo: string;
  pesoKg: number;
}

export interface TabelaFrete {
  prazos: PrazoFrete[];
  prazoPadrao: string;
  adicionais: AdicionalFrete[];
  embalagens: EmbalagemFrete[];
  /** ISO, preenchido pelo servidor. */
  atualizadoEm: string | null;
  atualizadoPor: string | null;
}

export interface LinhaFrete {
  id: string;
  rotulo: string;
  porTonelada: number;
  embalagens: Array<{ id: string; rotulo: string; valor: number }>;
}

export interface ResultadoFreteCalculado {
  prazo: PrazoFrete;
  cenarios: LinhaFrete[];
}

/** O prazo escolhido; se o id não existe mais (a tabela mudou), o padrão; se nem esse, o primeiro. */
export function prazoEscolhido(t: TabelaFrete, id: string | null | undefined): PrazoFrete | null {
  return t.prazos.find((p) => p.id === id) ?? t.prazos.find((p) => p.id === t.prazoPadrao) ?? t.prazos[0] ?? null;
}

/** Uma linha por cenário. `null` se o frete do motorista não é um número válido (vazio, negativo, texto) ou a tabela não tem prazo. Sem arredondar. */
export function calcularFrete(t: TabelaFrete, freteMotorista: number, prazoId?: string | null): ResultadoFreteCalculado | null {
  if (!Number.isFinite(freteMotorista) || freteMotorista < 0) return null;
  const prazo = prazoEscolhido(t, prazoId);
  if (!prazo || !(prazo.fator > 0)) return null;
  const cenarios = t.adicionais.map((a) => {
    const porTonelada = (freteMotorista + a.valorPorTonelada) / prazo.fator;
    return { id: a.id, rotulo: a.rotulo, porTonelada, embalagens: t.embalagens.map((e) => ({ id: e.id, rotulo: e.rotulo, valor: (porTonelada * e.pesoKg) / 1000 })) };
  });
  return { prazo, cenarios };
}

/**
 * 0.7.97: o texto da cotação para o CLIENTE, colado na conversa (quem envia é o atendente). Só frete: nunca leva o frete do motorista, o adicional nem
 * preço de produto. Cada cenário vai em um bloco separado (nunca somados). `cenarioId`/`embalagemId` vazios = todos.
 */
export function textoDaCotacao(r: ResultadoFreteCalculado, cenarioId = '', embalagemId = ''): string {
  const blocos = r.cenarios
    .filter((c) => !cenarioId || c.id === cenarioId)
    .map((c) =>
      [
        c.rotulo,
        `Frete por tonelada: ${formatarBRL(c.porTonelada)}`,
        ...c.embalagens.filter((e) => !embalagemId || e.id === embalagemId).map((e) => `Frete por ${e.rotulo}: ${formatarBRL(e.valor)}`),
      ].join('\n'),
    );
  return [`Cotação de frete (prazo: ${r.prazo.rotulo})`, ...blocos].join('\n\n');
}

/** Centavos inteiros, meio para cima (o pequeno acréscimo evita 1,005 virar 1,00 por causa do ponto flutuante). */
export const emCentavos = (v: number): number => Math.round(v * 100 + 1e-7);

/** "R$ 1.234,56": sempre 2 casas, ponto nos milhares, vírgula nos centavos (sem depender do ICU do navegador). `semSimbolo` tira o "R$ " (células de tabela). */
export function formatarBRL(v: number, semSimbolo = false): string {
  if (!Number.isFinite(v)) return '-';
  const c = emCentavos(Math.abs(v));
  const inteiro = String(Math.floor(c / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const cent = String(c % 100).padStart(2, '0');
  return `${v < 0 && c > 0 ? '-' : ''}${semSimbolo ? '' : 'R$ '}${inteiro},${cent}`;
}

/**
 * O que o atendente digitou ("400", "400,5", "1.234,56", "R$ 400,00", "400.5") → número, ou null se não é número válido (vazio, texto, negativo).
 * Com vírgula, a vírgula é o decimal e o ponto é milhar. Só com ponto: até 2 dígitos depois dele é decimal ("400.5"); 3 dígitos é milhar ("1.234").
 */
export function lerValorBR(texto: string): number | null {
  let s = texto.replace(/R\$/gi, '').replace(/\s/g, '');
  if (!s || !/^[0-9.,]+$/.test(s)) return null;
  if (s.includes(',')) {
    if ((s.match(/,/g) ?? []).length > 1) return null;
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (s.includes('.')) {
    const partes = s.split('.');
    const ultima = partes[partes.length - 1];
    s = partes.length > 2 || ultima.length === 3 ? partes.join('') : s;
  }
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

// ── Leitura defensiva da resposta do CRM ────────────────────────────────────────────────────────────

const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {});
const texto = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim().slice(0, max) : null);
const numero = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const iso = (v: unknown): string | null => {
  const ms = v instanceof Date ? v.getTime() : typeof v === 'string' || typeof v === 'number' ? new Date(v).getTime() : NaN;
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
};

/**
 * A tabela como o servidor mandou (a data pode vir como Date). `undefined` = fora do contrato (não é tabela). Item mal formado é descartado; sem nenhum
 * prazo, cenário ou embalagem válido a tabela não serve para calcular e também vira `undefined`. `null` (admin não cadastrou) NÃO passa por aqui.
 */
export function tabelaFreteDoServidor(bruto: unknown): TabelaFrete | undefined {
  const o = obj(bruto);
  if (!Array.isArray(o.prazos) || !Array.isArray(o.adicionais) || !Array.isArray(o.embalagens)) return undefined;
  const prazos: PrazoFrete[] = [];
  for (const x of o.prazos.slice(0, 10)) {
    const p = obj(x);
    const id = texto(p.id, 20);
    const rotulo = texto(p.rotulo, 40);
    const fator = numero(p.fator);
    if (id && rotulo && fator != null && fator > 0 && fator <= 1) prazos.push({ id, rotulo, fator });
  }
  const adicionais: AdicionalFrete[] = [];
  for (const x of o.adicionais.slice(0, 6)) {
    const a = obj(x);
    const id = texto(a.id, 20);
    const rotulo = texto(a.rotulo, 40);
    const valor = numero(a.valorPorTonelada);
    if (id && rotulo && valor != null && valor >= 0) adicionais.push({ id, rotulo, valorPorTonelada: valor });
  }
  const embalagens: EmbalagemFrete[] = [];
  for (const x of o.embalagens.slice(0, 10)) {
    const e = obj(x);
    const id = texto(e.id, 20);
    const rotulo = texto(e.rotulo, 40);
    const peso = numero(e.pesoKg);
    if (id && rotulo && peso != null && peso > 0 && peso <= 5000) embalagens.push({ id, rotulo, pesoKg: peso });
  }
  if (prazos.length === 0 || adicionais.length === 0 || embalagens.length === 0) return undefined;
  const padrao = texto(o.prazoPadrao, 20);
  return { prazos, prazoPadrao: prazos.some((p) => p.id === padrao) ? (padrao as string) : prazos[0].id, adicionais, embalagens, atualizadoEm: iso(o.atualizadoEm), atualizadoPor: texto(o.atualizadoPor, 80) };
}
