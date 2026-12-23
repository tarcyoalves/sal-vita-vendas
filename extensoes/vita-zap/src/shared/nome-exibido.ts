// Nome do contato para LER rápido (0.8.0). Na agenda o nome carrega tudo ("CLIENTE Fulano - CNPJ - telefone - e-mail - CIDADE - UF"): a tela
// destaca quem é e onde fica. Só exibição: a identidade do contato continua sendo o nome inteiro (que vai no title). Regras puras.

export interface PartesDoNome {
  /** "CLIENTE " (com o espaço), ou "" quando o nome não começa assim. */
  prefixo: string;
  principal: string;
  /** O que vem depois do nome, com o separador (" - Natal RN"). */
  resto: string;
}

/** Divide sem perder nada: prefixo + principal + resto é sempre o nome original. */
export function partesDoNome(nome: string): PartesDoNome {
  const prefixo = /^\s*clientes?[\s:.\-–]+(?=\S)/i.exec(nome)?.[0] ?? '';
  const corpo = nome.slice(prefixo.length);
  const corte = corpo.search(/\s+[-–|]\s+/);
  return corte > 0 ? { prefixo, principal: corpo.slice(0, corte), resto: corpo.slice(corte) } : { prefixo, principal: corpo, resto: '' };
}

const UF = /^(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)$/i;
/** Documento, telefone ou e-mail: não ajuda a reconhecer o cliente num relance. */
const RUIDO = /@|^[\d\s()./+-]+$/;

/** "Mossoró - RN": o que sobra do nome sem documento, telefone e e-mail ("" se não sobra nada). */
export function localDoNome(nome: string): string {
  const pedacos = partesDoNome(nome).resto.split(/\s+[-–|]\s+/).map((p) => p.trim()).filter((p) => p !== '' && !RUIDO.test(p));
  const uf = pedacos.findIndex((p) => UF.test(p));
  return (uf > 0 ? pedacos.slice(uf - 1, uf + 1) : pedacos.slice(0, 2)).join(' - ');
}

/** "Cliente Dois, MOSSORÓ - RN": nome curto para avisos. */
export function nomeCurto(nome: string): string {
  const local = localDoNome(nome);
  const { principal } = partesDoNome(nome);
  return local ? `${principal}, ${local}` : principal;
}
