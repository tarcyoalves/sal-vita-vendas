// Servidor do funil (zapFunil.*) FALSO para os testes da 0.7.72: segue o contrato publicado no CRM (identidade telefone + hash do nome,
// um responsável por contato, atendente só vê/altera o que é dele, gestor vê tudo, recusa "já é acompanhado por FULANO", transferir com
// NOT_FOUND/FORBIDDEN/BAD_REQUEST/CONFLICT, histórico). Dados fictícios. A identidade usa as MESMAS funções do servidor real (zapContatos).

import { mesmoContato, normalizarRef, type RefNormalizada } from '../../../../server/lib/zapContatos';

export type FaseFalsa = 'novo' | 'orcamento' | 'negociando' | 'fechado' | 'perdido';

export interface LinhaFalsa extends RefNormalizada {
  nome: string | null;
  fase: FaseFalsa | null;
  faseDesde: Date;
  atualizadoEm: Date;
  responsavelUserId: number | null;
}

export interface EventoFalso {
  linha: LinhaFalsa;
  tipo: 'fase' | 'transferencia';
  faseDe: FaseFalsa | null;
  fasePara: FaseFalsa | null;
  deUserId: number | null;
  paraUserId: number | null;
  obs: string | null;
  autorUserId: number;
  quando: Date;
}

export interface UsuarioFalso {
  id: number;
  nome: string;
  role: 'admin' | 'manager' | 'user';
  ativo: boolean;
}

export interface FunilFalso {
  linhas: LinhaFalsa[];
  historico: EventoFalso[];
  usuarios: UsuarioFalso[];
  /** zapFunil.* não existe (servidor anterior). */
  semProcedure: boolean;
  /** A listagem vem cortada. */
  truncado: boolean;
  /** Se definido, a próxima chamada a `salvar` recusa o item 0 com este motivo (corrida) e zera o campo. */
  corridaNoProximoSalvar: string | null;
  /** Chamadas por procedure, na ordem. */
  chamadas: string[];
}

export function criarFunilFalso(): FunilFalso {
  return {
    linhas: [],
    historico: [],
    usuarios: [
      { id: 7, nome: 'Ana', role: 'user', ativo: true },
      { id: 8, nome: 'Bruno', role: 'user', ativo: true },
      { id: 9, nome: 'Carla Gerente', role: 'manager', ativo: true },
      { id: 10, nome: 'Dani Inativa', role: 'user', ativo: false },
    ],
    semProcedure: false,
    truncado: false,
    corridaNoProximoSalvar: null,
    chamadas: [],
  };
}

export type RespostaFunil = { ok: true; dados: unknown } | { ok: false; status: number; code: string; message: string };
const ok = (dados: unknown): RespostaFunil => ({ ok: true, dados });
const erro = (status: number, code: string, message: string): RespostaFunil => ({ ok: false, status, code, message });

const staff = (papel: string): boolean => papel === 'admin' || papel === 'manager';
const nomeDe = (f: FunilFalso, id: number | null): string | null => (id == null ? null : (f.usuarios.find((u) => u.id === id)?.nome ?? null));
const acharLinha = (f: FunilFalso, ref: RefNormalizada): LinhaFalsa | undefined => f.linhas.find((l) => mesmoContato(ref, l));

export interface AtorFalso {
  id: number;
  papel: string;
}

export function tratarFunil(f: FunilFalso, caminho: string, dados: Record<string, unknown> | undefined, ator: AtorFalso, agora: Date): RespostaFunil {
  const proc = caminho.replace('zapFunil.', '');
  f.chamadas.push(proc);
  const d = dados ?? {};

  if (proc === 'listar') {
    const desde = d.desde instanceof Date ? d.desde : null;
    const visiveis = f.linhas.filter((l) => (staff(ator.papel) || l.responsavelUserId === ator.id) && (desde ? l.atualizadoEm >= desde : l.fase !== null));
    return ok({
      itens: visiveis.map((l) => ({
        telefone: l.telefone, nomeHash: l.nomeHash, nome: l.nome ?? '', fase: l.fase, faseDesde: l.faseDesde, atualizadoEm: l.atualizadoEm,
        responsavelUserId: l.responsavelUserId, responsavelNome: nomeDe(f, l.responsavelUserId), meu: l.responsavelUserId === ator.id,
      })),
      truncado: f.truncado,
      consultadoEm: agora,
    });
  }

  if (proc === 'salvar') {
    const itens = d.itens as Array<{ telefone?: string; nomeHash: string; nome?: string; fase: FaseFalsa | null; faseDesde?: Date }> | undefined;
    if (!Array.isArray(itens) || itens.length < 1 || itens.length > 200) return erro(400, 'BAD_REQUEST', '[{"message":"lote inválido"}]');
    const resultados = itens.map((item, i) => {
      const ref = normalizarRef(item);
      const linha = acharLinha(f, ref);
      const resp = (l: LinhaFalsa | undefined) => ({ responsavelUserId: l?.responsavelUserId ?? null, responsavelNome: nomeDe(f, l?.responsavelUserId ?? null) });
      if (i === 0 && f.corridaNoProximoSalvar) {
        const motivo = f.corridaNoProximoSalvar;
        f.corridaNoProximoSalvar = null;
        return { i, status: 'recusado' as const, motivo, fase: linha?.fase ?? null, faseDesde: linha?.faseDesde ?? null, ...resp(linha) };
      }
      if (linha && !staff(ator.papel) && linha.fase !== null && linha.responsavelUserId !== null && linha.responsavelUserId !== ator.id) {
        return { i, status: 'recusado' as const, motivo: `já é acompanhado por ${nomeDe(f, linha.responsavelUserId) ?? 'outro atendente'}`, fase: linha.fase, faseDesde: linha.faseDesde, ...resp(linha) };
      }
      if (item.fase === null && (!linha || linha.fase === null)) return { i, status: 'ok' as const, fase: null, faseDesde: linha?.faseDesde ?? null, ...resp(linha) };
      const desde = item.faseDesde && item.faseDesde.getTime() <= agora.getTime() + 300_000 ? item.faseDesde : agora;
      if (!linha) {
        const nova: LinhaFalsa = { ...ref, nome: item.nome?.trim() || null, fase: item.fase, faseDesde: desde, atualizadoEm: agora, responsavelUserId: ator.id };
        f.linhas.push(nova);
        f.historico.push({ linha: nova, tipo: 'fase', faseDe: null, fasePara: item.fase, deUserId: null, paraUserId: ator.id, obs: null, autorUserId: ator.id, quando: agora });
        return { i, status: 'ok' as const, fase: nova.fase, faseDesde: nova.faseDesde, ...resp(nova) };
      }
      const livre = linha.fase === null || linha.responsavelUserId === null;
      if (item.fase === linha.fase && !livre) return { i, status: 'ok' as const, fase: linha.fase, faseDesde: linha.faseDesde, ...resp(linha) };
      const antes = linha.fase;
      const donoAntes = linha.responsavelUserId;
      linha.fase = item.fase;
      linha.faseDesde = desde;
      linha.atualizadoEm = agora;
      if (item.nome?.trim()) linha.nome = item.nome.trim();
      if (!linha.telefone && ref.telefone) linha.telefone = ref.telefone;
      if (item.fase !== null && livre) linha.responsavelUserId = ator.id;
      f.historico.push({ linha, tipo: 'fase', faseDe: antes, fasePara: item.fase, deUserId: donoAntes, paraUserId: linha.responsavelUserId, obs: null, autorUserId: ator.id, quando: agora });
      return { i, status: 'ok' as const, fase: linha.fase, faseDesde: linha.faseDesde, ...resp(linha) };
    });
    return ok({ itens: resultados, gravados: resultados.filter((r) => r.status === 'ok').length });
  }

  if (proc === 'transferir') {
    const ref = normalizarRef(d as { telefone?: string; nomeHash: string });
    const linha = acharLinha(f, ref);
    const para = d.paraUserId as number;
    if (!linha || linha.fase === null) return erro(404, 'NOT_FOUND', 'Contato não encontrado no funil.');
    if (!staff(ator.papel) && linha.responsavelUserId !== ator.id) return erro(403, 'FORBIDDEN', 'Só o responsável pelo contato ou um gestor pode transferi-lo.');
    if (linha.responsavelUserId === para) return erro(400, 'BAD_REQUEST', 'Este contato já é acompanhado por essa pessoa.');
    const destino = f.usuarios.find((u) => u.id === para);
    if (!destino || !destino.ativo) return erro(400, 'BAD_REQUEST', 'Destino inválido: escolha um atendente ativo.');
    const de = linha.responsavelUserId;
    linha.responsavelUserId = para;
    linha.atualizadoEm = agora;
    f.historico.push({ linha, tipo: 'transferencia', faseDe: linha.fase, fasePara: linha.fase, deUserId: de, paraUserId: para, obs: (d.obs as string | undefined) || null, autorUserId: ator.id, quando: agora });
    return ok({ ok: true, responsavelUserId: para, responsavelNome: destino.nome });
  }

  if (proc === 'atendentes') return ok({ itens: f.usuarios.filter((u) => u.ativo).map((u) => ({ id: u.id, nome: u.nome })) });

  if (proc === 'historico') {
    const ref = normalizarRef(d as { telefone?: string; nomeHash: string });
    const linha = acharLinha(f, ref);
    if (!linha || !(staff(ator.papel) || linha.responsavelUserId === ator.id)) return ok({ itens: [] });
    const eventos = f.historico.filter((e) => e.linha === linha).sort((a, b) => b.quando.getTime() - a.quando.getTime()).slice(0, (d.limite as number | undefined) ?? 50);
    return ok({
      itens: eventos.map((e) => ({
        tipo: e.tipo, faseDe: e.faseDe, fasePara: e.fasePara, deUserId: e.deUserId, deNome: nomeDe(f, e.deUserId), paraUserId: e.paraUserId, paraNome: nomeDe(f, e.paraUserId),
        obs: e.obs, autorUserId: e.autorUserId, autorNome: nomeDe(f, e.autorUserId), quando: e.quando,
      })),
    });
  }
  return erro(404, 'NOT_FOUND', `procedure ${caminho} desconhecida`);
}
