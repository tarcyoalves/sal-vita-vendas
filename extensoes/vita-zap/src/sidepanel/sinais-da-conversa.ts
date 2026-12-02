// Monta o contexto de "já falei com este contato?" para quem não é a Prévia (a conferência automática e a Triagem) (0.7.76).
// Só leitura local: banco da extensão, CRM da extensão, o que o CRM já mandou antes (vz.crm.*) e a lista da equipe já sincronizada.
// Nenhuma chamada ao CRM, nenhuma conversa aberta, nenhum timer.

import { bloqueiosParaFiltro } from '../shared/bloqueio';
import { listarConversasMinhas, listarEnvios, listarNaoEnviarTodos, lerEstadoTriagem, type Banco } from '../shared/banco';
import type { ContatoVarrido } from '../shared/contatos';
import { criarIndice, acharNoIndice } from '../shared/crm-contatos';
import { contatoIdsPorChave, telefonesConhecidosPorChave } from '../shared/crm-telefone-conhecido';
import type { DadosCrm } from '../shared/crm-tipos';
import { mapaConversasMinhas } from '../shared/conversa-minha';
import { temRegistroDoAtendente, ultimoEnvioPorChave, type ContextoFiltro } from '../shared/filtros';
import type { ArmazemChaves } from '../shared/leads';
import { chavesComLeadNoCrm, lerFontesDeLead } from '../shared/sinais-lead';
import { contatadoPelaEquipe } from './sincronia-equipe';

export interface FontesDoContexto {
  db: Banco;
  /** Leitura de chaves guardadas (vz.crm.*). Sem ela, "tem lead no CRM" não vale (sem fonte). */
  repo?: Pick<ArmazemChaves, 'lerChave'> | null;
  /** O CRM da extensão (contatos com nota/fase, telefone conhecido). */
  dadosCrm: DadosCrm | null;
  agora: Date;
}

export async function contextoDeSinais(f: FontesDoContexto, contatos: ReadonlyArray<ContatoVarrido>): Promise<ContextoFiltro> {
  const [envios, naoEnviar, minhas, triagem] = await Promise.all([listarEnvios(f.db), listarNaoEnviarTodos(f.db), listarConversasMinhas(f.db), lerEstadoTriagem(f.db).catch(() => null)]);
  const telefonePorChave = telefonesConhecidosPorChave(f.dadosCrm, contatos);
  const comRegistroDoAtendente = new Set<string>();
  if (f.dadosCrm) {
    const indice = criarIndice(f.dadosCrm);
    for (const c of contatos) {
      const achado = acharNoIndice(indice, { nome: c.nome });
      if (achado && temRegistroDoAtendente(achado)) comRegistroDoAtendente.add(c.chave);
    }
  }
  const fontes = f.repo ? await lerFontesDeLead(f.repo, triagem?.crm ?? null).catch(() => ({ telefones: [], vinculos: {} })) : { telefones: [], vinculos: {} };
  return {
    agora: f.agora,
    ...bloqueiosParaFiltro(naoEnviar, f.agora),
    ultimoEnvioPorChave: ultimoEnvioPorChave(envios),
    contatadoPelaEquipePorChave: contatadoPelaEquipe(),
    comRegistroDoAtendente,
    telefonePorChave,
    conversaMinhaPorChave: mapaConversasMinhas(minhas),
    leadNoCrmPorChave: chavesComLeadNoCrm(contatos, telefonePorChave, contatoIdsPorChave(f.dadosCrm, contatos), fontes),
  };
}

