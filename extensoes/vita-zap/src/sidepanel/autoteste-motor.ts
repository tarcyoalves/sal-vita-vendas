// Motor do "Verificar se está tudo funcionando" e do "Gerar retrato do WhatsApp (para suporte)" (0.7.81). SÓ LEITURA no WhatsApp e no CRM:
// nada é digitado nem enviado a ninguém. Os passos de página (1 a 5 e 8) vêm do content script; aqui entram o 6 (abas) e o 7 (CRM).

import { conferirAbas, conferirMemoria, passo, relatorioAnonimo, type AlvoAutoteste, type PassoAutoteste } from '../shared/autoteste';
import type { DadosCrm } from '../shared/crm-tipos';
import type { PedidoConteudo, RespostaConteudo } from '../shared/mensagens';
import type { RepositorioComCrm } from '../shared/repositorio-crm';
import { listarContatos, type Banco } from '../shared/banco';
import { baixarArquivoJson } from './downloads';
import { donoDaTrava, liberar, ROTULO_DONO, tentarTravar } from './trava-whatsapp';

export interface DepsAutoteste {
  pedir: (p: PedidoConteudo) => Promise<RespostaConteudo>;
  repo: Pick<RepositorioComCrm, 'conta' | 'catalogoTags' | 'carteiraListar' | 'backupCrmListar' | 'carteiraDisponivel'> | null;
  dados: DadosCrm | null;
  agora: Date;
  versao: string;
  /** 0.7.82: o banco local, para o passo 9 (memória de contato). Sem ele o passo 9 não roda. */
  db?: Banco;
}

export interface ResultadoAutoteste {
  passos: PassoAutoteste[];
  /** Relatório sem dados pessoais, para colar no chat. */
  relatorio: string;
}

const msgErro = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Passo 7: login, catálogo de etiquetas, carteira (1 página) e backup (listarMeus). Só leituras. */
export async function passoCrm(repo: DepsAutoteste['repo']): Promise<PassoAutoteste> {
  if (!repo) return passo(7, 'aviso', 'O CRM não está disponível neste painel.');
  const partes: string[] = [];
  let ok: PassoAutoteste['ok'] = true;
  try {
    const conta = await repo.conta();
    if (!conta.usuario) return passo(7, 'aviso', 'Sem login no CRM: os testes do CRM não foram feitos. Entre no CRM e rode de novo.');
    partes.push('login OK');
  } catch (e) {
    return passo(7, false, `Login: ${msgErro(e)}`);
  }
  const rodar = async (nome: string, fn: () => Promise<string | null>) => {
    try {
      const erro = await fn();
      if (erro) {
        ok = false;
        partes.push(`${nome}: FALHOU (${erro})`);
      }
    } catch (e) {
      ok = false;
      partes.push(`${nome}: FALHOU (${msgErro(e)})`);
    }
  };
  await rodar('etiquetas', async () => {
    const r = await repo.catalogoTags();
    if (!r.ok) return r.erro.mensagem;
    partes.push(`catálogo de etiquetas OK (${r.tags.length})`);
    return null;
  });
  await rodar('carteira', async () => {
    if ((await repo.carteiraDisponivel()) === false) {
      partes.push('carteira: o CRM ainda não oferece (ignorada)');
      return null;
    }
    const r = await repo.carteiraListar({ limite: 5 }, 'autoteste');
    if (!r.ok) return r.motivo;
    partes.push('carteira OK (1 página lida)');
    return null;
  });
  await rodar('backup', async () => {
    const r = await repo.backupCrmListar();
    if (!r.ok) return r.erro.mensagem;
    partes.push(`backup OK (${r.valor.length} cópia(s) no CRM)`);
    return null;
  });
  return passo(7, ok, partes.join('; '));
}

/** Roda o autoteste inteiro. A trava do WhatsApp impede rodar junto com envio, conferência, triagem etc. */
export async function rodarAutoteste(d: DepsAutoteste, alvos: AlvoAutoteste[]): Promise<ResultadoAutoteste> {
  if (!tentarTravar('autoteste')) {
    const dono = donoDaTrava();
    const p = passo(1, false, `Não rodei: ${dono ? ROTULO_DONO[dono] : 'o WhatsApp está ocupado'}. Espere terminar e tente de novo.`);
    return { passos: [p], relatorio: relatorioAnonimo([p], [], d.versao) };
  }
  try {
    const r = await d.pedir({ tipo: 'autoteste', alvos: alvos.slice(0, 3) });
    const passos: PassoAutoteste[] = [];
    const nomes = alvos.map((a) => a.nome);
    if (r.ok && r.passos) {
      passos.push(...r.passos.map((p) => passo(p.id, p.ok, p.motivo)));
      nomes.push(...(r.nomesCitados ?? []));
    } else {
      passos.push(passo(1, false, r.ok ? 'O WhatsApp Web não devolveu o resultado do teste.' : r.erro));
    }
    if (d.dados) passos.push(conferirAbas(d.dados, d.agora));
    else passos.push(passo(6, 'aviso', 'Os dados do CRM ainda não carregaram no painel.'));
    passos.push(await passoCrm(d.repo));
    if (d.db) passos.push(await listarContatos(d.db).then(conferirMemoria, (e: unknown) => passo(9, false, `Não consegui ler os contatos guardados: ${msgErro(e)}`)));
    passos.sort((a, b) => a.id - b.id);
    return { passos, relatorio: relatorioAnonimo(passos, nomes, d.versao) };
  } finally {
    liberar('autoteste');
  }
}

export function nomeDoRetrato(agora: Date): string {
  return `vita-zap-retrato-${agora.toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
}

/** Pede o retrato anônimo ao WhatsApp Web e grava em Downloads pelo adaptador de downloads. Devolve o nome do arquivo. */
export async function gerarRetratoParaSuporte(d: Pick<DepsAutoteste, 'pedir' | 'agora'>, baixar: (nome: string, json: string) => Promise<void> = baixarArquivoJson): Promise<{ ok: true; arquivo: string } | { ok: false; erro: string }> {
  if (!tentarTravar('autoteste')) return { ok: false, erro: `Não gerei: ${donoDaTrava() ? ROTULO_DONO[donoDaTrava()!] : 'o WhatsApp está ocupado'}.` };
  try {
    const r = await d.pedir({ tipo: 'retratoDom' });
    if (!r.ok) return { ok: false, erro: r.erro };
    if (!r.retrato) return { ok: false, erro: 'O WhatsApp Web não devolveu o retrato.' };
    const arquivo = nomeDoRetrato(d.agora);
    await baixar(arquivo, JSON.stringify(r.retrato, null, 1));
    return { ok: true, arquivo };
  } catch (e) {
    return { ok: false, erro: msgErro(e) };
  } finally {
    liberar('autoteste');
  }
}
