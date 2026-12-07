// Juntar contatos repetidos (0.7.83): a parte que mora no IndexedDB (histórico de envios, "não enviar mais" e a memória de conversa da 0.7.82). O CRM da extensão
// (contatos, etiquetas, notas, lembretes, fase) é juntado pelo repositório (duplicados.ts); como o IndexedDB do painel não é o do WhatsApp Web, o repositório
// deixa um AVISO (`vz.fusoes`) e o painel aplica aqui na próxima vez que abre (ou na hora, se a fusão foi feita nele). Nada aqui fala com o CRM nem com o WhatsApp.

import { mesclarNaoEnviar, salvarNaoEnviar, type Banco } from './banco';
import type { ContatoVarrido } from './contatos';
import type { ArmazemChaves } from './leads';
import { CHAVE_FUSOES, type FusaoPendente } from './duplicados';
import { chaveContato } from './nomes';

export interface ResultadoFusaoBanco {
  envios: number;
  naoEnviar: boolean;
  memoria: boolean;
}

const menor = (a?: string | null, b?: string | null): string | undefined => (a && b ? (a < b ? a : b) : (a ?? b ?? undefined));
const maior = (a?: string | null, b?: string | null): string | undefined => (a && b ? (a > b ? a : b) : (a ?? b ?? undefined));

/**
 * Leva do nome ANTIGO para o ATUAL: envios/campanhas (a mesma campanha nunca conta duas vezes), "não enviar mais" (o mais restritivo vence: o definitivo vence a pausa) e a
 * memória de conversa (a data mais nova fica como última, a mais velha como primeira). O registro do antigo é apagado.
 */
export async function juntarNoBanco(db: Banco, nomeAntigo: string, nomeAtual: string): Promise<ResultadoFusaoBanco> {
  const de = chaveContato(nomeAntigo);
  const para = chaveContato(nomeAtual);
  const r: ResultadoFusaoBanco = { envios: 0, naoEnviar: false, memoria: false };
  if (de === para || de === '' || para === '') return r;

  // Memória de conversa.
  const antigo = await db.get('contatos', de);
  if (antigo) {
    const atual = await db.get('contatos', para);
    const base: ContatoVarrido = atual ?? { ...antigo, chave: para, nome: nomeAtual };
    const primeira = menor(menor(atual?.primeiraConversa, antigo.primeiraConversa), menor(atual?.ultimaConversa, antigo.ultimaConversa));
    const ultima = maior(atual?.ultimaConversa, antigo.ultimaConversa);
    const junto: ContatoVarrido = { ...base, chave: para, nome: nomeAtual };
    if (ultima) junto.ultimaConversa = ultima;
    if (primeira) junto.primeiraConversa = primeira;
    if (atual && antigo.temConversa && !atual.temConversa) junto.temConversa = true;
    await db.put('contatos', junto);
    await db.delete('contatos', de);
    r.memoria = true;
  }

  // Envios.
  for (const e of await db.getAllFromIndex('envios', 'porChave', de)) {
    const id = `${e.campanhaId}:${para}`;
    if (!(await db.get('envios', id))) {
      await db.put('envios', { ...e, id, chave: para, nome: nomeAtual });
      r.envios += 1;
    }
    await db.delete('envios', e.id);
  }

  // "Não enviar mais": o mais restritivo vence. Sem a marca `crm`, o item novo sobe ao CRM como qualquer marcação nova (a do nome antigo continua lá, no CRM).
  const velho = await db.get('naoEnviar', de);
  if (velho) {
    const atual = await db.get('naoEnviar', para);
    const { crm: _crm, ...resto } = atual ? mesclarNaoEnviar(atual, velho) : velho;
    await db.delete('naoEnviar', de);
    await salvarNaoEnviar(db, { ...resto, chave: para, nome: nomeAtual });
    r.naoEnviar = true;
  }
  return r;
}

/** Aplica as fusões que o repositório deixou avisadas (feitas no popover do WhatsApp) e limpa o aviso. Devolve quantas aplicou. */
export async function aplicarFusoesPendentes(repo: ArmazemChaves, db: Banco): Promise<number> {
  const lista = ((await repo.lerChave<FusaoPendente[]>(CHAVE_FUSOES)) ?? []).filter((f) => typeof f?.antigo === 'string' && typeof f?.atual === 'string');
  if (lista.length === 0) return 0;
  let feitas = 0;
  const restantes: FusaoPendente[] = [];
  for (const f of lista) {
    try {
      await juntarNoBanco(db, f.antigo, f.atual);
      feitas += 1;
    } catch {
      restantes.push(f); // tenta de novo na próxima abertura
    }
  }
  await repo.gravarChave(CHAVE_FUSOES, restantes.slice(-200));
  return feitas;
}

