// Fontes locais dos filtros "Grupo da Triagem" e "Campanha anterior" da Prévia (0.7.78). Só LEEM o que a extensão já guardou: não abrem
// conversa, não falam com o CRM e não escrevem nada. O CRM só é consultado pelo filtro de compra (compras-motor.ts), e só sob clique.

import { listarFollowups, listarResultadosTexto, type Banco } from '../shared/banco';
import type { Campanha } from '../shared/campanha';
import type { Envio } from '../shared/exportar';
import type { GrupoFiltravel } from '../shared/filtros-avancados';
import { montarRelatorio, type SituacaoRelatorio } from '../shared/relatorio-campanha';
import type { ArmazemChaves } from '../shared/leads';
import type { RepositorioContatos } from '../shared/repositorio';
import { lerConfigTriagem } from './preferencias';
import { montarTriagem } from './triagem-motor';

/**
 * O grupo de cada contato na Triagem, com a MESMA regra e os MESMOS ajustes da aba Hoje (limiares de "parada" e "sumido", a última
 * consulta do CRM guardada, os sinais "já falei"). Só os dois filtros rápidos da Triagem (nome e região) ficam de fora: filtro da
 * campanha é o da Prévia, não o da tela de Triagem. Contato fora da Triagem (sem conversa, só número, grupo) não aparece no mapa.
 */
export async function gruposDaTriagem(db: Banco, repo: Pick<RepositorioContatos, 'carregar'> & Pick<ArmazemChaves, 'lerChave'>, agora: Date): Promise<Map<string, GrupoFiltravel | 'naoEnviar'>> {
  const m = await montarTriagem(db, repo, { ...lerConfigTriagem(), nome: '', regiao: '' }, agora);
  return new Map(m.resultado.itens.map((i) => [i.chave, i.grupo] as const));
}

/** A campanha comum (não é cobrança nem reativação) mais recente que já enviou ao menos uma mensagem. */
export function ultimaCampanhaComEnvios(campanhas: ReadonlyArray<Campanha>): Campanha | null {
  const comEnvio = campanhas.filter((c) => c.tipo == null && c.itens.some((i) => i.status === 'enviado' || i.progresso?.textoEnviado === true));
  return comEnvio.sort((a, b) => b.criadaEm.localeCompare(a.criadaEm))[0] ?? null;
}

/** A situação de cada contato da campanha (a mesma do Relatório da campanha: respondeu, sem resposta observada, enviado...). */
export async function resultadoDaCampanha(db: Banco, campanha: Campanha, envios: ReadonlyArray<Envio>): Promise<Map<string, SituacaoRelatorio>> {
  const [followups, resultadosTexto] = await Promise.all([listarFollowups(db), listarResultadosTexto(db)]);
  return new Map(montarRelatorio(campanha, { envios, followups, resultadosTexto }).map((l) => [l.chave, l.situacao] as const));
}
