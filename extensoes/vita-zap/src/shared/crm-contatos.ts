// Operações puras sobre os dados do CRM em memória: achar/criar/vincular contatos, notas,
// etiquetas (com cor) e fase do funil. Quem grava é o repositório (repositorio-local.ts).
//
// Identidade: o contato tem um ID INTERNO opaco. Nome exibido e telefone são atributos: o nome
// pode mudar no WhatsApp e o telefone pode ser descoberto depois. "Vincular" junta registros
// que eram a mesma pessoa.

import { normalizarTexto } from './nomes';
import { chaveDoTelefone, normalizarTelefone, telefoneDoNomeExibido } from './telefone';
import { grupoDaEtiqueta } from './grupos-etiqueta';
import { novoId } from './id';
import { unirCatalogo, type TagDoCrm } from './etiquetas-crm';
import { CORES_ETIQUETA, FASES, type Contato, type DadosCrm, type Etiqueta, type Fase, type Lembrete, type Nota, type RefContato, type ResponsavelFunil } from './crm-tipos';

export const MAX_NOTA = 2000;
export const MAX_ETIQUETA = 30;

// ── Achar e criar contatos ───────────────────────────────────────────────────

/** Chave de nome para alias: o nome normalizado, ou null se o "nome" é só um número (aí vale o telefone). */
export function aliasDoNome(nome: string): string | null {
  if (telefoneDoNomeExibido(nome)) return null;
  const a = normalizarTexto(nome);
  return a === '' ? null : a;
}

/** Telefone normalizado de uma referência: o campo `telefone` ou, se o nome exibido é um número, ele. */
export function telefoneDaRef(ref: RefContato): string | null {
  return normalizarTelefone(ref.telefone) ?? telefoneDoNomeExibido(ref.nome);
}

export interface Indice {
  porId: Map<string, Contato>;
  porTelefone: Map<string, Contato>;
  porAlias: Map<string, Contato[]>;
}

export function criarIndice(dados: DadosCrm): Indice {
  const porId = new Map<string, Contato>();
  const porTelefone = new Map<string, Contato>();
  const porAlias = new Map<string, Contato[]>();
  for (const c of Object.values(dados.contatos)) {
    porId.set(c.id, c);
    if (c.telefone) porTelefone.set(chaveDoTelefone(c.telefone), c);
    for (const a of c.aliases) porAlias.set(a, [...(porAlias.get(a) ?? []), c]);
  }
  return { porId, porTelefone, porAlias };
}

/**
 * Acha o contato: 1) pelo id; 2) pelo telefone; 3) pelo nome (alias), ignorando quem já tem
 * OUTRO telefone (mesmo nome, outra pessoa). Sem achar, devolve undefined.
 */
export function acharNoIndice(ind: Indice, ref: RefContato): Contato | undefined {
  if (ref.contatoId) {
    const c = ind.porId.get(ref.contatoId);
    if (c) return c;
  }
  const tel = telefoneDaRef(ref);
  if (tel) {
    const c = ind.porTelefone.get(chaveDoTelefone(tel));
    if (c) return c;
  }
  const alias = aliasDoNome(ref.nome);
  if (!alias) return undefined;
  const candidatos = (ind.porAlias.get(alias) ?? []).filter((c) => !tel || !c.telefone || chaveDoTelefone(c.telefone) === chaveDoTelefone(tel));
  if (!tel && candidatos.length > 1) return undefined;
  return candidatos.sort((a, b) => b.atualizadoEm - a.atualizadoEm)[0];
}

export function acharContato(dados: DadosCrm, ref: RefContato): Contato | undefined {
  return acharNoIndice(criarIndice(dados), ref);
}

/**
 * Acha ou cria o contato e atualiza o que a referência trouxe de novo: telefone descoberto,
 * nome novo (vira alias). Se o telefone descoberto já era de OUTRO registro, os dois são
 * vinculados (mesma pessoa).
 */
export function garantirContato(dados: DadosCrm, ref: RefContato, agora: number): Contato {
  const tel = telefoneDaRef(ref);
  const alias = aliasDoNome(ref.nome);
  let c = acharContato(dados, ref);
  if (!c) {
    c = { id: novoId(), nome: ref.nome, ...(tel ? { telefone: tel, telefoneOrigem: 'automatico' as const } : {}), aliases: alias ? [alias] : [], etiquetas: [], notas: [], criadoEm: agora, atualizadoEm: agora };
    dados.contatos[c.id] = c;
    return c;
  }
  if (tel && !c.telefone) {
    // Se o telefone já é de outro registro, junta os dois.
    const outro = Object.values(dados.contatos).find((x) => x.id !== c?.id && x.telefone && chaveDoTelefone(x.telefone) === chaveDoTelefone(tel));
    if (outro) c = juntarContatos(dados, c.id, outro.id, agora);
    c.telefone = tel;
    c.telefoneOrigem = 'automatico';
  }
  if (alias && !c.aliases.includes(alias)) c.aliases.push(alias);
  if (!telefoneDoNomeExibido(ref.nome) && telefoneDoNomeExibido(c.nome)) c.nome = ref.nome; // agora o contato tem nome salvo
  return c;
}

/** Atualiza só o que já existe (não cria contato): usado pela leitura da lista. Devolve o contato ou undefined. */
export function atualizarSeExistir(dados: DadosCrm, ref: RefContato, agora: number): Contato | undefined {
  return acharContato(dados, ref) ? garantirContato(dados, ref, agora) : undefined;
}

// ── Vincular ─────────────────────────────────────────────────────────────────

/** Junta `origemId` e `destinoId` num só (fica o id de origem). Notas, etiquetas e lembretes passam para ele. */
export function juntarContatos(dados: DadosCrm, origemId: string, destinoId: string, agora: number): Contato {
  const o = dados.contatos[origemId];
  const d = dados.contatos[destinoId];
  if (!o) throw new Error('contato de origem não encontrado');
  if (!d || o.id === d.id) return o;
  const notas = new Map<string, Nota>();
  for (const n of [...o.notas, ...d.notas]) if (!notas.has(n.id)) notas.set(n.id, n);
  o.notas = [...notas.values()].sort((a, b) => b.criadaEm - a.criadaEm);
  o.etiquetas = [...new Set([...o.etiquetas, ...d.etiquetas])];
  if (d.etiquetasPendentes) {
    const adicionar = [...new Set([...(o.etiquetasPendentes?.adicionar ?? []), ...d.etiquetasPendentes.adicionar])];
    const remover = [...new Set([...(o.etiquetasPendentes?.remover ?? []), ...d.etiquetasPendentes.remover])].filter((n) => !adicionar.includes(n));
    o.etiquetasPendentes = { adicionar, remover };
  }
  o.aliases = [...new Set([...o.aliases, ...d.aliases])];
  if (!o.telefone && d.telefone) {
    o.telefone = d.telefone;
    if (d.telefoneOrigem) o.telefoneOrigem = d.telefoneOrigem;
  }
  if (!o.fase && d.fase) {
    o.fase = d.fase;
    if (d.faseDesde) o.faseDesde = d.faseDesde;
  }
  if (d.convertidoEm != null) o.convertidoEm = Math.min(o.convertidoEm ?? Infinity, d.convertidoEm);
  if (d.ultimoContatoEm != null) o.ultimoContatoEm = Math.max(o.ultimoContatoEm ?? 0, d.ultimoContatoEm);
  o.criadoEm = Math.min(o.criadoEm, d.criadoEm);
  o.atualizadoEm = agora;
  for (const l of dados.lembretes) if (l.contatoId === d.id) l.contatoId = o.id;
  delete dados.contatos[d.id];
  return o;
}

export type DestinoVinculo = { contatoId: string } | { telefone: string } | { nome: string };

/**
 * Vincula o contato a outra identidade: outro contato (junta os dois), um telefone (e, se ele já
 * era de outro contato, junta) ou outro nome (alias). Erro em texto se o destino é inválido.
 */
export function vincularContato(dados: DadosCrm, contatoId: string, destino: DestinoVinculo, agora: number): { erro: string } | { contato: Contato } {
  const c = dados.contatos[contatoId];
  if (!c) return { erro: 'Contato não encontrado.' };
  if ('contatoId' in destino) {
    if (!dados.contatos[destino.contatoId]) return { erro: 'Contato de destino não encontrado.' };
    return { contato: juntarContatos(dados, c.id, destino.contatoId, agora) };
  }
  if ('telefone' in destino) {
    const tel = normalizarTelefone(destino.telefone);
    if (!tel) return { erro: 'Telefone inválido. Use DDD + número (ex.: 84 99999-0000).' };
    const outro = Object.values(dados.contatos).find((x) => x.id !== c.id && x.telefone && chaveDoTelefone(x.telefone) === chaveDoTelefone(tel));
    const resultado = outro ? juntarContatos(dados, c.id, outro.id, agora) : c;
    resultado.telefone = tel;
    resultado.telefoneOrigem = 'manual';
    resultado.atualizadoEm = agora;
    return { contato: resultado };
  }
  const alias = aliasDoNome(destino.nome);
  if (!alias) return { erro: 'Informe um nome.' };
  if (!c.aliases.includes(alias)) c.aliases.push(alias);
  c.atualizadoEm = agora;
  return { contato: c };
}

// ── Notas ────────────────────────────────────────────────────────────────────

/** Erro em texto se a nota não pode ser salva; null se está ok. */
export function validarNota(texto: string): string | null {
  const t = texto.trim();
  if (t === '') return 'Escreva a nota antes de salvar.';
  if (t.length > MAX_NOTA) return `A nota passa de ${MAX_NOTA} caracteres.`;
  return null;
}

export function adicionarNota(c: Contato, texto: string, agora: number, id = novoId()): string | null {
  const t = texto.trim();
  const erro = validarNota(texto);
  if (erro) return erro;
  c.notas.unshift({ id, texto: t, criadaEm: agora });
  c.atualizadoEm = agora;
  return null;
}

export function editarNota(c: Contato, notaId: string, texto: string, agora: number): string | null {
  const t = texto.trim();
  if (t === '') return 'A nota não pode ficar vazia (use Excluir).';
  if (t.length > MAX_NOTA) return `A nota passa de ${MAX_NOTA} caracteres.`;
  const n = c.notas.find((x) => x.id === notaId);
  if (!n) return 'Nota não encontrada.';
  n.texto = t;
  n.editadaEm = agora;
  c.atualizadoEm = agora;
  return null;
}

export function excluirNota(c: Contato, notaId: string, agora: number): void {
  c.notas = c.notas.filter((n) => n.id !== notaId);
  c.atualizadoEm = agora;
}

// ── Etiquetas ────────────────────────────────────────────────────────────────

/** Cria a etiqueta. Erro (texto) se o nome é vazio, comprido ou repetido (sem diferenciar maiúscula/acento). */
export function criarEtiqueta(dados: DadosCrm, nome: string, cor: string, id = novoId(), crmId?: number, grupo?: string): { erro: string } | { etiqueta: Etiqueta } {
  const n = nome.trim();
  if (n === '') return { erro: 'Dê um nome à etiqueta.' };
  if (n.length > MAX_ETIQUETA) return { erro: `O nome passa de ${MAX_ETIQUETA} caracteres.` };
  if (dados.etiquetas.some((e) => normalizarTexto(e.nome) === normalizarTexto(n))) return { erro: 'Já existe uma etiqueta com esse nome.' };
  const etiqueta: Etiqueta = { id, nome: n, cor: (CORES_ETIQUETA as readonly string[]).includes(cor) || /^#[0-9a-f]{6}$/i.test(cor) ? cor : CORES_ETIQUETA[0], ...(crmId != null && crmId > 0 ? { crmId } : {}) };
  // 0.7.83: a aba. Etiqueta de cliente nasce na aba Cliente; interna, na aba escolhida (ou na classificação por nome). Aba que não existe vira "Outras".
  etiqueta.grupo = grupoDaEtiqueta({ ...etiqueta, ...(grupo ? { grupo } : {}) }, dados.config.gruposEtiqueta ?? []);
  dados.etiquetas.push(etiqueta);
  return { etiqueta };
}

/** Liga/desliga a etiqueta no contato. Devolve true se ficou ligada. */
export function alternarEtiqueta(c: Contato, etiquetaId: string, agora: number): boolean {
  const tem = c.etiquetas.includes(etiquetaId);
  c.etiquetas = tem ? c.etiquetas.filter((e) => e !== etiquetaId) : [...c.etiquetas, etiquetaId];
  c.atualizadoEm = agora;
  return !tem;
}

/** Remove a etiqueta de todos os contatos e dos filtros salvos. */
export function excluirEtiqueta(dados: DadosCrm, etiquetaId: string): void {
  dados.etiquetas = dados.etiquetas.filter((e) => e.id !== etiquetaId);
  for (const c of Object.values(dados.contatos)) c.etiquetas = c.etiquetas.filter((e) => e !== etiquetaId);
  dados.config = { ...dados.config, filtroEtiquetas: dados.config.filtroEtiquetas.filter((e) => e !== etiquetaId) };
}

export function renomearEtiqueta(dados: DadosCrm, etiquetaId: string, nome: string, cor: string): string | null {
  const n = nome.trim();
  if (n === '') return 'Dê um nome à etiqueta.';
  if (dados.etiquetas.some((e) => e.id !== etiquetaId && normalizarTexto(e.nome) === normalizarTexto(n))) return 'Já existe uma etiqueta com esse nome.';
  const e = dados.etiquetas.find((x) => x.id === etiquetaId);
  if (!e) return 'Etiqueta não encontrada.';
  e.nome = n.slice(0, MAX_ETIQUETA);
  e.cor = cor;
  return null;
}

// ── Fase, dispensa, último contato ───────────────────────────────────────────

/** Como estava a fase do contato (para desfazer uma mudança de etapa sem perder a data de entrada nem a de conversão). */
export interface EstadoFase {
  fase?: Fase;
  faseDesde?: string;
  convertidoEm?: number;
}

export function estadoDaFase(c: Pick<Contato, 'fase' | 'faseDesde' | 'convertidoEm'>): EstadoFase {
  return { ...(c.fase ? { fase: c.fase } : {}), ...(c.faseDesde ? { faseDesde: c.faseDesde } : {}), ...(c.convertidoEm != null ? { convertidoEm: c.convertidoEm } : {}) };
}

/** Mesma fase e mesma data de entrada (a conversão acompanha a fase)? */
export const mesmaFase = (a: EstadoFase, b: EstadoFase): boolean => (a.fase ?? null) === (b.fase ?? null) && (a.fase ? (a.faseDesde ?? null) === (b.faseDesde ?? null) : true);

/**
 * 0.7.72: toda mudança FEITA PELO USUÁRIO numa fase de contato que o CRM já conhece fica marcada como "pendente de envio"
 * (na mesma gravação da fase: nunca há fase mudada sem a marca). Voltar ao último estado confirmado apaga a marca.
 * Contato que o CRM ainda não conhece (sem `responsavel`) não precisa de marca: a primeira sincronização envia todo mundo com fase.
 */
function marcarPendencia(c: Contato, antes: EstadoFase, agora: number): void {
  delete c.recusaFunil;
  if (!c.responsavel) return;
  const base = c.pendenteFunil?.antes ?? antes;
  if (mesmaFase(estadoDaFase(c), base)) {
    delete c.pendenteFunil;
    return;
  }
  c.pendenteFunil = { fase: c.fase ?? null, ...(c.fase && c.faseDesde ? { faseDesde: c.faseDesde } : {}), antes: base, desde: c.pendenteFunil?.desde ?? agora };
}

/** Define a fase do funil (null tira a fase). "Fechado" marca o instante da conversão. */
export function definirFase(c: Contato, fase: Fase | null, agora: number): void {
  const antes = estadoDaFase(c);
  // `faseDesde` marca a ENTRADA na fase: trocar de fase recarimba; repetir a mesma fase não mexe; tirar a fase apaga.
  if (fase && c.fase !== fase) c.faseDesde = new Date(agora).toISOString();
  if (fase) c.fase = fase;
  else {
    delete c.fase;
    delete c.faseDesde;
  }
  if (fase === 'fechado') c.convertidoEm = c.convertidoEm ?? agora;
  else delete c.convertidoEm;
  c.atualizadoEm = agora;
  marcarPendencia(c, antes, agora);
}

/** 0.7.83: o contato passa a ter a fase (e a data de entrada) de OUTRO registro da mesma pessoa. Marca como pendente para o funil, como qualquer mudança de fase do usuário. */
export function herdarFase(c: Contato, nova: { fase: Fase; faseDesde?: string }, agora: number): void {
  const antes = estadoDaFase(c);
  c.fase = nova.fase;
  if (nova.faseDesde) c.faseDesde = nova.faseDesde;
  else c.faseDesde = new Date(agora).toISOString();
  if (nova.fase === 'fechado') c.convertidoEm = c.convertidoEm ?? agora;
  else delete c.convertidoEm;
  c.atualizadoEm = agora;
  marcarPendencia(c, antes, agora);
}

/** Volta a fase ao estado guardado (0.7.71, "Desfazer" do Funil): devolve fase, data de entrada e conversão como estavam. */
export function restaurarFase(c: Contato, antes: EstadoFase, agora: number): void {
  const estadoAntes = estadoDaFase(c);
  aplicarEstadoDaFase(c, antes, agora);
  marcarPendencia(c, estadoAntes, agora);
}

/** Grava o estado da fase SEM marcar pendência (quem manda é o servidor, ou é uma reversão feita pela sincronização). */
function aplicarEstadoDaFase(c: Contato, estado: EstadoFase, agora: number, tocar = true): void {
  if (estado.fase) c.fase = estado.fase;
  else delete c.fase;
  if (estado.fase && estado.faseDesde) c.faseDesde = estado.faseDesde;
  else delete c.faseDesde;
  if (estado.fase === 'fechado') c.convertidoEm = estado.convertidoEm ?? agora;
  else delete c.convertidoEm;
  if (tocar) c.atualizadoEm = agora;
}

// ── Funil sincronizado com o CRM (0.7.72) ────────────────────────────────────

/** Um resultado da conversa com o CRM, para aplicar de uma vez nos contatos locais (uma gravação só). */
export type EntradaFunil =
  /** Estado do SERVIDOR (listagem completa): vence o local, exceto onde há mudança ainda não enviada. `criar`: não há contato local. */
  | { tipo: 'servidor'; contatoId?: string; criar?: { nome: string; telefone?: string }; fase: Fase | null; faseDesde?: string; responsavel: ResponsavelFunil | null }
  /** O CRM aceitou o que enviamos (`enviado`). */
  | { tipo: 'confirmado'; contatoId: string; enviado: EstadoFase; responsavel: ResponsavelFunil | null }
  /** O CRM recusou o que enviamos: volta ao estado anterior e guarda o motivo. */
  | { tipo: 'recusado'; contatoId: string; enviado: EstadoFase; antes: EstadoFase; motivo: string; responsavel: ResponsavelFunil | null }
  /** Transferido para outro responsável. `manterFase` false: o contato sai do quadro deste usuário. */
  | { tipo: 'transferido'; contatoId: string; responsavel: ResponsavelFunil; manterFase: boolean }
  /** Sumiu da listagem completa do servidor (não é mais deste usuário ou saiu do funil). */
  | { tipo: 'limpar'; contatoId: string }
  /** Outro usuário entrou no CRM neste computador: o que o CRM sabia do usuário anterior não vale (a fase fica; vai ser enviada de novo). */
  | { tipo: 'esquecer'; contatoId: string };

export interface ResumoAplicarFunil {
  criados: number;
  atualizados: number;
  removidos: number;
  recusados: number;
}

/** Aplica as entradas nos dados (em memória). Quem grava é o repositório. */
export function aplicarFunil(dados: DadosCrm, entradas: ReadonlyArray<EntradaFunil>, agora: number): ResumoAplicarFunil {
  const r: ResumoAplicarFunil = { criados: 0, atualizados: 0, removidos: 0, recusados: 0 };
  for (const e of entradas) {
    let c = e.tipo === 'servidor' && !e.contatoId ? undefined : dados.contatos[(e as { contatoId: string }).contatoId ?? ''];
    if (e.tipo === 'servidor') {
      let novo = false;
      if (!c && e.criar && e.fase) {
        c = garantirContato(dados, { nome: e.criar.nome, ...(e.criar.telefone ? { telefone: e.criar.telefone } : {}) }, agora);
        novo = true;
        r.criados += 1;
      } else if (!c) continue;
      else if (c.pendenteFunil) continue; // o que o usuário mudou e ainda não foi enviado vence até ser enviado
      const antes = JSON.stringify([c.fase, c.responsavel?.userId]);
      if (e.fase) {
        const estado: EstadoFase = { fase: e.fase, ...(e.faseDesde ? { faseDesde: e.faseDesde } : c.fase === e.fase && c.faseDesde ? { faseDesde: c.faseDesde } : {}), ...(c.convertidoEm != null ? { convertidoEm: c.convertidoEm } : {}) };
        aplicarEstadoDaFase(c, estado, agora, false);
        if (e.responsavel) c.responsavel = e.responsavel;
        else delete c.responsavel;
      } else {
        aplicarEstadoDaFase(c, {}, agora, false);
        delete c.responsavel;
      }
      delete c.recusaFunil;
      // Conta o que o CRM MUDOU de verdade (etapa ou responsável); só a data de entrada acertada pelo servidor não é novidade.
      if (!novo && JSON.stringify([c.fase, c.responsavel?.userId]) !== antes) r.atualizados += 1;
      continue;
    }
    if (!c) continue;
    if (e.tipo === 'confirmado') {
      if (e.responsavel && e.enviado.fase) c.responsavel = e.responsavel;
      else if (!e.enviado.fase) delete c.responsavel; // saiu do funil: o contato fica livre
      const atual = estadoDaFase(c);
      if (c.pendenteFunil && mesmaFase(atual, { ...(c.pendenteFunil.fase ? { fase: c.pendenteFunil.fase } : {}), ...(c.pendenteFunil.faseDesde ? { faseDesde: c.pendenteFunil.faseDesde } : {}) }) && mesmaFase(atual, e.enviado)) delete c.pendenteFunil;
      else if (!mesmaFase(atual, e.enviado) && c.responsavel) {
        // O usuário mudou de novo enquanto a chamada ia: o que vale agora ainda precisa subir.
        c.pendenteFunil = { fase: c.fase ?? null, ...(c.fase && c.faseDesde ? { faseDesde: c.faseDesde } : {}), antes: e.enviado, desde: c.pendenteFunil?.desde ?? agora };
      }
      delete c.recusaFunil;
    } else if (e.tipo === 'recusado') {
      r.recusados += 1;
      if (mesmaFase(estadoDaFase(c), e.enviado)) {
        aplicarEstadoDaFase(c, e.antes, agora, false);
        delete c.pendenteFunil;
      }
      if (e.responsavel) c.responsavel = e.responsavel;
      c.recusaFunil = { motivo: e.motivo, em: agora };
    } else if (e.tipo === 'transferido') {
      c.responsavel = e.responsavel;
      if (!e.manterFase) {
        aplicarEstadoDaFase(c, {}, agora, false);
        delete c.pendenteFunil;
      }
      delete c.recusaFunil;
    } else if (e.tipo === 'esquecer') {
      delete c.responsavel;
      delete c.pendenteFunil;
      delete c.recusaFunil;
    } else {
      if (c.pendenteFunil) continue;
      aplicarEstadoDaFase(c, {}, agora, false);
      delete c.responsavel;
      r.removidos += 1;
    }
  }
  return r;
}

export function dispensarContato(c: Contato, assinatura: string, agora: number): void {
  c.dispensadaAss = assinatura;
  c.dispensadaEm = agora;
  c.atualizadoEm = agora;
}

export function reativarContato(c: Contato, agora: number): void {
  delete c.dispensadaAss;
  delete c.dispensadaEm;
  c.atualizadoEm = agora;
}

/** Só avança: um valor mais antigo não desfaz um mais novo. */
export function registrarUltimoContatoEm(c: Contato, em: number): boolean {
  if (c.ultimoContatoEm != null && c.ultimoContatoEm >= em) return false;
  c.ultimoContatoEm = em;
  return true;
}

/** Lembretes ainda não concluídos do contato. */
export function lembretesDoContato(dados: DadosCrm, contatoId: string): Lembrete[] {
  return dados.lembretes.filter((l) => l.contatoId === contatoId && l.status !== 'concluido');
}

/** Itens do filtro: as fases primeiro ("fase:<id>") e depois as etiquetas, com o texto de busca aplicado. */
export function opcoesDeFiltro(dados: DadosCrm, busca: string, crm: ReadonlyArray<TagDoCrm> = []): Array<{ id: string; rotulo: string; cor: string; tipo: 'fase' | 'etiqueta'; doCrm?: boolean; semContatos?: boolean }> {
  const q = normalizarTexto(busca);
  const fases = FASES.map((f) => ({ id: `fase:${f.id}`, rotulo: f.rotulo, cor: f.cor, tipo: 'fase' as const }));
  // 0.7.76: as etiquetas do CRM entram junto com as locais (a que espelha uma do CRM aparece uma vez, com o nome atual do CRM).
  const etiquetas = unirCatalogo(dados.etiquetas, crm).map((i) => ({ id: i.localId ?? i.chave, rotulo: i.nome, cor: i.cor, tipo: 'etiqueta' as const, ...(i.doCrm ? { doCrm: true } : {}), ...(i.localId ? {} : { semContatos: true }) }));
  return [...fases, ...etiquetas].filter((o) => q === '' || normalizarTexto(o.rotulo).includes(q));
}
