// Fábricas de dados para os testes do CRM (contatos têm id interno, não o nome, como chave).

import { normalizarTexto } from '../../src/shared/nomes';
import type { Contato } from '../../src/shared/crm-tipos';
import type { ChromeFalso } from './chrome-falso';

export function contato(nome: string, extra: Partial<Contato> = {}): Contato {
  return { id: `id-${normalizarTexto(nome).replace(/\W+/g, '-')}`, nome, aliases: [normalizarTexto(nome)], etiquetas: [], notas: [], criadoEm: 1, atualizadoEm: 1, ...extra };
}

export function porId(...contatos: Contato[]): Record<string, Contato> {
  return Object.fromEntries(contatos.map((c) => [c.id, c]));
}

/** Contatos gravados no storage falso. */
export function contatosGravados(chrome: ChromeFalso): Contato[] {
  return Object.values((chrome.dados.get('vz.contatos') as Record<string, Contato> | undefined) ?? {});
}

export function gravadoPorNome(chrome: ChromeFalso, nome: string): Contato | undefined {
  return contatosGravados(chrome).find((c) => c.nome === nome);
}

/**
 * Contato de ANTES da 0.7.80 (telefone guardado sem origem): o lead achado pelo telefone continua sendo vinculado sozinho, como antes. Contato novo ou com
 * telefone lido sozinho só recebe a pergunta "Vincular?" (ver telefone-auto.ts).
 */
export function contatoLegado(nome = 'Ana Souza Cliente', telefone = '5584999990000', extra: Partial<Contato> = {}): Contato {
  return contato(nome, { telefone, ...extra });
}
