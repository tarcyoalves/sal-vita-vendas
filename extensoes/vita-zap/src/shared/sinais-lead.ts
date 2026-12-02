// "Esta pessoa tem lead no CRM?" sem abrir conversa e sem chamar o CRM (0.7.76).
//
// Usa SÓ o que a extensão já guardou: os leads vistos (vz.crm.leads), os lembretes e os agendamentos já sincronizados, a lista "Acompanhar",
// o vínculo gravado e a consulta única da triagem. O casamento é por TELEFONE (ou vínculo gravado por telefone/id do contato): casar por
// NOME não vale, porque nomes parecidos são pessoas diferentes. Sem login, nada vale (o cache pode ser de outro usuário).

import { chavesDoVinculo, CHAVES_CRM, type LeadCrm, type LembreteCrm } from './crm-remoto';
import type { ArmazemChaves } from './leads';
import { chaveDoTelefone, normalizarTelefone } from './telefone';
import type { SnapshotCrm } from './triagem';

export interface FontesLead {
  /** Telefones de leads/tarefas do CRM conhecidos pela extensão (qualquer formato). */
  telefones: ReadonlyArray<string | null | undefined>;
  /** Vínculos gravados pela extensão: chave (id:/tel:/nome:) → id da task. */
  vinculos: Readonly<Record<string, number>>;
}

export const SEM_FONTES_DE_LEAD: FontesLead = { telefones: [], vinculos: {} };

/**
 * Chaves dos contatos que têm lead no CRM por telefone ou por vínculo (telefone/id do contato). Contato sem telefone conhecido só entra por
 * vínculo gravado; "nome:" NUNCA conta.
 */
export function chavesComLeadNoCrm(
  contatos: ReadonlyArray<{ chave: string; nome: string }>,
  telefonePorChave: ReadonlyMap<string, string>,
  contatoIdPorChave: ReadonlyMap<string, string> | undefined,
  fontes: FontesLead,
): Set<string> {
  const doCrm = new Set<string>();
  for (const t of fontes.telefones) {
    const tel = normalizarTelefone(t);
    if (tel) doCrm.add(chaveDoTelefone(tel));
  }
  const vinculados = new Set(Object.keys(fontes.vinculos).filter((k) => !k.startsWith('nome:')));
  const saida = new Set<string>();
  for (const c of contatos) {
    const tel = telefonePorChave.get(c.chave);
    const id = contatoIdPorChave?.get(c.chave);
    const chavesVinculo = chavesDoVinculo({ nome: '', ...(tel ? { telefone: tel } : {}), ...(id ? { contatoId: id } : {}) }).filter((k) => !k.startsWith('nome:'));
    if ((tel && doCrm.has(chaveDoTelefone(tel))) || chavesVinculo.some((k) => vinculados.has(k))) saida.add(c.chave);
  }
  return saida;
}

/** Lê as fontes do armazenamento local da extensão (nenhuma chamada ao CRM). `snapshotTriagem` = a consulta única da triagem, se houver. */
export async function lerFontesDeLead(repo: Pick<ArmazemChaves, 'lerChave'>, snapshotTriagem?: Pick<SnapshotCrm, 'itens'> | null): Promise<FontesLead> {
  const conta = await repo.lerChave<{ usuario?: unknown }>(CHAVES_CRM.conta);
  if (!conta?.usuario) return SEM_FONTES_DE_LEAD;
  const [leads, lembretes, acompanhando, agendamentos, vinculos] = await Promise.all([
    repo.lerChave<Record<string, { lead?: Pick<LeadCrm, 'telefone'> }>>(CHAVES_CRM.leads),
    repo.lerChave<{ itens?: Array<Pick<LembreteCrm, 'telefone'>> }>(CHAVES_CRM.lembretes),
    repo.lerChave<{ leads?: Array<Pick<LeadCrm, 'telefone'>> }>(CHAVES_CRM.acompanhando),
    repo.lerChave<{ itens?: Array<{ telefone?: string | null }> }>(CHAVES_CRM.agendamentos),
    repo.lerChave<Record<string, number>>(CHAVES_CRM.vinculos),
  ]);
  const telefones: Array<string | null | undefined> = [
    ...Object.values(leads ?? {}).map((e) => e?.lead?.telefone),
    ...(lembretes?.itens ?? []).map((i) => i?.telefone),
    ...(acompanhando?.leads ?? []).map((l) => l?.telefone),
    ...(agendamentos?.itens ?? []).map((i) => i?.telefone),
    ...(snapshotTriagem?.itens ?? []).map((i) => i.telefone),
  ];
  return { telefones, vinculos: vinculos ?? {} };
}
