// Carteira do Vita Zap (zapCarteira.*) FALSA para os testes da 0.7.80: espelha o contrato do servidor (commit 44512b4: server/routers/zapCarteira.ts) sobre as
// MESMAS linhas do funil falso (no servidor real a Carteira é a mesma tabela zap_funil). Regras espelhadas: criarEtiqueta idempotente por nome (origem 'vitazap'),
// sincronizar em lote (1 a 200) com ok/recusado(ja_acompanhado | etiqueta_inexistente | carteira_cheia)/ignorado(sem_criterio), etiquetas = lista completa,
// notas com id estável (+ removidas), listar com `desde` (inclui quem saiu da Carteira), paginação por id, `somenteMeus`. Dados fictícios.

import { mesmoContato, normalizarRef } from '../../../../server/lib/zapContatos';
import type { AtorFalso, FaseFalsa, FunilFalso, LinhaFalsa, RespostaFunil } from './funil-falso';

export interface NotaCarteiraFalsa {
  id: string;
  texto: string;
  autorNome: string;
  criadoEm: Date;
}

/** Campos da Carteira que moram na mesma linha do funil. */
export interface LinhaCarteira extends LinhaFalsa {
  idLinha?: number;
  etiquetas?: number[];
  notas?: NotaCarteiraFalsa[];
  taskId?: number | null;
  cidade?: string | null;
  uf?: string | null;
  ultimaConversaEm?: Date | null;
}

export interface TagFalsa {
  id: number;
  name: string;
  color: string;
  origem: 'crm' | 'vitazap';
}

export interface CarteiraFalsa {
  /** zapCarteira.* não existe (servidor anterior à Carteira). */
  semProcedure: boolean;
  catalogo: TagFalsa[];
  /** Chamadas por procedure, na ordem. */
  chamadas: string[];
  /** Entradas de cada `sincronizar` (para conferir o que foi pelo fio). */
  enviados: Array<Array<Record<string, unknown>>>;
  /** Se definido, o próximo `sincronizar` recusa o item 0 com este código e zera o campo. */
  recusarProximo: { codigo: 'ja_acompanhado' | 'etiqueta_inexistente' | 'carteira_cheia'; motivo?: string } | null;
  /** Quantas vezes o `sincronizar` recusa o item 0 com etiqueta_inexistente antes de aceitar (0 = nunca). */
  etiquetaInexistenteVezes: number;
  proximoId: number;
}

export function criarCarteiraFalsa(): CarteiraFalsa {
  return {
    semProcedure: false,
    catalogo: [
      { id: 1, name: 'Cliente Ativo', color: '#16a34a', origem: 'crm' },
      { id: 2, name: 'Acompanhar', color: '#0284c7', origem: 'crm' },
      { id: 3, name: 'Quente', color: '#ef4444', origem: 'crm' },
      { id: 4, name: 'Reativar', color: '#ea580c', origem: 'crm' },
    ],
    chamadas: [],
    enviados: [],
    recusarProximo: null,
    etiquetaInexistenteVezes: 0,
    proximoId: 1,
  };
}

const nomeNorm = (n: string): string => n.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const ok = (dados: unknown): RespostaFunil => ({ ok: true, dados });
const erro = (status: number, code: string, message: string): RespostaFunil => ({ ok: false, status, code, message });
const staff = (papel: string): boolean => papel === 'admin' || papel === 'manager';

const idDe = (l: LinhaCarteira, f: FunilFalso): number => {
  if (l.idLinha == null) l.idLinha = f.linhas.indexOf(l) + 1;
  return l.idLinha;
};

export const naCarteiraFalsa = (l: LinhaCarteira): boolean => l.fase != null || (l.etiquetas?.length ?? 0) > 0 || l.taskId != null;

function contatoDe(f: FunilFalso, l: LinhaCarteira, ator: AtorFalso) {
  const nomeDe = (id: number | null): string | null => (id == null ? null : (f.usuarios.find((u) => u.id === id)?.nome ?? null));
  return {
    telefone: l.telefone, nomeHash: l.nomeHash, nome: l.nome ?? '', fase: l.fase, faseDesde: l.fase ? l.faseDesde : null, etiquetas: [...(l.etiquetas ?? [])].sort((a, b) => a - b),
    notas: (l.notas ?? []).map((n) => ({ id: n.id, texto: n.texto, autorNome: n.autorNome, criadoEm: n.criadoEm.toISOString() })), notasTotal: l.notas?.length ?? 0,
    taskId: l.taskId ?? null, cidade: l.cidade ?? null, uf: l.uf ?? null, ultimaConversaEm: l.ultimaConversaEm ?? null,
    responsavelUserId: l.responsavelUserId, responsavelNome: nomeDe(l.responsavelUserId), meu: l.responsavelUserId === ator.id, naCarteira: naCarteiraFalsa(l), atualizadoEm: l.atualizadoEm,
  };
}

export function tratarCarteira(f: FunilFalso, c: CarteiraFalsa, caminho: string, dados: Record<string, unknown> | undefined, ator: AtorFalso, agora: Date): RespostaFunil {
  const proc = caminho.replace('zapCarteira.', '');
  c.chamadas.push(proc);
  const d = dados ?? {};
  const nomeDe = (id: number | null): string | null => (id == null ? null : (f.usuarios.find((u) => u.id === id)?.nome ?? null));
  const autor = nomeDe(ator.id) ?? 'Ana';

  if (proc === 'criarEtiqueta') {
    const nome = String(d.nome ?? '').trim();
    if (nome === '' || nome.length > 40) return erro(400, 'BAD_REQUEST', '[{"message":"nome inválido"}]');
    if (['email confirmado', 'ativo'].includes(nomeNorm(nome))) return erro(400, 'BAD_REQUEST', 'Esse nome é reservado pelo CRM.');
    const existente = c.catalogo.find((t) => nomeNorm(t.name) === nomeNorm(nome));
    if (existente) return ok({ id: existente.id, nome: existente.name, cor: existente.color, origem: existente.origem, criada: false });
    const nova: TagFalsa = { id: Math.max(0, ...c.catalogo.map((t) => t.id)) + 1, name: nome, color: typeof d.cor === 'string' ? d.cor : '#6366f1', origem: 'vitazap' };
    c.catalogo.push(nova);
    return ok({ id: nova.id, nome: nova.name, cor: nova.color, origem: nova.origem, criada: true });
  }

  if (proc === 'sincronizar') {
    const itens = d.itens as Array<Record<string, unknown>> | undefined;
    if (!Array.isArray(itens) || itens.length < 1 || itens.length > 200) return erro(400, 'BAD_REQUEST', '[{"message":"lote inválido"}]');
    c.enviados.push(itens);
    const resultados = itens.map((item, i) => {
      const ref = normalizarRef(item as { telefone?: string; nomeHash: string });
      let linha = f.linhas.find((l) => mesmoContato(ref, l)) as LinhaCarteira | undefined;
      const sem = (status: 'recusado' | 'ignorado', codigo: string, motivo: string) => ({ i, status, codigo, motivo, avisos: [] as string[], contato: linha ? contatoDe(f, linha, ator) : null });
      if (i === 0 && c.recusarProximo) {
        const r = c.recusarProximo;
        c.recusarProximo = null;
        return sem('recusado', r.codigo, r.motivo ?? (r.codigo === 'ja_acompanhado' ? 'já é acompanhado por Bruno' : r.codigo === 'etiqueta_inexistente' ? 'uma etiqueta não existe' : 'carteira cheia'));
      }
      const etiquetas = item.etiquetas as number[] | undefined;
      if (etiquetas && etiquetas.some((id) => !c.catalogo.some((t) => t.id === id))) return sem('recusado', 'etiqueta_inexistente', 'uma das etiquetas não existe no CRM');
      if (i === 0 && c.etiquetaInexistenteVezes > 0 && etiquetas && etiquetas.length > 0) {
        c.etiquetaInexistenteVezes -= 1;
        return sem('recusado', 'etiqueta_inexistente', 'uma das etiquetas não existe no CRM');
      }
      if (linha && naCarteiraFalsa(linha) && linha.responsavelUserId != null && linha.responsavelUserId !== ator.id && !staff(ator.papel)) {
        return sem('recusado', 'ja_acompanhado', `já é acompanhado por ${nomeDe(linha.responsavelUserId) ?? 'outro atendente'}`);
      }
      const fase = item.fase !== undefined ? (item.fase as FaseFalsa | null) : (linha?.fase ?? null);
      const etiquetasFinal = etiquetas ? [...new Set(etiquetas)] : (linha?.etiquetas ?? []);
      const taskId = item.taskId !== undefined ? (item.taskId as number | null) : (linha?.taskId ?? null);
      if (!linha && fase == null && etiquetasFinal.length === 0 && taskId == null) return sem('ignorado', 'sem_criterio', 'sem fase, etiqueta de cliente nem lead');
      const livre = !linha || !naCarteiraFalsa(linha) || linha.responsavelUserId == null;
      if (!linha) {
        linha = { ...ref, nome: (item.nome as string | undefined)?.trim() || null, fase: null, faseDesde: agora, atualizadoEm: agora, responsavelUserId: null } as LinhaCarteira;
        f.linhas.push(linha);
        idDe(linha, f);
      }
      if (item.fase !== undefined) {
        const desde = item.faseDesde instanceof Date ? item.faseDesde : agora;
        if (fase !== linha.fase) {
          f.historico.push({ linha, tipo: 'fase', faseDe: linha.fase, fasePara: fase, deUserId: linha.responsavelUserId, paraUserId: fase ? (livre ? ator.id : linha.responsavelUserId) : linha.responsavelUserId, obs: null, autorUserId: ator.id, quando: agora });
          linha.faseDesde = desde;
        }
        linha.fase = fase;
      }
      if (etiquetas) linha.etiquetas = etiquetasFinal;
      if (item.taskId !== undefined) linha.taskId = taskId;
      if (!linha.telefone && ref.telefone) linha.telefone = ref.telefone;
      if ((item.nome as string | undefined)?.trim()) linha.nome = (item.nome as string).trim();
      if (item.cidade) linha.cidade = String(item.cidade);
      if (item.uf) linha.uf = String(item.uf);
      if (item.ultimaConversaEm instanceof Date) {
        const nova = item.ultimaConversaEm > agora ? agora : item.ultimaConversaEm;
        if (!linha.ultimaConversaEm || nova > linha.ultimaConversaEm) linha.ultimaConversaEm = nova;
      }
      const notas = (item.notas as Array<{ id: string; texto: string; criadoEm?: Date }> | undefined) ?? [];
      linha.notas ??= [];
      for (const n of notas) {
        const ex = linha.notas.find((x) => x.id === n.id);
        if (ex) ex.texto = n.texto.trim();
        else linha.notas.push({ id: n.id, texto: n.texto.trim(), autorNome: autor, criadoEm: n.criadoEm ?? agora });
      }
      const rem = (item.notasRemovidas as string[] | undefined) ?? [];
      if (rem.length > 0) linha.notas = linha.notas.filter((n) => !rem.includes(n.id));
      if (naCarteiraFalsa(linha) && livre) linha.responsavelUserId = ator.id;
      linha.atualizadoEm = agora;
      return { i, status: 'ok' as const, avisos: [] as string[], contato: contatoDe(f, linha, ator) };
    });
    return ok({ gravados: resultados.filter((r) => r.status === 'ok').length, itens: resultados });
  }

  if (proc === 'remover') {
    // Espelha zapCarteira.remover: fora da Carteira = removido:false; só o responsável ou staff; zera fase, etiquetas e vínculo (lead e notas ficam).
    const ref = normalizarRef(d as { telefone?: string; nomeHash: string });
    const linha = f.linhas.find((l) => mesmoContato(ref, l)) as LinhaCarteira | undefined;
    if (!linha || !naCarteiraFalsa(linha)) return ok({ ok: true, removido: false });
    if (!staff(ator.papel) && linha.responsavelUserId !== ator.id) return erro(403, 'FORBIDDEN', 'Este contato é acompanhado por outro atendente.');
    linha.fase = null;
    linha.faseDesde = agora;
    linha.etiquetas = [];
    linha.taskId = null;
    linha.atualizadoEm = agora;
    return ok({ ok: true, removido: true });
  }

  if (proc === 'listar') {
    const desde = d.desde instanceof Date ? d.desde : null;
    const depois = typeof d.depois === 'number' ? d.depois : 0;
    const limite = typeof d.limite === 'number' ? d.limite : 300;
    const todas = (f.linhas as LinhaCarteira[])
      .map((l) => ({ l, id: idDe(l, f) }))
      .filter(({ l }) => (staff(ator.papel) && d.somenteMeus !== true ? true : l.responsavelUserId === ator.id))
      .filter(({ l }) => (desde ? l.atualizadoEm >= desde : naCarteiraFalsa(l)))
      .filter(({ id }) => id > depois)
      .sort((a, b) => a.id - b.id);
    const pagina = todas.slice(0, limite);
    return ok({ itens: pagina.map(({ l }) => contatoDe(f, l, ator)), proximo: todas.length > limite ? pagina[pagina.length - 1]!.id : null, consultadoEm: agora });
  }

  return erro(404, 'NOT_FOUND', `procedure ${caminho} desconhecida`);
}

/** O admin muda o contato pela tela do CRM (editar): etiquetas/notas/fase/responsável. */
export function adminEditar(f: FunilFalso, ref: { telefone?: string; nomeHash: string }, mudanca: { etiquetas?: number[]; notaAdicionar?: { id: string; texto: string }; notaRemover?: string; notaEditar?: { id: string; texto: string }; fase?: FaseFalsa | null; naCarteira?: false }, agora: Date): LinhaCarteira {
  const r = normalizarRef(ref);
  const l = f.linhas.find((x) => mesmoContato(r, x)) as LinhaCarteira | undefined;
  if (!l) throw new Error('linha não existe');
  if (mudanca.etiquetas) l.etiquetas = mudanca.etiquetas;
  if (mudanca.fase !== undefined) l.fase = mudanca.fase;
  l.notas ??= [];
  if (mudanca.notaAdicionar) l.notas.push({ ...mudanca.notaAdicionar, autorNome: 'Admin Teste', criadoEm: agora });
  if (mudanca.notaRemover) l.notas = l.notas.filter((n) => n.id !== mudanca.notaRemover);
  if (mudanca.notaEditar) {
    const n = l.notas.find((x) => x.id === mudanca.notaEditar!.id);
    if (n) n.texto = mudanca.notaEditar.texto;
  }
  if (mudanca.naCarteira === false) {
    l.fase = null;
    l.etiquetas = [];
    l.taskId = null;
  }
  l.atualizadoEm = agora;
  return l;
}
