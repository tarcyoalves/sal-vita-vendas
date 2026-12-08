// Transportadoras e motoristas pelo NOME do contato (0.7.86). Regra PURA: sem rede, sem chrome, sem banco. Só olha o nome como está no WhatsApp
// (e, se houver, o telefone, para achar a UF pelo DDD). Nenhuma conversa é aberta e nenhuma mensagem é lida.
//
// Como funciona: o nome é cortado em palavras (sem acento, sem diferenciar maiúsculas). Se alguma palavra está na lista de "motorista" ou de
// "transportadora", o contato é de transporte. A última palavra, se for uma UF ("SE", "CE", "SP"...), vira o estado; o que fica entre a palavra de
// tipo e a UF vira a cidade; o resto é o nome limpo. Exemplo: "JULIANO MOTORISTA ARACAJU SE" -> motorista, "Juliano", Aracaju, SE.
//
// Cada palavra da lista vale como PALAVRA INTEIRA ("MOTO" não pega "Motorola"). Terminando com asterisco ("MOTORISTA*") vale também quando a palavra
// continua ("motoristas", "motoristao"). A lista é editável na aba Dados.

import { UFS_BRASIL, ufDoTelefone } from './regiao';

export type TipoTransporte = 'motorista' | 'transportadora';
export const TIPOS_TRANSPORTE: readonly TipoTransporte[] = ['motorista', 'transportadora'];
export const ROTULO_TIPO: Readonly<Record<TipoTransporte, string>> = { motorista: 'Motorista', transportadora: 'Transportadora' };

export const ehTipoTransporte = (v: unknown): v is TipoTransporte => v === 'motorista' || v === 'transportadora';

export interface PalavrasTransporte {
  motorista: string[];
  transportadora: string[];
}

/** Padrão do contrato 0.7.86 (mais os plurais). Tudo palavra inteira. */
export const PALAVRAS_PADRAO: Readonly<PalavrasTransporte> = {
  motorista: ['MOTORISTA', 'MOTORISTAS', 'MOTO', 'CAMINHONEIRO', 'CAMINHONEIROS', 'CARRETEIRO', 'CARRETEIROS', 'CARRETA', 'CARRETAS', 'TRUCK', 'TRUCKS', 'AGREGADO', 'AGREGADOS'],
  transportadora: ['TRANSPORTADORA', 'TRANSPORTADORAS', 'TRANSPORTES', 'TRANSPORTE', 'TRANSP', 'LOGISTICA', 'LOG', 'FRETES', 'FRETE'],
};

export const MAX_PALAVRAS = 60;
export const MAX_TAMANHO_PALAVRA = 30;

/** Sem acento, maiúsculas. */
export const semAcentoMaiusculo = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();

/** "moto, Motorista*; truck" -> ['MOTO', 'MOTORISTA*', 'TRUCK']. Sem repetir, sem vazio, limitado. */
export function palavrasDoTexto(texto: string): string[] {
  const saida: string[] = [];
  for (const bruto of texto.split(/[,;\n]+/)) {
    const asterisco = /\*\s*$/.test(bruto);
    const base = semAcentoMaiusculo(bruto).replace(/[^A-Z0-9]+/g, ' ').trim();
    if (base === '' || base.includes(' ')) continue; // só uma palavra por item
    const palavra = `${base}${asterisco ? '*' : ''}`.slice(0, MAX_TAMANHO_PALAVRA);
    if (!saida.includes(palavra)) saida.push(palavra);
    if (saida.length >= MAX_PALAVRAS) break;
  }
  return saida;
}

export const textoDasPalavras = (lista: readonly string[]): string => lista.join(', ');

/** Lê a lista guardada (ou de um backup antigo/estranho). Lista vazia ou inválida: usa o padrão daquele tipo. */
export function normalizarPalavras(bruto: unknown): PalavrasTransporte {
  const o = (typeof bruto === 'object' && bruto !== null ? bruto : {}) as Record<string, unknown>;
  const ler = (v: unknown, padrao: readonly string[]): string[] => {
    const lista = Array.isArray(v) ? palavrasDoTexto(v.filter((x): x is string => typeof x === 'string').join(',')) : [];
    return lista.length > 0 ? lista : [...padrao];
  };
  return { motorista: ler(o.motorista, PALAVRAS_PADRAO.motorista), transportadora: ler(o.transportadora, PALAVRAS_PADRAO.transportadora) };
}

export const palavrasSaoPadrao = (p: PalavrasTransporte): boolean =>
  JSON.stringify(p.motorista) === JSON.stringify(PALAVRAS_PADRAO.motorista) && JSON.stringify(p.transportadora) === JSON.stringify(PALAVRAS_PADRAO.transportadora);

/** Palavras do nome: só letras e números (acentos ficam). */
function palavrasDoNome(nome: string): string[] {
  return nome.split(/[^\p{L}\p{N}]+/u).filter((p) => p !== '');
}

/** A palavra da lista que bate com a palavra do nome (ex.: "MOTO"), ou null. */
function quemBate(palavra: string, lista: readonly string[]): string | null {
  const p = semAcentoMaiusculo(palavra);
  for (const item of lista) {
    if (item.endsWith('*') ? p.startsWith(item.slice(0, -1)) : p === item) return item;
  }
  return null;
}

const bate = (palavra: string, lista: readonly string[]): boolean => quemBate(palavra, lista) != null;

const PEQUENAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e']);

/** "JULIANO" -> "Juliano"; "joão" -> "João"; palavra com maiúsculas e minúsculas misturadas não muda. */
export function capitalizar(palavras: readonly string[]): string {
  return palavras
    .map((p, i) => {
      const baixa = p.toLowerCase();
      // Só mexe em palavra toda em maiúsculas ou toda em minúsculas; "McDonald" fica como está.
      if (p !== p.toUpperCase() && p !== baixa) return p;
      if (p === p.toUpperCase() && p === baixa) return p; // sem letras (número)
      return i > 0 && PEQUENAS.has(baixa) ? baixa : baixa.charAt(0).toUpperCase() + baixa.slice(1);
    })
    .join(' ');
}

/** Palavras que costumam abrir nome de cidade com mais de uma palavra ("São Luís", "Feira de Santana", "Rio Branco"). */
const ABRE_CIDADE = new Set(['SAO', 'SANTA', 'SANTO', 'NOVA', 'NOVO', 'PORTO', 'BELO', 'RIO', 'CAMPINA', 'FEIRA', 'FOZ', 'VILA', 'PONTA', 'TRES', 'MONTES', 'CAMPO', 'CAMPOS', 'BOA', 'DE', 'DO', 'DA', 'DOS', 'DAS']);

export interface TransporteDetectado {
  tipo: TipoTransporte;
  /** Nome sem as palavras de tipo e de local. Vazio quando o nome é só a palavra de tipo ("Motorista"). */
  nomeLimpo: string;
  cidade?: string;
  /** Sigla da UF (do nome ou, se faltar, do DDD do telefone). */
  uf?: string;
  /** A UF veio do nome (true) ou do DDD do telefone (false). */
  ufDoNome: boolean;
  /** 0.7.91: a palavra da lista (aba Dados) que fez a detecção, como está na lista ("MOTO", "TRANSP"). */
  palavra: string;
}

export interface OpcoesDeteccao {
  palavras?: PalavrasTransporte;
  /** Telefone canônico (55 + DDD + número): a UF sai do DDD quando o nome não traz. */
  telefone?: string | null;
}

/**
 * O nome é de transportadora ou motorista? Null = não é (ou o nome está vazio). Nunca lança.
 * Quando o nome tem palavras dos dois tipos, vale a que aparece primeiro.
 */
export function detectarTransporte(nome: string, opcoes: OpcoesDeteccao = {}): TransporteDetectado | null {
  const palavras = opcoes.palavras ?? PALAVRAS_PADRAO;
  const toks = palavrasDoNome(nome ?? '');
  if (toks.length === 0) return null;
  let idxTipo = -1;
  let tipo: TipoTransporte | null = null;
  let palavraQueBateu = '';
  for (let i = 0; i < toks.length && tipo == null; i += 1) {
    const m = quemBate(toks[i]!, palavras.motorista);
    const t = m == null ? quemBate(toks[i]!, palavras.transportadora) : null;
    if (m != null) tipo = 'motorista';
    else if (t != null) tipo = 'transportadora';
    if (tipo) {
      idxTipo = i;
      palavraQueBateu = (m ?? t)!;
    }
  }
  if (!tipo) return null;

  const ehPalavraDeTipo = (p: string): boolean => bate(p, palavras.motorista) || bate(p, palavras.transportadora);
  const ultimo = toks.length - 1;
  const ufNoNome = ultimo > idxTipo && UFS_BRASIL.has(semAcentoMaiusculo(toks[ultimo]!)) ? semAcentoMaiusculo(toks[ultimo]!) : null;
  const fim = ufNoNome ? ultimo : toks.length;
  const antes = toks.slice(0, idxTipo).filter((p) => !ehPalavraDeTipo(p));
  const depois = toks.slice(idxTipo + 1, fim).filter((p) => !ehPalavraDeTipo(p));

  let nomePartes: string[];
  let cidadePartes: string[] = [];
  if (antes.length > 0) {
    // "Juliano Motorista Aracaju SE": o que vem antes é o nome; o que vem entre o tipo e a UF é a cidade. Sem UF no nome, não se arrisca cidade.
    nomePartes = antes;
    if (ufNoNome) cidadePartes = depois;
    else nomePartes = [...antes, ...depois];
  } else if (tipo === 'transportadora' && ufNoNome && depois.length >= 2) {
    // "Transp Silva Fortaleza CE": o nome da empresa vem depois do tipo; a cidade é a última palavra (com o que a abre, como "São" ou "Feira de"). Só para transportadora: no motorista o que vem depois do tipo é sobrenome.
    let ini = depois.length - 1;
    while (ini > 1 && ABRE_CIDADE.has(semAcentoMaiusculo(depois[ini - 1]!))) ini -= 1;
    nomePartes = depois.slice(0, ini);
    cidadePartes = depois.slice(ini);
  } else {
    nomePartes = depois;
  }

  const uf = ufNoNome ?? ufDoTelefone(opcoes.telefone) ?? undefined;
  return {
    tipo,
    nomeLimpo: capitalizar(nomePartes).slice(0, 120),
    ...(cidadePartes.length > 0 ? { cidade: capitalizar(cidadePartes).slice(0, 80) } : {}),
    ...(uf ? { uf } : {}),
    ufDoNome: ufNoNome != null,
    palavra: palavraQueBateu,
  };
}

export const ehTransporte = (nome: string, opcoes?: OpcoesDeteccao): boolean => detectarTransporte(nome, opcoes) != null;
