// Carteira do CRM (0.7.80): como o resultado da conversa com o CRM entra nos contatos locais. Funções PURAS sobre os dados em memória (quem grava é o
// repositório, numa gravação só). Regras que não mudam:
//  - NUNCA se apaga etiqueta interna (sem `crmId`) por causa do CRM;
//  - o que o usuário mudou aqui e ainda não subiu (diferença contra a foto confirmada) NÃO é sobrescrito pelo que vem do CRM;
//  - "saiu da Carteira" (naCarteira: false) limpa só o que veio do CRM: etiquetas de cliente (e a fase, pelo caminho do funil); notas e etiquetas internas ficam.

import { garantirContato } from './crm-contatos';
import type { Contato, DadosCrm, FotoCarteira, Nota, RecusaCarteira } from './crm-tipos';
import { telefoneCanonico } from './equipe';
import { idDoCrm, type TagDoCrm } from './etiquetas-crm';
import { garantirEtiquetaDoCrm } from './etiquetas-crm';
import { diferencas, ehEtiquetaDeCliente, estadoAtual, taskIdDoContato, type EntradaCarteira, type NotaRemota } from './carteira-remoto';
import { chaveDoTelefone, normalizarTelefone } from './telefone';

export interface ResultadoEnvioContato {
  contatoId: string;
  /** O que foi enviado (vira a foto confirmada se o CRM aceitou). */
  foto: FotoCarteira;
  ass: string;
  status: 'ok' | 'recusado' | 'ignorado';
  codigo?: string | null;
  motivo?: string | null;
}

/** Códigos que significam "não insista": o contato é de outro atendente ou a Carteira está cheia. */
export const CODIGOS_QUE_BLOQUEIAM: readonly string[] = ['ja_acompanhado', 'carteira_cheia'];

export interface ResumoAplicarEnvio {
  confirmados: number;
  recusados: number;
}

/** O CRM respondeu ao envio: aceitos viram a nova foto; recusados guardam o motivo (e não se insiste no mesmo conteúdo). */
export function aplicarEnvioCarteira(dados: DadosCrm, resultados: ReadonlyArray<ResultadoEnvioContato>, agora: number): ResumoAplicarEnvio {
  const r: ResumoAplicarEnvio = { confirmados: 0, recusados: 0 };
  for (const x of resultados) {
    const c = dados.contatos[x.contatoId];
    if (!c) continue;
    if (x.status === 'ok') {
      c.carteira = { enviado: x.foto };
      r.confirmados += 1;
      continue;
    }
    const codigo = x.codigo ?? (x.status === 'ignorado' ? 'sem_criterio' : 'recusado');
    const recusa: RecusaCarteira = { codigo, motivo: x.motivo ?? '', em: agora, ass: x.ass, bloqueia: CODIGOS_QUE_BLOQUEIAM.includes(codigo) };
    c.carteira = { ...(c.carteira?.enviado ? { enviado: c.carteira.enviado } : {}), recusa };
    r.recusados += 1;
  }
  return r;
}

export interface ResumoPuxada {
  criados: number;
  atualizados: number;
  limpos: number;
  /** Ids de etiqueta do CRM que o catálogo guardado não conhece (vale buscar o catálogo de novo). */
  idsDesconhecidos: number[];
}

const msDaNota = (n: NotaRemota, agora: number): number => n.criadoEm ?? agora;

/** Aplica o que o CRM tem (pedido `listar`) nos contatos locais. Ver as regras no topo do arquivo. */
export function aplicarPuxadaCarteira(dados: DadosCrm, entradas: ReadonlyArray<EntradaCarteira>, catalogo: ReadonlyArray<TagDoCrm>, vinculos: Record<string, number> | undefined, agora: number): ResumoPuxada {
  const resumo: ResumoPuxada = { criados: 0, atualizados: 0, limpos: 0, idsDesconhecidos: [] };
  const tagPorId = new Map(catalogo.map((t) => [idDoCrm(t.id), t] as const));
  for (const e of entradas) {
    let c: Contato | undefined = e.contatoId ? dados.contatos[e.contatoId] : undefined;
    let novo = false;
    if (!c) {
      if (!e.criar || !e.naCarteira || (e.etiquetasCrm.length === 0 && e.notas.length === 0)) continue;
      c = garantirContato(dados, { nome: e.criar.nome, ...(e.criar.telefone ? { telefone: e.criar.telefone } : {}) }, agora);
      novo = true;
      resumo.criados += 1;
    }
    const foto = c.carteira?.enviado;
    const taskLocal = taskIdDoContato(c, vinculos);
    const atual = estadoAtual(c, dados, taskLocal);
    const dif = diferencas(atual, foto);
    let mudou = false;

    // ── saiu da Carteira: limpa só o que veio do CRM ──
    if (!e.naCarteira) {
      if (!dif.etiquetas) {
        const antes = c.etiquetas.length;
        c.etiquetas = c.etiquetas.filter((id) => {
          const et = dados.etiquetas.find((x) => x.id === id);
          return !et || !ehEtiquetaDeCliente(et);
        });
        if (c.etiquetas.length !== antes) mudou = true;
      }
      const resto = estadoAtual(c, dados, taskLocal);
      c.carteira = { enviado: { etiquetas: dif.etiquetas ? (foto?.etiquetas ?? []) : resto.etiquetas, notas: resto.notas, taskId: taskLocal, telefone: resto.telefone } };
      if (mudou) {
        c.atualizadoEm = agora;
        resumo.limpos += 1;
      }
      continue;
    }

    // ── etiquetas de cliente: o CRM manda a lista completa ──
    let etiquetasFoto = foto?.etiquetas ?? [];
    if (!dif.etiquetas) {
      const aplicadas: number[] = [];
      const locais = c.etiquetas.filter((id) => {
        const et = dados.etiquetas.find((x) => x.id === id);
        return !et || !ehEtiquetaDeCliente(et); // internas (e ids soltos) ficam como estão
      });
      for (const id of e.etiquetasCrm) {
        const tag = tagPorId.get(id);
        if (!tag) {
          const jaLocal = dados.etiquetas.find((x) => x.crmId === id);
          if (jaLocal) {
            locais.push(jaLocal.id);
            aplicadas.push(id);
          } else if (!resumo.idsDesconhecidos.includes(id)) resumo.idsDesconhecidos.push(id);
          continue;
        }
        const local = garantirEtiquetaDoCrm(dados, tag);
        if (!locais.includes(local.id)) locais.push(local.id);
        aplicadas.push(id);
      }
      const novas = [...new Set(locais)];
      if (JSON.stringify([...novas].sort()) !== JSON.stringify([...c.etiquetas].sort())) mudou = true;
      c.etiquetas = novas;
      etiquetasFoto = aplicadas.sort((a, b) => a - b);
    }

    // ── notas ──
    const snap = foto?.notas ?? {};
    const fotoNotas: Record<string, string> = {};
    const locaisPorId = new Map(c.notas.map((n) => [n.id, n]));
    const noCrm = new Set(e.notas.map((n) => n.id));
    for (const n of e.notas) {
      const local = locaisPorId.get(n.id);
      if (!local) {
        if (n.id in snap) {
          fotoNotas[n.id] = snap[n.id]!; // eu apaguei aqui e ainda não subiu: não volta
          continue;
        }
        const nova: Nota = { id: n.id, texto: n.texto, criadaEm: msDaNota(n, agora), ...(n.autorNome ? { autor: n.autorNome } : {}) };
        c.notas.push(nova);
        fotoNotas[n.id] = n.texto;
        mudou = true;
        continue;
      }
      const mudeiAqui = n.id in snap && local.texto.trim() !== snap[n.id];
      if (mudeiAqui) {
        fotoNotas[n.id] = snap[n.id]!;
        continue;
      }
      if (local.texto.trim() !== n.texto) {
        local.texto = n.texto;
        local.editadaEm = agora;
        mudou = true;
      }
      if (n.autorNome && !local.autor) local.autor = n.autorNome;
      fotoNotas[n.id] = n.texto;
    }
    for (const id of Object.keys(snap)) {
      if (noCrm.has(id)) continue;
      const local = locaisPorId.get(id);
      if (local && local.texto.trim() === snap[id]) {
        c.notas = c.notas.filter((n) => n.id !== id); // o admin apagou no CRM
        mudou = true;
      }
    }
    c.notas.sort((a, b) => b.criadaEm - a.criadaEm);

    const telefone = telefoneCanonico(e.telefone) ?? telefoneCanonico(c.telefone);
    c.carteira = { enviado: { etiquetas: etiquetasFoto, notas: fotoNotas, taskId: e.taskId ?? taskLocal, telefone: telefone ?? foto?.telefone ?? null } };
    if (e.telefone && !c.telefone && normalizarTelefone(e.telefone)) {
      c.telefone = normalizarTelefone(e.telefone) as string;
      c.telefoneOrigem = 'automatico';
      mudou = true;
    }
    if (mudou) {
      c.atualizadoEm = agora;
      if (!novo) resumo.atualizados += 1;
    }
  }
  return resumo;
}

/**
 * 0.7.83: o telefone do LEAD vinculado vai para o contato que ainda não tem telefone (origem 'lead'). Revalida na hora de gravar (o contato pode ter ganhado
 * telefone, ou o número ser de outro contato, entre o planejamento e a gravação): nunca sobrescreve e nunca deixa dois contatos com o mesmo número.
 */
export function aplicarTelefonesDeLeads(dados: DadosCrm, itens: ReadonlyArray<{ contatoId: string; telefone: string }>, agora: number): number {
  let guardados = 0;
  for (const i of itens) {
    const c = dados.contatos[i.contatoId];
    const tel = normalizarTelefone(i.telefone);
    if (!c || c.telefone || !tel) continue;
    const chave = chaveDoTelefone(tel);
    if (Object.values(dados.contatos).some((x) => x.id !== c.id && x.telefone && chaveDoTelefone(x.telefone) === chave)) continue;
    c.telefone = tel;
    c.telefoneOrigem = 'lead';
    c.atualizadoEm = agora;
    guardados += 1;
  }
  return guardados;
}

/**
 * 0.7.96: ao desvincular o lead, o telefone que SÓ veio dele (origem 'lead') sai do contato: foi um lead ligado por engano, e o número dele não foi confirmado
 * pela conversa. Telefone digitado pelo usuário ('manual'), lido do WhatsApp ('automatico') ou de antes da 0.7.80 (sem origem) fica: a conversa o confirmou.
 */
export function removerTelefoneDeLead(dados: DadosCrm, contatoId: string, agora: number): boolean {
  const c = dados.contatos[contatoId];
  if (!c || c.telefoneOrigem !== 'lead' || !c.telefone) return false;
  delete c.telefone;
  delete c.telefoneOrigem;
  c.atualizadoEm = agora;
  return true;
}
